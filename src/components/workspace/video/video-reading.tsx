import { useEffect, useId, useMemo, useRef, useState } from "react"
import type { ReactNode } from "react"
import type { KnowledgeDocument, KnowledgeScope, SourceEvidence } from "./knowledge-v2"
import { sourceRefs } from "./knowledge-v2"
import { time } from "./insights"
import type { Topic } from "./insights"
import { EvidenceExcerpt } from "./evidence-excerpt"
import type { NoteFields } from "./note-reader"
import "./video-reading.css"

const videoSections = ["摘要","知识卡片","观点树","思维导图","AI 问答","AI 分析","逐字稿","文稿","资产"] as const
export const sections = ["笔记",...videoSections] as const
export type Section = (typeof sections)[number]

export function readingSections(note:NoteFields):readonly Section[] {
  if (!note.note_type) return videoSections
  return note.note_type === "image" || note.note_type === "text" || note.audio_tracks === 0 ? ["笔记","资产"] : sections
}

export function Menu({label,children,className=""}:{label:string;children:ReactNode;className?:string}) {
  return <details className={"reader-menu " + className}
    onKeyDown={event => {
      if (event.key !== "Escape" || !event.currentTarget.open) return
      event.currentTarget.open = false
      event.currentTarget.querySelector("summary")?.focus()
    }}
    onClick={event => {
      if ((event.target as HTMLElement).closest("button,a")) event.currentTarget.open = false
    }}>
    <summary>{label}</summary><div className="reader-menu-options">{children}</div>
  </details>
}

export function ReadingNavigation({section,metadata,onSelect}:{section:Section;metadata:NoteFields;onSelect:(name:Section)=>void}) {
  return <nav className="reader-nav" aria-label={metadata.note_type ? "笔记档案" : "视频档案"}>
    {readingSections(metadata).map(name => <button key={name} aria-current={name===section ? "page" : undefined}
      onClick={() => onSelect(name)}>{name}</button>)}
  </nav>
}

export function CopyTranscript({segments}:{segments?:{text:string}[]}) {
  const text = useMemo(() => segments?.map(row => row.text).join("\n") ?? "", [segments])
  const [notice,setNotice] = useState("")

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(""), 2500)
    return () => window.clearTimeout(timer)
  }, [notice])

  function copy() {
    setNotice("")
    void writeText(text).then(
      () => setNotice("已复制全文"),
      () => setNotice("复制失败，请检查剪贴板权限后重试"),
    )
  }

  return <>
    <button type="button" disabled={!text.trim()} onClick={copy}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
        <rect x="8" y="8" width="13" height="13" rx="2"/>
        <path d="M16 5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2"/>
      </svg>
      复制全文
    </button>
    <span role="status">{notice}</span>
  </>
}

async function writeText(text:string) {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)

  // Some mobile webviews only support copying a selection.
  const active = document.activeElement
  const field = document.createElement("textarea")
  field.className = "transcript-clipboard"
  field.readOnly = true
  field.value = text
  document.body.append(field)
  try {
    field.focus({preventScroll:true})
    field.select()
    if (!document.execCommand("copy")) throw Error("Copy unavailable")
  } finally {
    field.remove()
    if (active instanceof HTMLElement) active.focus({preventScroll:true})
  }
}

export function ReaderTitle({title}:{title:string}) {
  const words:string[] = []
  if (/\p{Script=Han}/u.test(title) && typeof Intl.Segmenter === "function") {
    for (const {segment} of new Intl.Segmenter("zh",{granularity:"word"}).segment(title)) {
      if (words.length && /^[，、。；：！？）】」』,.!?]/u.test(segment)) words[words.length-1] += segment
      else words.push(segment)
    }
  }
  return <h1 className="reader-h1" aria-label={title} dir="auto">{words.length ? words.map((word,index) =>
    /^\s+$/u.test(word) || Array.from(word).length > 18 ? word : <span key={index}>{word}</span>,
  ) : title}</h1>
}

export function VideoSource({platform,author,duration,title,url}:{
  platform:string; author?:string; duration:string; title:string; url?:string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const label = useId()
  return <div className="reader-credit">
    <button type="button" className="reader-origin" aria-label={`查看来源 · ${platform}`} aria-haspopup="dialog"
      onClick={() => dialog.current?.showModal()}>{platform} <span aria-hidden="true">⌄</span></button>
    {author && <span className="reader-author">{author}</span>}
    {duration && <time>{duration}</time>}
    <dialog className="reader-source-dialog" ref={dialog} aria-labelledby={label}>
      <header className="reader-dialog-bar">
        <h2 id={label}>原始来源</h2>
        <button type="button" autoFocus onClick={() => dialog.current?.close()}>关闭</button>
      </header>
      <div className="reader-source-body">
        <div className="reader-source-meta">{[platform,author,duration].filter(Boolean).join(" · ")}</div>
        <h3>原始标题</h3><p dir="auto">{title}</p>
        {url && <a href={url} target="_blank" rel="noreferrer">打开来源页面 ↗</a>}
      </div>
    </dialog>
  </div>
}

const scopes:Record<KnowledgeScope,string> = {full:"完整知识档案",summary:"摘要",cards:"知识卡片",arguments:"观点树"}

export function ReaderActions({exportUrl,hasV2,supported,busy,onGenerate,onSearch,onAssets,onGraph}:{
  exportUrl:string;hasV2:boolean;supported:boolean;busy:boolean;onGenerate:(scope:KnowledgeScope)=>void;onSearch?:()=>void;
  onAssets:()=>void;onGraph?:()=>void
}) {
  return <Menu label="档案操作 ▾">
    {onSearch && <button onClick={onSearch}>搜索知识库</button>}
    {onGraph && <button onClick={onGraph}>在图谱查看概念</button>}
    <button onClick={onAssets}>管理档案资产</button>
    <a href={exportUrl}>导出档案 ZIP</a>
    {supported && (hasV2 ? (Object.keys(scopes) as KnowledgeScope[]).map(scope =>
      <button key={scope} disabled={busy} onClick={() => onGenerate(scope)}>重新生成{scopes[scope]}</button>) :
      <button disabled={busy} onClick={() => onGenerate("full")}>生成新版知识档案</button>)}
  </Menu>
}

export function KnowledgeSummary({doc,chapterTopics,onCard,onEvidence,onPlay}:{
  doc:KnowledgeDocument;chapterTopics?:Topic[];onCard:(id:string)=>void;onEvidence:(refs:SourceEvidence[])=>void;onPlay:(ms:number)=>void
}) {
  const {summary,chapters}=doc
  const cards = new Map(doc.cards.map(card => [card.id,card]))
  const topicByChapter = new Map((chapterTopics ?? []).map(topic => [topic.id,topic]))
  return <section className="reader-summary" aria-label="视频摘要">
    {summary.lead && <p className="reader-lead">{summary.lead}</p>}
    {summary.highlights.length > 0 && <section className="reader-highlights">
      <h2>速读要点</h2>
      <ol>{summary.highlights.map((point,index) => {
        const refs = sourceRefs(doc,point.evidence_ids)
        const related = point.card_ids.flatMap(id => cards.get(id) ? [cards.get(id)!] : [])
        return <li key={index}>
          <h3>{point.title}</h3><p>{point.text}</p>
          <EvidenceExcerpt refs={refs} onPlay={onPlay}/>
          {(refs.length > 0 || related.length > 0) && <div className="reader-inline-actions">
            {refs.length > 0 && <button onClick={() => onEvidence(refs)}>原文依据 · {refs.length} 段</button>}
            {related.map(card => <button key={card.id} onClick={() => onCard(card.id)}>知识卡片 · {card.title} →</button>)}
          </div>}
        </li>
      })}</ol>
    </section>}
    {chapters.length > 0 && <section className="reader-chapters">
      <h2>按章节精读</h2>
      <ol className="reader-chapter-list">{chapters.map(chapter => {
        const {start_ms:start,end_ms:end}=chapter
        const points = topicByChapter.get(chapter.id)?.points ?? []
        return <li key={chapter.id}>
          {start !== null && Number.isFinite(start) ?
            <button className="reader-chapter-play" aria-label={"播放章节 "+chapter.title} onClick={() => onPlay(start)}>
              <time>{time(start/1000)}{end !== null && end > start ? " – " + time(end/1000) : ""}</time>
              <strong>{chapter.title}</strong><span aria-hidden="true">▶</span>
            </button> :
            <h3>{chapter.title} <small>暂无时间戳</small></h3>}
          {chapter.text && <p>{chapter.text}</p>}
          {points.length > 0 && <ul className="reader-chapter-points">{points.map((point,index) =>
            <li key={index}><h4>{point.title}</h4><p>{point.text}</p>
              <EvidenceExcerpt refs={point.evidence} onPlay={onPlay} limit={1}/></li>,
          )}</ul>}
        </li>
      })}</ol>
    </section>}
    {summary.overview.length > 0 && <details className="reader-full">
      <summary>详细摘要</summary>
      <div>{summary.overview.map((paragraph,index) => <p key={index}>{paragraph}</p>)}</div>
    </details>}
    {!summary.lead && !summary.highlights.length && !chapters.length && !summary.overview.length &&
      <p className="reader-empty">这个档案暂无摘要。可以查看原片或逐字稿。</p>}
  </section>
}
