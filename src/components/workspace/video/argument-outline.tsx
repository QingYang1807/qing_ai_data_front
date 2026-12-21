import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties } from "react"
import { projectArgument, relationKey } from "./argument-projection"
import { EvidenceExcerpt } from "./evidence-excerpt"
import type { ArgumentModel, SourceEvidence } from "./knowledge-v2"
import "./argument-outline.css"

const nodeLabels = new Map(Object.entries({
  issue:"议题",claim:"观点",premise:"前提",reason:"理由",evidence:"证据",example:"案例",
  counterargument:"反对意见",rebuttal:"反驳",response:"回应",conclusion:"结论",uncertainty:"待核实",
  limit:"适用边界",concept:"概念",event:"事件",step:"步骤",topic:"主题",
}))
const relationLabels = new Map(Object.entries({
  supports:"支持",contradicts:"反对",explains:"解释",elaborates:"补充",causes:"导致",
  respondsto:"回应",qualifies:"限定",exemplifies:"举例",relatedto:"关联",
}))
const propositionKinds = new Set([
  "claim","premise","reason","counterargument","rebuttal","response","conclusion",
])

type Props = {
  argument:ArgumentModel
  evidence:Record<string,SourceEvidence>
  initialNodeId?:string
  contextTitle?:string
  cardTitles?:Record<string,string>
  onOpenCard:(id:string)=>void
  onEvidence:(refs:SourceEvidence[])=>void
  onPlay:(ms:number)=>void
}

export function ArgumentOutline({argument,evidence,initialNodeId,contextTitle,cardTitles,onOpenCard,onEvidence,onPlay}:Props) {
  const graph = useMemo(() => projectArgument(argument),[argument])
  const [branches,setBranches] = useState<Record<string,boolean>>({})
  const [detail,setDetail] = useState<string|null>(() => graph.roots.find(id => !!graph.nodes.get(id)?.evidence_ids.length) ?? null)
  const [focusNode,setFocusNode] = useState<{id:string}|null>(null)
  const initialApplied = useRef<string|undefined>(undefined)
  const rowButtons = useRef(new Map<string,HTMLButtonElement>())
  const headingId = useId()
  const isArgument = argument.nodes.some(node => propositionKinds.has(node.kind))
  const issue = contextTitle === argument.issue || graph.roots.some(id => graph.nodes.get(id)?.title === argument.issue) ? "" : argument.issue
  const isExpanded = (id:string) => branches[id] ??
    (!graph.parents.has(id) && ["issue","topic"].includes(graph.nodes.get(id)?.kind ?? ""))
  const allExpanded = [...graph.children.keys()].every(isExpanded)

  useEffect(() => {
    if (!initialNodeId) {
      initialApplied.current = undefined
      return
    }
    if (initialApplied.current === initialNodeId || !graph.nodes.has(initialNodeId)) return
    initialApplied.current = initialNodeId
    setDetail(initialNodeId)
    setFocusNode({id:initialNodeId})
    setBranches(previous => revealAncestors(initialNodeId,graph.parents,previous))
  },[graph,initialNodeId])

  useLayoutEffect(() => {
    if (!focusNode) return
    const target = rowButtons.current.get(focusNode.id)
    target?.scrollIntoView({block:"nearest"})
    target?.focus({preventScroll:true})
  },[focusNode])

  function openRelated(id:string) {
    setDetail(id)
    setFocusNode({id})
    setBranches(previous => revealAncestors(id,graph.parents,previous))
  }

  function renderBranch(id:string, depth:number, relation?:string) {
    const node = graph.nodes.get(id)
    if (!node) return null
    const children = graph.children.get(id) ?? []
    const related = graph.links.get(id) ?? []
    const expanded = isExpanded(id)
    const selected = detail === id
    const controls = headingId + "-" + id
    const label = relation && relationKey(relation) !== "relatedto" ?
      (relationLabels.get(relationKey(relation)) ?? nodeLabels.get(node.kind)) : nodeLabels.get(node.kind)
    const refs = [...new Set(node.evidence_ids)].flatMap(key => Object.prototype.hasOwnProperty.call(evidence,key) ? [evidence[key]] : [])
    const cardIds = [...new Set(node.card_ids)]
    const cardTitle = (cardId:string,index:number) => cardTitles?.[cardId] ??
      (cardIds.length === 1 ? "查看知识卡片" : `相关卡片 ${index+1}`)
    return <li className="outline-node" key={id} style={{"--outline-level":Math.min(depth,4)} as CSSProperties}>
      <div className="outline-node-row">
        {children.length > 0 ?
          <button type="button" className="outline-expand" aria-label={expanded ? `收起分支 ${node.title}` : `展开分支 ${node.title}`}
            aria-expanded={expanded} aria-controls={controls+"-children"}
            onClick={() => setBranches(previous => ({...previous,[id]:!expanded}))}><span aria-hidden="true"/></button> :
          <span className="outline-dot" aria-hidden="true"/>}
        <button type="button" className="outline-node-title" aria-expanded={selected} aria-controls={controls+"-detail"}
          onClick={() => setDetail(selected ? null : id)} ref={element => {
            if (element) rowButtons.current.set(id,element)
            else rowButtons.current.delete(id)
          }}>
          <span className="outline-labels">
            <span className="outline-node-name">{node.title}</span>
            {(label || node.speaker) && <small className="outline-meta">
              {label}{label && node.speaker ? " · " : ""}{node.speaker}
            </small>}
          </span>
          {children.length > 0 && <small className="outline-child-count">{children.length} 项</small>}
        </button>
      </div>
      <div className="outline-node-detail" id={controls+"-detail"} hidden={!selected}>
        {selected && <>
          {node.text && <p className="outline-node-text">{node.text}</p>}
          <EvidenceExcerpt refs={refs} onPlay={onPlay}/>
          {(refs.length > 0 || cardIds.length > 0) && <div className="outline-actions">
            {refs.length > 0 && <button type="button" className="outline-action outline-source" aria-haspopup="dialog"
              onClick={() => onEvidence(refs)}>原文依据 · {refs.length} 段</button>}
            {cardIds.map((cardId,index) => <button type="button" className="outline-action" key={cardId}
              onClick={() => onOpenCard(cardId)}>{cardTitle(cardId,index)}<span aria-hidden="true"> ↗</span></button>)}
          </div>}
          {related.length > 0 && <div className="outline-related">
            <p>关联内容</p>
            <ul>{related.map((link,index) =>
              <li key={link.id+"-"+link.relation+"-"+index}>
                <button type="button" onClick={() => openRelated(link.id)}>
                  <span className="outline-relation-label">{relationLabels.get(relationKey(link.relation)) ?? "关联"}{link.direction === "incoming" ? " ←" : " →"}</span>
                  <span>{graph.nodes.get(link.id)?.title}</span>
                </button>
              </li>)}
            </ul>
          </div>}
          {!node.text && refs.length === 0 && cardIds.length === 0 && related.length === 0 &&
            <p className="outline-empty">此项没有补充说明。</p>}
        </>}
      </div>
      {children.length > 0 && <ul className="outline-child-list" id={controls+"-children"} hidden={!expanded}>
        {expanded && children.map(child => renderBranch(child.id,depth+1,child.relation))}
      </ul>}
    </li>
  }

  return <section className="argument-outline" aria-labelledby={headingId}>
    <div className="outline-heading">
      <div>
        <h2 id={headingId}>{isArgument ? "观点树" : "主题大纲"}</h2>
        {issue && <p className="outline-issue">{issue}</p>}
      </div>
      {graph.children.size > 1 && <button className="outline-toggle-all" type="button"
        onClick={() => setBranches(Object.fromEntries([...graph.children.keys()].map(id => [id,!allExpanded])))}>
        {allExpanded ? "收起全部" : "展开全部"}
      </button>}
    </div>
    {graph.roots.length ?
      <ul className="outline-root-list">{graph.roots.map(id => renderBranch(id,0))}</ul> :
      <p className="outline-empty">这条视频暂无可展开的主题。</p>}
  </section>
}

function revealAncestors(id:string, parents:Map<string,string>, previous:Record<string,boolean>) {
  const next = {...previous}
  let ancestor = parents.get(id)
  while (ancestor) {
    next[ancestor] = true
    ancestor = parents.get(ancestor)
  }
  return next
}
