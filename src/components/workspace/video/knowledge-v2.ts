import type { Evidence } from "./insights"

export type SourceEvidence = {
  segment_id:string
  original_text:string
  start_ms:number|null
  end_ms:number|null
  speaker?:string|null
}

export type ArgumentModel = {
  issue:string
  nodes:{id:string;kind:string;title:string;text:string;speaker?:string|null;evidence_ids:string[];card_ids:string[]}[]
  edges:{source:string;target:string;relation:string}[]
  root_ids:string[]
}

export type KnowledgeCardRecord = {
  id:string
  kind:string
  title:string
  takeaway:string
  context?:string
  sections:{kind:"detail"|"example"|"boundary";title:string;text:string;evidence_ids:string[]}[]
  application?:string
  importance:number
  evidence_ids:string[]
  review_question?:string
  review_answer?:string
  related_card_ids?:string[]
  related_node_ids?:string[]
  frame_evidence_id?:string
  archived?:boolean
}

export type KnowledgeDocument = {
  schema_version:number
  source:"generated"|"legacy"
  video_id:string
  title:string
  content_type:string
  evidence:Record<string,SourceEvidence>
  summary:{lead:string;highlights:{title:string;text:string;evidence_ids:string[];card_ids:string[]}[];overview:string[]}
  chapters:{id:string;title:string;text:string;start_ms:number|null;end_ms:number|null;evidence_ids:string[]}[]
  cards:KnowledgeCardRecord[]
  argument:ArgumentModel
}

export type KnowledgeScope = "full"|"summary"|"cards"|"arguments"
export type ReviewStatus = "mastered"|"uncertain"|"learning"

export function sourceRefs(doc:KnowledgeDocument, ids:string[]):SourceEvidence[] {
  return Array.from(new Set(ids),id => doc.evidence[id]).filter(Boolean)
}

function asCardEvidence(ref:SourceEvidence):Evidence {
  return {...ref, start_ms:ref.start_ms ?? Number.NaN, end_ms:ref.end_ms ?? undefined}
}

export function readingCards(doc:KnowledgeDocument) {
  return doc.cards.map(card => ({
    ...card,
    text:card.takeaway,
    evidence:sourceRefs(doc,card.evidence_ids).map(asCardEvidence),
    sections:card.sections.map(part => ({...part,evidence:sourceRefs(doc,part.evidence_ids).map(asCardEvidence)})),
    question:card.review_question ?? "",
    application:card.application ?? "",
    related_node_ids:card.related_node_ids?.length ? card.related_node_ids :
      doc.argument.nodes.filter(node => node.card_ids.includes(card.id)).map(node => node.id),
  }))
}
