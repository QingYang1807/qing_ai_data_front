import type { Note, PointKind, Topic } from "./insights"

export type Node = {
  id:string
  title:string
  note?:Note
  kind?:PointKind
  children:Node[]
}
export type Layout = "balanced" | "right" | "down"
export type Placed = {node:Node; x:number; y:number; width:number; height:number; branch:number; depth:number}
type Size = Pick<Placed,"width"|"height">

export function fitMindLabel(title:string, available:number, measure:(text:string)=>number) {
  const text = title.replace(/\s+/g," ").trim()
  if (measure(text) <= available) return {lines:[text],width:Math.ceil(measure(text))}

  const lines:string[] = []
  let line = ""
  for (const character of text) {
    if (line && measure(line+character) > available) {
      lines.push(line.trimEnd())
      line = ""
    }
    line += line || character !== " " ? character : ""
  }
  if (line) lines.push(line)
  return {lines,width:Math.ceil(Math.max(...lines.map(measure)))}
}

export function mindTree(title:string, topics:Topic[], thesis?:Note|null):Node {
  return {
    id:"root", title:thesis?.title ?? title, note:thesis ?? undefined,
    children:topics.map((topic,i) => {
      const id = topic.id ?? `topic-${i}`
      return {id,title:topic.title,note:topic.note,children:topic.points.map((point,j) => ({
        id:`${id}-point-${j}`, title:point.title, note:point, kind:point.kind,
        children:(point.subpoints ?? []).map((child,k) => ({
          id:`${id}-point-${j}-detail-${k}`, title:child.title, note:child, children:[],
        })),
      }))}
    }),
  }
}

// MindDesk uses subtree extents to space each level and balances whole branches on either side.
export function placeMap(root:Node, mode:Layout, folded:ReadonlySet<string>, measureLabel:(node:Node,depth:number)=>Size) {
  const vertical = mode === "down"
  const gaps = vertical ? 17 : 10
  const entries:Placed[] = []
  const edges:{source:Placed; target:Placed; side:number}[] = []
  const span = new Map<string,number>()
  const sizes = new Map<string,Size>()
  const layerSizes:number[] = []
  const children = (node:Node) => folded.has(node.id) ? [] : node.children
  const sum = (nodes:Node[]) => nodes.reduce((total,node) => total + span.get(node.id)!,0) + Math.max(0,nodes.length-1)*gaps
  function measure(node:Node, depth:number) {
    const branches = children(node)
    branches.forEach(child => measure(child,depth+1))
    const size = measureLabel(node,depth)
    sizes.set(node.id,size)
    layerSizes[depth] = Math.max(layerSizes[depth] ?? 0, vertical ? size.height : size.width)
    span.set(node.id,Math.max(vertical ? size.width : size.height,sum(branches)))
  }
  measure(root,0)
  const rootSize = sizes.get(root.id)!
  const layerStarts = [0]
  layerSizes.forEach((size,depth) => {
    layerStarts.push(layerStarts[depth]+size+(vertical ? 49 : 38))
  })
  const center = {node:root, x:-rootSize.width/2, y:vertical ? 0 : -rootSize.height/2, ...rootSize, depth:0, branch:-1}
  entries.push(center)
  function place(node:Node, parent:Placed, start:number, side:number, branch:number) {
    const depth = parent.depth + 1
    const {width:w,height:h} = sizes.get(node.id)!
    const middle = start + span.get(node.id)! / 2
    const startOfLayer = layerStarts[depth]-rootSize.width/2
    const placed = {node, width:w, height:h, depth, branch,
      x:vertical ? middle-w/2 : side > 0 ? startOfLayer : -startOfLayer-w,
      y:vertical ? layerStarts[depth] : middle-h/2}
    entries.push(placed)
    edges.push({source:parent,target:placed,side})
    let cursor = middle - sum(children(node))/2
    children(node).forEach(child => {
      place(child,placed,cursor,side,branch)
      cursor += span.get(child.id)! + gaps
    })
  }
  const sides:{node:Node; branch:number}[][] = [[],[]]
  const totals = [0,0]
  children(root).forEach((node,branch) => {
    const side = mode === "balanced" && totals[1] < totals[0] ? 1 : 0
    sides[side].push({node,branch})
    totals[side] += span.get(node.id)! + gaps
  })
  sides.forEach((rows,i) => {
    let cursor = -sum(rows.map(row => row.node))/2
    rows.forEach(({node,branch}) => {
      place(node,center,cursor,i === 0 ? 1 : -1,branch)
      cursor += span.get(node.id)! + gaps
    })
  })

  const left = Math.min(...entries.map(e => e.x)) - 32
  const top = Math.min(...entries.map(e => e.y)) - 30
  entries.forEach(e => {e.x -= left; e.y -= top})
  return {
    entries,
    edges:edges.map(({source,target,side}) => {
      const x1 = source.x + source.width*(vertical ? .5 : side > 0 ? 1 : 0)
      const x2 = target.x + target.width*(vertical ? .5 : side > 0 ? 0 : 1)
      const y1 = source.y + source.height*(vertical ? 1 : .5)
      const y2 = target.y + (vertical ? 0 : target.height/2)
      const mx = (x1+x2)/2, my = (y1+y2)/2
      return {id:target.node.id, branch:target.branch, depth:target.depth,
        path:vertical ? `M${x1} ${y1} C${x1} ${my} ${x2} ${my} ${x2} ${y2}` :
          `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`}
    }),
    width:Math.max(...entries.map(e => e.x+e.width))+32,
    height:Math.max(...entries.map(e => e.y+e.height))+30,
  }
}

export function mindDeskFile(root:Node, mode:Layout, folded:ReadonlySet<string>, source:(ms:number)=>string) {
  const now = new Date().toISOString()
  function collect(node:Node,parentId:string|null,order:number):object[] {
    const refs = node.note?.evidence ?? []
    const citations = refs.map(ref => `${source(ref.start_ms)} · ${ref.original_text}`)
    return [{
      id:node.id,parentId,order,text:node.title,collapsed:folded.has(node.id),
      note:[node.note?.text,...citations].filter(Boolean).join("\n\n"),
      evidence:{status:"unverified", source:refs.length ? source(refs[0].start_ms) : "", verification:""},
    },...node.children.flatMap((child,index) => collect(child,node.id,index))]
  }
  return {
    schemaVersion:"1.0", documentId:crypto.randomUUID(), title:root.title, createdAt:now, updatedAt:now, rootId:root.id,
    nodes:collect(root,null,0), theme:"creative",
    viewSettings:{view:"map",layout:mode === "balanced" ? "mindmap" : mode,edge:"natural",positions:{}},
  }
}
