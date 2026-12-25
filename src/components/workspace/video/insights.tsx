import { EvidenceExcerpt } from "./evidence-excerpt"
import { time } from "./timestamps"
import "./insights.css"
export { time } from "./timestamps"

export type Evidence = {segment_id:string; original_text:string; start_ms:number; end_ms?:number; speaker?:string|null}
export type Note = {title:string; text:string; evidence:Evidence[]}
export type PointKind = "claim" | "example" | "limit" | "takeaway"
type CardKind = "idea" | "practice" | "distinction"
type AnalysisKind = "reasoning" | "boundary" | "application"
type Point = Note & {kind:PointKind; subpoints?:Note[]}
export type Topic = {id?:string; title:string; note?:Note; points:Point[]}
export type Card = Note & {
  id:string; kind:CardKind; question:string; application:string
  sections?:(Note & {kind:"detail" | "example" | "boundary"})[]
}
type Analysis = Note & {kind:AnalysisKind}
export type Insights = {version?:number; thesis:Note|null; topics:Topic[]; cards:Card[]; analysis:Analysis[]; graph:{nodes:(Note & {id:string})[]}}
type Seek = (milliseconds:number) => void

export function EvidenceLinks({evidence, seek}: {evidence:Evidence[]; seek:Seek}) {
  if (!evidence.length) return null
  return <details className="evidence">
    <summary><span>原文依据 · {evidence.length} 段</span></summary>
    <div className="source-quotes">{evidence.map(ref => <blockquote key={ref.segment_id}>
      <p>{ref.original_text}</p>
      {ref.speaker && <small>{ref.speaker}</small>}
      {Number.isFinite(ref.start_ms) && <button onClick={() => seek(ref.start_ms)} aria-label={`从 ${time(ref.start_ms/1000)} 播放原视频`}>▶ <time>{time(ref.start_ms/1000)}</time> 播放</button>}
    </blockquote>)}</div>
  </details>
}

export const pointLabels: Record<PointKind,string> = {claim:"片中观点",example:"片中例子",limit:"判断边界",takeaway:"知识要点"}
const analysisLabels: Record<AnalysisKind,string> = {reasoning:"论证如何成立",boundary:"证据到哪里为止",application:"可以怎么用"}

const summaryLabels = {author_arguments:"作者论证", inference:"AI 推论", limitations:"条件与局限", further_questions:"待核实问题"}

export function CriticalAnalysis({analysis,summary,seek}: {analysis:Analysis[]; summary?:Record<string,string>; seek:Seek}) {
  if (!analysis.length) {
    const sections = Object.entries(summaryLabels).filter(([key]) => summary?.[key]?.trim())
    if (!sections.length) return <div className="insight-empty">原片证据暂不足以给出进一步分析。</div>
    return <div className="summary">
      <p className="muted">以下内容来自 AI 整理的摘要，没有逐条原文引用。引用前请核对原片。</p>
      {sections.map(([key,label]) => <section key={key}><h3>{label}</h3><p>{summary?.[key]}</p></section>)}
    </div>
  }
  return <section className="insight-section" aria-label="AI 分析">
    <div className="insight-heading"><h2>AI 分析</h2><p>沿着原片判断论证强度，找到值得核实或可以迁移的部分。</p></div>
    <div className="analysis-groups">{(["reasoning","boundary","application"] as const).map(kind => {
      const rows = analysis.filter(item => item.kind === kind)
      return rows.length > 0 && <section className={"analysis-group analysis-" + kind} key={kind}>
        <h3>{analysisLabels[kind]}</h3>
        {rows.map((item,index) => <article key={index}><h4>{item.title}</h4><p>{item.text}</p>
          <EvidenceExcerpt refs={item.evidence} onPlay={seek}/>
          <EvidenceLinks evidence={item.evidence} seek={seek}/></article>)}
      </section>
    })}</div>
  </section>
}
