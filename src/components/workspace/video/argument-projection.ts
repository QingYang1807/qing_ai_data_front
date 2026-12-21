import type { ArgumentModel } from "./knowledge-v2"

type Branch = {id:string; relation:string}
type Link = Branch & {direction:"incoming" | "outgoing"}

const structural = new Set([
  "supports", "contradicts", "explains", "elaborates", "causes", "respondsto", "qualifies", "exemplifies",
])

export function relationKey(value:string) {
  return value.toLowerCase().replace(/[-_\s]/g,"")
}

export function projectArgument(argument:ArgumentModel) {
  const nodes = new Map(argument.nodes.map(node => [node.id,node]))
  const roots = new Set(argument.root_ids.filter(id => nodes.has(id)))
  const parents = new Map<string,string>()
  const children = new Map<string,Branch[]>()
  const links = new Map<string,Link[]>()
  const seen = new Set<string>()

  function link(from:string, to:string, relation:string, direction:Link["direction"]) {
    const entries = links.get(from) ?? []
    entries.push({id:to,relation,direction})
    links.set(from,entries)
  }

  for (const {source,target,relation} of argument.edges) {
    if (source === target || !nodes.has(source) || !nodes.has(target)) continue
    const kind = relationKey(relation)
    const key = JSON.stringify([source,target,kind])
    if (seen.has(key)) continue
    seen.add(key)
    const canNest = structural.has(kind) || (kind === "relatedto" && nodes.get(target)?.kind === "topic")
    if (canNest && !roots.has(source) && !parents.has(source)) {
      let ancestor:string|undefined = target
      while (ancestor && ancestor !== source) ancestor = parents.get(ancestor)
      if (ancestor !== source) {
        parents.set(source,target)
        const siblings = children.get(target) ?? []
        siblings.push({id:source,relation})
        children.set(target,siblings)
        continue
      }
    }
    link(source,target,relation,"outgoing")
    link(target,source,relation,"incoming")
  }

  for (const id of nodes.keys()) {
    if (!parents.has(id)) roots.add(id)
  }
  return {nodes,roots:[...roots],parents,children,links}
}
