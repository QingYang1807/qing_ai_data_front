import { useEffect, useRef, useState } from "react"
import type { PointerEvent } from "react"
import type { GraphEdge, GraphNode } from "./graph-workspace"
import type { graphConnections, GraphPoint, layoutGraph } from "./graph-layout"

type View = GraphPoint & {scale:number}

export function GraphCanvas({nodes,edges,layout,selected,select,connections}:{
  nodes:GraphNode[]; edges:GraphEdge[]; layout:ReturnType<typeof layoutGraph>; selected?:string;
  select:(id:string)=>void; connections:ReturnType<typeof graphConnections>
}) {
  const surface = useRef<HTMLDivElement>(null)
  const [size,setSize] = useState({width:0,height:0})
  const [custom,setCustom] = useState<View|null>(null)
  const pointer = useRef<{id:number; start:GraphPoint; origin:View}|null>(null)
  const moved = useRef(false)
  const activeNeighbours = selected ? connections.get(selected) : undefined
  const fit = Math.min(1.45,(size.width || 640)/layout.width,(size.height || 420)/layout.height)
  const view = custom ?? {scale:fit,x:(size.width-layout.width*fit)/2,y:(size.height-layout.height*fit)/2}

  useEffect(() => {
    const element = surface.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      setSize({width:entry.contentRect.width,height:entry.contentRect.height})
    })
    observer.observe(element)
    return () => observer.disconnect()
  },[])

  function zoom(ratio:number) {
    const scale = Math.max(Math.min(.06,fit),Math.min(4,view.scale*ratio))
    const factor = scale/view.scale
    setCustom({scale,x:size.width/2+(view.x-size.width/2)*factor,y:size.height/2+(view.y-size.height/2)*factor})
  }

  function pointerDown(event:PointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || pointer.current) return
    moved.current = false
    const target = event.target as Element
    pointer.current = {id:event.pointerId,start:{x:event.clientX,y:event.clientY},origin:view}
    target.setPointerCapture(event.pointerId)
  }

  function pointerMove(event:PointerEvent<HTMLDivElement>) {
    const start = pointer.current
    if (start?.id !== event.pointerId) return
    const dx = event.clientX-start.start.x, dy = event.clientY-start.start.y
    if (!moved.current && Math.hypot(dx,dy) < 5) return
    moved.current = true
    setCustom({...start.origin,x:start.origin.x+dx,y:start.origin.y+dy})
  }

  function pointerUp(event:PointerEvent<HTMLDivElement>) {
    if (pointer.current?.id === event.pointerId) pointer.current = null
  }

  return <>
    <div className="knowledge-graph-surface" ref={surface} tabIndex={0}
      aria-label="图谱画布，可拖动，或用方向键平移、加减键缩放"
      onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerUp}
      onPointerCancel={pointerUp} onLostPointerCapture={pointerUp}
      onClickCapture={event => {
        if (moved.current && event.detail) {
          moved.current = false
          event.stopPropagation()
        }
      }} onKeyDown={event => {
        if (event.target !== event.currentTarget) return
        const motion:Record<string,GraphPoint> = {ArrowLeft:{x:44,y:0},ArrowRight:{x:-44,y:0},ArrowUp:{x:0,y:44},ArrowDown:{x:0,y:-44}}
        const delta = motion[event.key]
        if (delta) {event.preventDefault();setCustom({...view,x:view.x+delta.x,y:view.y+delta.y})}
        if (event.key === "+" || event.key === "=") {event.preventDefault();zoom(1.3)}
        if (event.key === "-") {event.preventDefault();zoom(1/1.3)}
        if (event.key === "Home") {event.preventDefault();setCustom(null)}
      }}>
      <div className="knowledge-graph-world" style={{width:layout.width,height:layout.height,
        transform:`translate(${view.x}px,${view.y}px) scale(${view.scale})`}}>
        <svg aria-hidden="true" width={layout.width} height={layout.height}>
          {edges.map(edge => {
            const from = layout.points.get(edge.source), to = layout.points.get(edge.target)
            if (!from || !to) return null
            return <line key={`${edge.source}/${edge.target}/${edge.label}`} x1={from.x} x2={to.x} y1={from.y} y2={to.y}
              className={edge.source === selected || edge.target === selected ? "linked" : undefined}/>
          })}
        </svg>
        {nodes.map(node => {
          const point = layout.points.get(node.id)
          if (!point) return null
          const degree = connections.get(node.id)?.size ?? 0
          const chosen = node.id === selected
          const linked = activeNeighbours?.has(node.id)
          const showLabel = chosen || linked || view.scale >= .72 || nodes.length <= 30
          const radius = Math.min(14,5.5+Math.sqrt(degree)*1.8)
          return <button className="knowledge-graph-point" key={node.id} style={{left:point.x,top:point.y}}
            aria-label={node.title} title={node.title} aria-pressed={chosen} data-related={linked ? "true" : undefined}
            data-kind={node.manual ? "manual" : undefined} onClick={() => select(node.id)}>
            <span className="knowledge-graph-dot" style={{width:radius*2,height:radius*2}}/>
            {showLabel && <span className="knowledge-graph-point-label">{node.title}</span>}
          </button>
        })}
      </div>
    </div>
    <div className="knowledge-graph-controls">
      <button aria-label="缩小图谱" onClick={() => zoom(1/1.3)}>−</button><output aria-label="图谱缩放">{Math.round(view.scale*100)}%</output>
      <button aria-label="放大图谱" onClick={() => zoom(1.3)}>+</button><button onClick={() => setCustom(null)}>适应画布</button>
    </div>
  </>
}
