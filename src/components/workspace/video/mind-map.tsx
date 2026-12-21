import type { ReactNode } from "react"
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent } from "react"
import { EvidenceExcerpt } from "./evidence-excerpt"
import { createPortal } from "react-dom"
import { EvidenceLinks, pointLabels, time } from "./insights"
import type { Insights, Topic } from "./insights"
import { archiveLink, downloadFile, fileName } from "./exports"
import { exportMindMap } from "./mind-map-export"
import { fitMindLabel, mindDeskFile, mindTree, placeMap } from "./mind-map-layout"
import type { Layout, Node, Placed } from "./mind-map-layout"
import { Menu } from "./video-reading"
import "./mind-map.css"

type Point = {x:number; y:number}
type View = Point & {scale:number}
export type ChapterMap = {lead:string; topics:Topic[]}
type MapKind = "chapters" | "topics"
const layoutNames:Record<Layout,string> = {balanced:"双向导图",right:"向右展开",down:"向下展开"}

function scaleAt(view:View, ratio:number, origin:Point):View {
  const scale = Math.min(2.5,Math.max(.22, view.scale*ratio))
  const factor = scale/view.scale
  return {scale,x:origin.x+(view.x-origin.x)*factor,y:origin.y+(view.y-origin.y)*factor}
}

export function MindMap({insights, chapters, title, id, seek, onRelated}:{
  insights:Insights|null; chapters?:ChapterMap|null; title:string; id:string; seek:(milliseconds:number)=>void; onRelated?:(ids:string[])=>ReactNode
}) {
  const [kind,setKind] = useState<MapKind>(() => (chapters?.topics.length ?? 0) > 1 ? "chapters" : "topics")
  const hasTopics = !!insights?.topics.length
  const chapterView = !!chapters && (kind === "chapters" || !hasTopics)
  const trees = useMemo(() => ({
    chapters: mindTree(title,chapters?.topics ?? [],chapters?.lead ? {title,text:chapters.lead,evidence:[]} : null),
    topics: mindTree(title,insights?.topics ?? [],insights?.thesis),
  }), [title,chapters,insights])
  const root = chapterView ? trees.chapters : trees.topics
  const pointCount = root.children.reduce((count,branch) => count + branch.children.length,0)
  const [mode,setMode] = useState<Layout>(() => matchMedia("(max-width:690px)").matches ? "right" : "balanced")
  const [folded,setFolded] = useState(() => initialFold(root,chapterView))
  const [selected,setSelected] = useState("root")
  const [outline,setOutline] = useState(false)
  const [wide,setWide] = useState(false)
  const [fullscreen,setFullscreen] = useState(false)
  const [exportError,setExportError] = useState(false)
  const [size,setSize] = useState({width:0,height:0})
  const [customView,setCustomView] = useState<View|null>(null)
  const [dragging,setDragging] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDialogElement>(null)
  const [viewportBody,setViewportBody] = useState<HTMLDivElement|null>(null)
  const fullscreenButton = useRef<HTMLButtonElement>(null)
  const nativeFullscreen = useRef(false)
  const restoreFocus = useRef(false)
  const pointers = useRef(new Map<number,Point>())
  const didDrag = useRef(false)
  const {map,labels} = useMemo(() => {
    const context = document.createElement("canvas").getContext("2d")
    const font = getComputedStyle(document.documentElement).fontFamily
    const labels = new Map<string,string[]>()
    const map = placeMap(root,mode,folded,(node,depth) => {
      const size = depth === 0 ? 17 : depth >= 3 ? 13 : 15
      const weight = depth === 0 ? 760 : depth === 1 ? 720 : 400
      const maxWidth = depth === 0 ? 245 : depth === 1 ? 225 : 335
      const padding = depth === 0 ? 34 : node.children.length ? 55 : 26
      if (context) context.font = `${weight} ${size}px ${font}`
      const label = fitMindLabel(node.title,maxWidth-padding,text => context?.measureText(text).width ?? [...text].length*size)
      labels.set(node.id,label.lines)
      return {width:Math.max(68,label.width+padding),height:Math.max(depth === 0 ? 46 : 36,Math.ceil(label.lines.length*size*1.24+16))}
    })
    return {map,labels}
  },[root,mode,folded])
  const active = map.entries.find(item => item.node.id === selected)?.node ?? root
  const fit = Math.max(.22,Math.min(1, size.width/map.width || 1, size.height/map.height || 1))
  const view = customView ?? {scale:fit,x:(size.width-map.width*fit)/2,y:(size.height-map.height*fit)/2}
  const viewRef = useRef(view)
  useLayoutEffect(() => {viewRef.current = view})
  const hasNodes = root.children.length > 0

  useEffect(() => {
    const element = stage.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width:entry.contentRect.width,height:entry.contentRect.height,
    }))
    observer.observe(element)
    function wheel(event:WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return
      event.preventDefault()
      const bounds = element!.getBoundingClientRect()
      setCustomView(scaleAt(viewRef.current, Math.exp(-event.deltaY*.008), {
        x:event.clientX-bounds.left,y:event.clientY-bounds.top,
      }))
    }
    element.addEventListener("wheel",wheel,{passive:false})
    return () => {observer.disconnect();element.removeEventListener("wheel",wheel)}
  }, [hasNodes,outline,fullscreen])

  useEffect(() => {
    const dialog = viewport.current
    function syncFullscreen() {
      if (!nativeFullscreen.current || document.fullscreenElement === viewportBody) return
      nativeFullscreen.current = false
      if (dialog?.open) dialog.close()
    }
    document.addEventListener("fullscreenchange",syncFullscreen)
    return () => document.removeEventListener("fullscreenchange",syncFullscreen)
  }, [viewportBody])

  useEffect(() => {
    if (fullscreen || !restoreFocus.current) return
    restoreFocus.current = false
    const frame = requestAnimationFrame(() => fullscreenButton.current?.focus({preventScroll:true}))
    return () => cancelAnimationFrame(frame)
  }, [fullscreen])

  function zoom(ratio:number) {
    setCustomView(scaleAt(view,ratio,{x:size.width/2,y:size.height/2}))
  }

  function toggle(node:Node) {
    setSelected(node.id)
    setFolded(previous => {
      const next = new Set(previous)
      if (next.has(node.id)) next.delete(node.id)
      else next.add(node.id)
      return next
    })
  }

  function changeMap(next:MapKind) {
    setKind(next)
    setFolded(initialFold(trees[next],next === "chapters"))
    setSelected("root")
    setCustomView(null)
  }

  function startPointer(event:PointerEvent<HTMLDivElement>) {
    if (!pointers.current.size) didDrag.current = false
    if (event.button !== 0 || (event.pointerType === "mouse" && (event.target as HTMLElement).closest("button"))) return
    if (pointers.current.size >= 2) return
    pointers.current.set(event.pointerId,{x:event.clientX,y:event.clientY})
    if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId)
  }

  function movePointer(event:PointerEvent<HTMLDivElement>) {
    const old = pointers.current.get(event.pointerId)
    if (!old) return
    const next = {x:event.clientX,y:event.clientY}
    const dx = next.x-old.x, dy = next.y-old.y
    if (!didDrag.current && Math.hypot(dx,dy) < 4) return
    pointers.current.set(event.pointerId,next)
    didDrag.current = true
    setDragging(true)
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1]
    const bounds = event.currentTarget.getBoundingClientRect()
    setCustomView(previous => {
      const position = previous ?? viewRef.current
      if (!other) return {...position,x:position.x+dx,y:position.y+dy}
      const from = Math.hypot(old.x-other.x,old.y-other.y)
      const to = Math.hypot(next.x-other.x,next.y-other.y)
      const scaled = scaleAt(position,from > 0 ? to/from : 1,{
        x:(old.x+other.x)/2-bounds.left,y:(old.y+other.y)/2-bounds.top,
      })
      return {...scaled,x:scaled.x+dx/2,y:scaled.y+dy/2}
    })
  }

  function stopPointer(event:PointerEvent<HTMLDivElement>) {
    pointers.current.delete(event.pointerId)
    if (!pointers.current.size) setDragging(false)
  }

  function centerIfOutside(item:Placed) {
    const x = item.x*view.scale+view.x, y = item.y*view.scale+view.y
    if (x >= 0 && y >= 0 && x+item.width*view.scale <= size.width && y+item.height*view.scale <= size.height) return
    setCustomView({...view,x:size.width/2-(item.x+item.width/2)*view.scale,y:size.height/2-(item.y+item.height/2)*view.scale})
  }

  function exportMindDesk() {
    setExportError(false)
    const json = mindDeskFile(root,mode,folded,ms => archiveLink(id,ms))
    downloadFile(new Blob([JSON.stringify(json,null,2)],{type:"application/json"}),fileName(root.title)+".minddesk.json")
  }

  function exportImage(format:"wide"|"full") {
    setExportError(false)
    void exportMindMap(root,mode,id,format).catch(() => setExportError(true))
  }

  function toggleFullscreen() {
    const dialog = viewport.current
    if (!dialog) return
    if (fullscreen) {
      dialog.close()
      return
    }
    restoreFocus.current = true
    dialog.showModal()
    setFullscreen(true)
    setCustomView(null)
    const request = viewportBody?.requestFullscreen?.()
    if (request) {
      nativeFullscreen.current = true
      void request.catch(() => {nativeFullscreen.current = false})
    }
    requestAnimationFrame(() => fullscreenButton.current?.focus())
  }

  async function closeFullscreen() {
    if (viewportBody && document.fullscreenElement === viewportBody) {
      await document.exitFullscreen().catch(() => {})
    }
    nativeFullscreen.current = false
    setFullscreen(false)
    setCustomView(null)
  }

  function playSource(ms:number) {
    if (fullscreen) {
      restoreFocus.current = false
      viewport.current?.close()
    }
    seek(ms)
  }

  function outlineNode(node:Node) {
    return <li key={node.id}>
      <div>
        {node.children.length > 0 && <button className="outline-fold" aria-expanded={!folded.has(node.id)}
          aria-label={`${folded.has(node.id) ? "展开" : "折叠"}${node.title}`} onClick={() => toggle(node)}>
          {folded.has(node.id) ? "›" : "⌄"}
        </button>}
        <button className="outline-label" aria-pressed={active.id === node.id} onClick={() => setSelected(node.id)}>{node.title}</button>
      </div>
      {node.children.length > 0 && !folded.has(node.id) && <ul>{node.children.map(outlineNode)}</ul>}
    </li>
  }

  const content = <section className={"insight-section mind-map"+(wide ? " mind-map-wide" : "")} aria-label="思维导图">
    <div className="mind-heading"><h2>思维导图</h2>
      {hasNodes && <div className="mind-heading-actions">
        <Menu label="导出导图 ▾" className="mind-export">
          <button onClick={() => exportImage("wide")}>宽屏 PNG（16:9）</button>
          <button onClick={() => exportImage("full")}>全图 SVG（完整画布）</button>
          <button onClick={exportMindDesk}>导出 MindDesk JSON</button>
        </Menu>
        <button ref={fullscreenButton} className="mind-tool mind-fullscreen-button" aria-pressed={fullscreen}
          onClick={toggleFullscreen}>{fullscreen ? "退出全屏" : "全屏"}</button>
      </div>}
    </div>
    {exportError && <p className="mind-export-error" role="alert">导出失败，请重试。</p>}
    {hasNodes ? <>
      <div className="mind-structure">
        {chapters && hasTopics && <div className="segmented" role="group" aria-label="内容组织">
          <button aria-pressed={chapterView} onClick={() => changeMap("chapters")}>按章节</button>
          <button aria-pressed={!chapterView} onClick={() => changeMap("topics")}>按主题</button>
        </div>}
        <p>{root.children.length} 个{chapterView ? "章节" : "主题"} · {pointCount} 条要点</p>
      </div>
      <div className="mind-board">
        <div className="mind-tools">
          <div className="segmented" aria-label="浏览方式">
            <button aria-pressed={!outline} onClick={() => setOutline(false)}>导图</button>
            <button aria-pressed={outline} onClick={() => setOutline(true)}>大纲</button>
          </div>
          {!outline && <select aria-label="导图布局" value={mode}
            onChange={event => {setMode(event.target.value as Layout);setCustomView(null)}}>
            {Object.entries(layoutNames).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </select>}
          <button className="mind-tool" onClick={() => {setFolded(new Set());setCustomView(null)}}>全部展开</button>
          <button className="mind-tool" onClick={() => {setFolded(new Set(root.children.map(node => node.id)));setSelected(root.id);setCustomView(null)}}>收起分支</button>
          {!outline && !fullscreen && <button className="mind-tool mind-wide-tool" aria-pressed={wide}
            onClick={() => {setWide(!wide);setCustomView(null)}}>宽屏画布</button>}
        </div>
        {outline ? <ul className="mind-outline" aria-label="导图大纲">{outlineNode(root)}</ul> :
          <div className={"mind-stage"+(dragging ? " is-dragging" : "")} ref={stage} tabIndex={0}
            aria-label="导图画布，可拖动，使用方向键平移或加减键缩放"
            onPointerDown={startPointer} onPointerMove={movePointer} onPointerUp={stopPointer}
            onPointerCancel={stopPointer} onLostPointerCapture={stopPointer}
            onClickCapture={event => {if (didDrag.current && event.detail > 0) {event.stopPropagation();didDrag.current = false}}}
            onKeyDown={event => {
              if (event.target !== event.currentTarget) return
              const moves:Record<string,Point> = {ArrowLeft:{x:45,y:0},ArrowRight:{x:-45,y:0},ArrowUp:{x:0,y:45},ArrowDown:{x:0,y:-45}}
              const delta = moves[event.key]
              if (delta) {event.preventDefault();setCustomView({...view,x:view.x+delta.x,y:view.y+delta.y})}
              if (event.key === "+" || event.key === "=") zoom(1.2)
              if (event.key === "-") zoom(1/1.2)
              if (event.key === "Home") {event.preventDefault();setCustomView(null)}
            }}>
            <div className="mind-world" style={{width:map.width,height:map.height,transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}}>
              <svg width={map.width} height={map.height} aria-hidden="true" className="mind-edges">
                {map.edges.map(edge => <path key={edge.id} className={"mind-tone-"+(edge.branch%5)} d={edge.path}
                  fill="none" stroke="currentColor" strokeWidth={edge.depth === 1 ? 2.6 : 1.7}/>)}
              </svg>
              {map.entries.map(item => <div key={item.node.id}
                className={`mind-node mind-level-${item.depth} mind-tone-${item.branch%5}${active.id === item.node.id ? " node-selected" : ""}`}
                style={{left:item.x,top:item.y,width:item.width,height:item.height}}>
                <button className="mind-label" title={item.node.title} aria-label={item.node.title} aria-pressed={active.id === item.node.id}
                  onFocus={event => {if (event.currentTarget.matches(":focus-visible")) centerIfOutside(item)}}
                  onClick={() => setSelected(item.node.id)}><span aria-hidden="true">{labels.get(item.node.id)?.map((line,index) =>
                    <span className="mind-label-line" key={index}>{line}</span>)}</span></button>
                {item.depth > 0 && item.node.children.length > 0 && <button className="mind-fold" aria-expanded={!folded.has(item.node.id)}
                  aria-label={`${folded.has(item.node.id) ? "展开" : "折叠"}${item.node.title}`}
                  onFocus={event => {if (event.currentTarget.matches(":focus-visible")) centerIfOutside(item)}}
                  onClick={() => toggle(item.node)}>{folded.has(item.node.id) ? "+" : "−"}</button>}
              </div>)}
            </div>
            <div className="mind-zoom" onPointerDown={event => {didDrag.current = false;event.stopPropagation()}}>
              <button aria-label="缩小导图" onClick={() => zoom(1/1.2)}>−</button>
              <output aria-label="当前缩放">{Math.round(view.scale*100)}%</output>
              <button aria-label="放大导图" onClick={() => zoom(1.2)}>+</button>
              <button onClick={() => setCustomView(null)}>适应画布</button>
            </div>
          </div>}
      </div>
      <article className="mind-inspector" aria-label="节点内容">
        <div className="mind-inspector-head">
          <div><small>{active.kind ? pointLabels[active.kind] : active.id === "root" ? "中心主题" : chapterView ? "章节" : active.note ? "细节" : "主题分支"}</small>
            <h3>{active.title}</h3></div>
          {active.note?.evidence[0] && <button className="mind-play" onClick={() => playSource(active.note!.evidence[0].start_ms)}>
            ▶ 回看 {time(active.note.evidence[0].start_ms/1000)}
          </button>}
        </div>
        {active.note && <>{active.note.text && <p>{active.note.text}</p>}
          <EvidenceExcerpt refs={active.note.evidence} onPlay={playSource}/>
          <EvidenceLinks evidence={active.note.evidence} seek={playSource}/>
          {onRelated && active.note.evidence.length > 0 && <div className="reader-inline-actions">{onRelated(active.note.evidence.map(ref => ref.segment_id))}</div>}</>}
        {active.children.length > 0 && <div className="mind-child-list">{active.children.map(child =>
          <button key={child.id} onClick={() => {
            setFolded(previous => new Set([...previous].filter(id => id !== active.id)));setSelected(child.id);setCustomView(null)
          }}>{child.title} ›</button>
        )}</div>}
      </article>
    </> : <div className="insight-empty">这条视频暂未生成主题分支。</div>}
  </section>
  return <>
    {fullscreen && viewportBody ? createPortal(content,viewportBody) : content}
    <dialog className="mind-fullscreen" ref={viewport} aria-label="思维导图全屏" onClose={closeFullscreen}>
      <div className="mind-fullscreen-content" ref={setViewportBody}/>
    </dialog>
  </>
}

function initialFold(root:Node,chapterView:boolean) {
  const compact = chapterView || matchMedia("(max-width:690px)").matches
  return new Set(compact ? root.children.map(node => node.id) :
    root.children.flatMap(node => node.children.filter(point => point.children.length).map(point => point.id)))
}
