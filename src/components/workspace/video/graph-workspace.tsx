import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from "react"
import type { FormEvent } from "react"
import { useVideo } from "./api"
import { GraphCanvas } from "./graph-canvas"
import { graphConnections, layoutGraph, localGraphIds } from "./graph-layout"
import { time } from "./timestamps"
import "./graph-workspace.css"

type GraphSource = {video_id:string; video_title:string; text?:string; evidence:{segment_id:string; start_ms:number|null; original_text:string}[]}
export type GraphNode = {id:string; title:string; markdown?:string; manual?:boolean; sources:GraphSource[]}
export type GraphEdge = {source:string; target:string; label:string; manual?:boolean; sources:GraphSource[]}
export type GraphData = {nodes:GraphNode[]; links:GraphEdge[]}
type OpenSource = (id:string,ms?:number)=>void
type Editor = {kind:"new"} | {kind:"note"|"link"; node:GraphNode}
const Markdown = lazy(() => import("./graph-markdown"))

function put(method:string,body:unknown):RequestInit {
  return {method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}
}

function clean(value:string) {
  return value.trim().normalize("NFKC").toLocaleLowerCase()
}

export function GraphWorkspace({data,openSource,scope,clearScope,refresh}:{
  data:GraphData; openSource:OpenSource; scope?:string; clearScope:()=>void; refresh:()=>Promise<void>
}) {
  const [mode,setMode] = useState<"global"|"local">("global")
  const [selection,setSelection] = useState<string>()
  const [depth,setDepth] = useState(1)
  const [query,setQuery] = useState("")
  const {writable} = useVideo()
  const [editor,setEditor] = useState<Editor|null>(null)
  const [reading,setReading] = useState(false)
  const [notice,setNotice] = useState("")
  const noteHeader = useRef<HTMLHeadingElement>(null)
  const resultId = useId()
  const nodes = useMemo(() => new Map(data.nodes.map(node => [node.id,node])),[data.nodes])
  const connections = useMemo(() => graphConnections([...nodes.keys()],data.links),[nodes,data.links])
  const active = selection ? nodes.get(selection) : undefined
  const focus = mode === "local" ? active?.id : undefined
  const visible = useMemo(() => focus ? localGraphIds(focus,connections,depth) : new Set(nodes.keys()),[focus,connections,depth,nodes])
  const network = useMemo(() => {
    const edges = data.links.filter(link => visible.has(link.source) && visible.has(link.target))
    const nodeList = data.nodes.filter(node => visible.has(node.id))
    return {edges,nodes:nodeList,layout:layoutGraph(graphConnections(nodeList.map(node => node.id),edges),focus)}
  },[data,visible,focus])
  const relations = data.links.filter(edge => edge.source === active?.id || edge.target === active?.id)
  const matches = useMemo(() => {
    const sought = clean(query)
    if (!sought) return []
    const titleMatches:GraphNode[] = [], noteMatches:GraphNode[] = []
    for (const node of data.nodes) {
      if (clean(node.title).includes(sought)) titleMatches.push(node)
      else if (clean(node.markdown ?? "").includes(sought) || node.sources.some(source => clean(source.text ?? "").includes(sought))) noteMatches.push(node)
    }
    return [...titleMatches,...noteMatches]
  },[data.nodes,query])

  function select(id:string,locate=false) {
    setSelection(id)
    if (locate) {
      setMode("local")
      setQuery("")
    }
  }

  function showLocal() {
    if (active) setMode("local")
    else if (data.nodes[0]) select(data.nodes[0].id,true)
  }

  async function saved(id:string,message:string) {
    setEditor(null)
    try {
      await refresh()
      select(id,true)
      setNotice(message)
    } catch {
      setNotice("已保存。图谱刷新失败，重新打开图谱后可查看。")
    }
  }

  return <section className="knowledge-graph-workspace" aria-label="知识图谱工作区">
    <header className="knowledge-graph-header">
      <div><h1>知识图谱</h1><p>{scope ? "当前视频 · " : ""}{data.nodes.length} 个知识节点 · {data.links.length} 条关联</p></div>
      {scope ? <button onClick={clearScope}>查看完整知识库</button> :
        writable && <button className="primary" onClick={() => setEditor({kind:"new"})}>＋ 新建节点</button>}
    </header>
    <div className="knowledge-graph-toolbar">
      <form className="knowledge-graph-search" role="search" onSubmit={event => {
        event.preventDefault()
        if (matches[0]) select(matches[0].id,true)
      }} onKeyDown={event => {if (event.key === "Escape") setQuery("")}}>
        <input type="search" aria-label="搜索知识节点" aria-controls={clean(query) ? resultId : undefined}
          placeholder="搜索节点名称或笔记内容" value={query} onChange={event => setQuery(event.target.value)}/>
        {!!clean(query) && <div className="knowledge-graph-matches" id={resultId} aria-label="节点搜索结果">
          {matches.length ? matches.map(node => <button type="button" key={node.id} onClick={() => select(node.id,true)}>
            <strong>{node.title}</strong><span>{node.manual ? "手动笔记" : `${node.sources.length} 个视频来源`}</span>
          </button>) : <p role="status">没有找到匹配的节点。</p>}
        </div>}
      </form>
      <div className="knowledge-graph-modes" role="group" aria-label="图谱范围">
        <button aria-pressed={mode === "global"} onClick={() => setMode("global")}>全图</button>
        <button aria-pressed={mode === "local"} disabled={!data.nodes.length} onClick={showLocal}>关联网络</button>
      </div>
      {mode === "local" && <label className="knowledge-graph-depth">关联层级 <select aria-label="关联层级" value={depth}
        onChange={event => setDepth(Number(event.target.value))}>
        <option value={1}>1 层</option><option value={2}>2 层</option><option value={3}>3 层</option>
      </select></label>}
    </div>
    {notice && <p className="knowledge-graph-notice" role="status">{notice}</p>}
    {data.nodes.length ? <div className="knowledge-graph-grid">
      <div className="knowledge-graph-board">
        <GraphCanvas key={JSON.stringify([focus,network.layout.width,network.layout.height])} {...network} selected={active?.id} select={select} connections={connections}/>
        <div className="knowledge-graph-caption">
          <span>{focus ? `显示 ${network.nodes.length} 个关联节点` : "拖动平移，缩放查看节点"}</span>
          {active && <button onClick={() => noteHeader.current?.focus()}>查看节点笔记 ↓</button>}
        </div>
      </div>
      <aside className="knowledge-graph-note" aria-label="节点笔记">
        {active ? <>
          <div className="knowledge-graph-note-head">
            <p>{active.sources.length ? (active.markdown ? "视频提取 · 已补充" : "视频提取") : "手动添加"}</p>
            <h2 tabIndex={-1} ref={noteHeader}>{active.title}</h2>
            <div className="knowledge-graph-actions">
              {active.markdown && <button onClick={() => setReading(true)}>展开阅读</button>}
              {writable && <button onClick={() => setEditor({kind:"note",node:active})}>{active.markdown ? "编辑笔记" : "补充笔记"}</button>}
              {writable && !scope && data.nodes.length > 1 && <button onClick={() => setEditor({kind:"link",node:active})}>添加关联</button>}
              {mode === "global" && <button onClick={showLocal}>查看关联网络</button>}
            </div>
          </div>
          {active.markdown && <Suspense fallback={<p className="knowledge-graph-prompt">正在读取笔记…</p>}>
            <Markdown markdown={active.markdown}/>
          </Suspense>}
          {active.sources.length > 0 && <section className="knowledge-graph-notes-section" aria-label="视频来源">
            <h3>视频来源</h3><Sources sources={active.sources} open={openSource}/>
          </section>}
          {relations.length > 0 && <section className="knowledge-graph-notes-section" aria-label="直接关系">
            <h3>直接关系 <small>{relations.length}</small></h3>
            {relations.map(edge => {
              const incoming = edge.target === active.id
              const otherId = incoming ? edge.source : edge.target
              const other = nodes.get(otherId)
              if (!other) return null
              return <div className="knowledge-graph-relation" key={`${edge.source}/${edge.target}/${edge.label}`}>
                <button onClick={() => select(other.id,true)}><strong>{other.title}</strong>
                  <small>{incoming ? "←" : "→"} {edge.label}</small></button>
                {!!edge.sources.length && <details><summary>关系依据</summary><Sources sources={edge.sources} open={openSource}/></details>}
              </div>
            })}
          </section>}
          {!active.markdown && !active.sources.length && <p className="knowledge-graph-prompt">这个节点还没有笔记。可以补充定义、例子和阅读资料。</p>}
        </> : <div className="knowledge-graph-note-empty"><h2>选择一个知识节点</h2><p>点击图中的节点，或搜索你想研究的概念。</p></div>}
      </aside>
    </div> : <div className="knowledge-graph-note-empty"><h2>这里还没有知识节点</h2><p>
      {scope ? "视频生成知识后，提取的概念会出现在这里。" : "可以手动添加节点，或从视频中提取有来源的概念。"}
    </p></div>}
    {editor && <GraphEditor key={`${editor.kind}/${editor.kind === "new" ? "" : editor.node.id}`} editor={editor}
      nodes={data.nodes} close={() => setEditor(null)} saved={saved}/>}
    {reading && active && <GraphReading node={active} open={openSource} close={() => setReading(false)}/>}
  </section>
}

function Sources({sources,open}:{sources:GraphSource[]; open:OpenSource}) {
  return <div className="knowledge-graph-sources">{sources.map((source,index) => <article key={`${source.video_id}/${index}`}>
    <button className="knowledge-graph-origin" onClick={() => open(source.video_id)}>{source.video_title} ↗</button>
    {source.text && <p>{source.text}</p>}
    {source.evidence.length > 0 && <details>
      <summary>原文依据 · {source.evidence.length} 段</summary>
      {source.evidence.map(ref => <blockquote key={ref.segment_id}>
        <p>{ref.original_text}</p>
        {ref.start_ms !== null && Number.isFinite(ref.start_ms) && <button onClick={() => open(source.video_id,ref.start_ms ?? undefined)}>
          ▶ {time(ref.start_ms/1000)} 播放原片</button>}
      </blockquote>)}
    </details>}
  </article>)}</div>
}

function GraphReading({node,open,close}:{node:GraphNode; open:OpenSource; close:()=>void}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => dialog.current?.showModal(),[])
  return <dialog ref={dialog} className="knowledge-graph-editor knowledge-graph-reader" aria-labelledby={heading}
    onCancel={event => {event.preventDefault();close()}}>
    <div className="knowledge-graph-editor-head"><h2 id={heading}>{node.title}</h2><button aria-label="关闭阅读" onClick={close}>×</button></div>
    <Suspense fallback={<p>正在读取笔记…</p>}><Markdown markdown={node.markdown ?? ""}/></Suspense>
    {node.sources.length > 0 && <section className="knowledge-graph-notes-section" aria-label="视频来源">
      <h3>视频来源</h3><Sources sources={node.sources} open={(id,ms) => {close();open(id,ms)}}/>
    </section>}
  </dialog>
}

function GraphEditor({editor,nodes,close,saved}:{editor:Editor;nodes:GraphNode[];close:()=>void;saved:(id:string,message:string)=>Promise<void>}) {
  const [title,setTitle] = useState(editor.kind === "new" ? "" : editor.node.title)
  const [markdown,setMarkdown] = useState(editor.kind === "new" ? "" : editor.node.markdown ?? "")
  const {request} = useVideo()
  const [target,setTarget] = useState("")
  const [label,setLabel] = useState("")
  const [preview,setPreview] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState("")
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  useEffect(() => dialog.current?.showModal(),[])

  async function submit(event:FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    try {
      if (editor.kind === "link") {
        await request<GraphEdge>("/graph/links",put("PUT",{source:editor.node.id,target,label:label.trim()}))
        await saved(editor.node.id,"关联已保存。")
      } else {
        const node = editor.kind === "new"
          ? await request<GraphNode>("/graph/nodes",put("POST",{title:title.trim(),markdown}))
          : await request<GraphNode>(`/graph/nodes?node_id=${encodeURIComponent(editor.node.id)}`,put("PATCH",{
            markdown,...(editor.node.manual ? {title:title.trim()} : {}),
          }))
        await saved(node.id,editor.kind === "new" ? "知识节点已创建。" : "笔记已保存。")
      }
    } catch (failure) {
      setError((failure as Error).message)
      setBusy(false)
    }
  }

  return <dialog ref={dialog} className="knowledge-graph-editor" aria-labelledby={heading}
    onCancel={event => {event.preventDefault();if (!busy) close()}}>
    <form onSubmit={submit}>
      <div className="knowledge-graph-editor-head">
        <h2 id={heading}>{editor.kind === "new" ? "新建知识节点" : editor.kind === "link" ? "添加知识关联" : "编辑节点笔记"}</h2>
        <button type="button" aria-label="关闭编辑器" disabled={busy} onClick={close}>×</button>
      </div>
      {editor.kind === "link" ? <>
        <p>从「{editor.node.title}」连到另一个节点。</p>
        <label>关联节点<select autoFocus required value={target} onChange={event => setTarget(event.target.value)}>
          <option value="">选择知识节点</option>
          {nodes.filter(node => node.id !== editor.node.id).map(node => <option key={node.id} value={node.id}>{node.title}</option>)}
        </select></label>
        <label>关系说明<input required maxLength={80} placeholder="例如：应用于、解释、对比" value={label}
          onChange={event => setLabel(event.target.value)}/></label>
      </> : <>
        <label>节点名称<input autoFocus required maxLength={120} value={title} readOnly={editor.kind === "note" && !editor.node.manual}
          placeholder="例如：主动回忆" onChange={event => setTitle(event.target.value)}/></label>
        <div className="knowledge-graph-editor-switch"><label htmlFor={`${heading}-markdown`}>Markdown 笔记</label>
          <button type="button" aria-pressed={preview} onClick={() => setPreview(value => !value)}>{preview ? "返回编辑" : "预览"}</button></div>
        {preview && <div className="knowledge-graph-preview"><Suspense fallback={null}>
          {markdown.trim() ? <Markdown markdown={markdown}/> : <p>还没有笔记内容。</p>}
        </Suspense></div>}
        <textarea id={`${heading}-markdown`} hidden={preview} value={markdown} onChange={event => setMarkdown(event.target.value)}
          maxLength={40000} placeholder="粘贴或输入 Markdown，记录定义、例子和资料链接。"/>
      </>}
      {error && <p role="alert">{error}</p>}
      <div className="knowledge-graph-editor-actions"><button type="button" onClick={close} disabled={busy}>取消</button>
        <button className="primary" disabled={busy || (editor.kind === "link" ? !target || !label.trim() : !title.trim())}>
          {busy ? "保存中…" : "保存"}</button></div>
    </form>
  </dialog>
}
