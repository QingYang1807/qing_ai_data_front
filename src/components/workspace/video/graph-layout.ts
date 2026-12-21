export type GraphPoint = {x:number; y:number}
type Connection = {source:string; target:string}

export function graphConnections(ids:readonly string[], edges:readonly Connection[]) {
  const neighbours = new Map(ids.map(id => [id,new Set<string>()]))
  for (const edge of edges) {
    if (!neighbours.has(edge.source) || !neighbours.has(edge.target)) continue
    neighbours.get(edge.source)?.add(edge.target)
    neighbours.get(edge.target)?.add(edge.source)
  }
  return neighbours
}

function layersFrom(root:string, neighbours:ReturnType<typeof graphConnections>, seen:Set<string>, maxDepth = Infinity) {
  const layers = [[root]]
  seen.add(root)
  for (let depth = 0; depth < maxDepth; depth++) {
    const next:string[] = []
    for (const id of layers[depth]) {
      for (const other of neighbours.get(id) ?? []) {
        if (!seen.has(other)) {
          seen.add(other)
          next.push(other)
        }
      }
    }
    if (!next.length) break
    layers.push(next)
  }
  return layers
}

export function localGraphIds(root:string, neighbours:ReturnType<typeof graphConnections>, depth:number) {
  return new Set(layersFrom(root,neighbours,new Set(),depth).flat())
}

function cluster(layers:string[][]) {
  const points = new Map<string,GraphPoint>([[layers[0][0],{x:0,y:0}]])
  let radius = 0
  for (const nodes of layers.slice(1)) {
    let placed = 0
    while (placed < nodes.length) {
      radius += 86
      const count = Math.min(nodes.length - placed,Math.floor(2*Math.PI*radius/91))
      const offset = count === 1 ? 0 : -Math.PI/2
      for (let i = 0; i < count; i++) {
        const radians = offset + i*2*Math.PI/count
        points.set(nodes[placed+i],{x:Math.cos(radians)*radius,y:Math.sin(radians)*radius})
      }
      placed += count
    }
  }
  return {points,width:radius*2+132,height:radius*2+104}
}

export function layoutGraph(neighbours:ReturnType<typeof graphConnections>, focus?:string) {
  if (focus) {
    const group = cluster(layersFrom(focus,neighbours,new Set()))
    return {width:group.width,height:group.height,points:new Map(Array.from(group.points,([id,p]) =>
      [id,{x:p.x+group.width/2,y:p.y+group.height/2}]))}
  }

  const roots = [...neighbours.keys()].sort((a,b) => (neighbours.get(b)?.size ?? 0)-(neighbours.get(a)?.size ?? 0))
  const seen = new Set<string>()
  const groups = roots.flatMap(id => seen.has(id) ? [] : [cluster(layersFrom(id,neighbours,seen))])
  groups.sort((a,b) => b.width-a.width)
  const rowLimit = Math.max(groups[0]?.width ?? 0,Math.sqrt(groups.reduce((area,g) => area+g.width*g.height,0)*1.62))
  const points = new Map<string,GraphPoint>()
  let x = 0, y = 0, rowHeight = 0, width = 0
  for (const group of groups) {
    if (x > 0 && x+group.width > rowLimit) {
      x = 0
      y += rowHeight
      rowHeight = 0
    }
    for (const [id,p] of group.points) points.set(id,{x:x+group.width/2+p.x,y:y+group.height/2+p.y})
    x += group.width
    width = Math.max(width,x)
    rowHeight = Math.max(rowHeight,group.height)
  }
  return {points,width:width || 132,height:y+rowHeight || 104}
}
