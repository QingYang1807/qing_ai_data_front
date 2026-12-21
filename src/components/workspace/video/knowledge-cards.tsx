import { useEffect, useRef, useState } from "react"
import type { ReactNode } from "react"
import { EvidenceExcerpt } from "./evidence-excerpt"
import { useVideo } from "./api"
import { archiveLink, downloadFile, fileName } from "./exports"
import type { Evidence } from "./insights"
import { cardArtwork, cardEvidence, cardFrameEvidence, cardHtml, cardKindLabel, cardMarkdown, cardPng, evidenceTime, isTimed, sectionLabels } from "./card-export"
import type { ReadingCard } from "./card-export"
import "./knowledge-cards.css"

type Format = "png" | "html" | "md"
type DisplayEvidence = Evidence & {speaker?:string|null}
export type ReviewStatus = "mastered" | "uncertain" | "learning"
type CardModal = {kind:"frame"; frame:string; cover:string; evidence?:Evidence} | {kind:"export"; url:string; blob:Blob}
type CardProps = {
  cards:ReadingCard[]
  saved:string[]
  onSave:(id:string, saved:boolean)=>Promise<void>
  seek:(ms:number)=>void
  video:{id:string; title:string; attribution:string; cover:string}
  initialCardId?:string
  onOpenArgument?:(id:string)=>void
  argumentTitles?:Record<string,string>
  onEvidence?:(refs:Evidence[])=>void
  reviews?:Record<string,ReviewStatus>
  onReview?:(id:string, status:ReviewStatus)=>Promise<void>
}

const reviewLabels:Record<ReviewStatus,string> = {mastered:"已掌握",uncertain:"模糊",learning:"未掌握"}

function EvidenceEntry({refs,seek,onEvidence}:{
  refs:DisplayEvidence[];seek:(ms:number)=>void;onEvidence?:CardProps["onEvidence"]
}) {
  if (!refs.length) return null
  const label = `原文依据 · ${refs.length} 段`
  if (onEvidence) return <button className="card-evidence-trigger" onClick={() => onEvidence(refs)}>{label} <span aria-hidden="true">↗</span></button>
  return <details className="card-evidence-fallback">
    <summary>{label}</summary>
    <ul>{refs.map(ref => <li key={ref.segment_id}>
      <div>
        {isTimed(ref)
          ? <button className="card-evidence-time" onClick={() => seek(ref.start_ms)} aria-label={`从 ${evidenceTime(ref)} 播放原片`}>{evidenceTime(ref)}</button>
          : <span className="muted">无可用时间戳</span>}
        {ref.speaker && <span className="muted">{ref.speaker}</span>}
      </div>
      <blockquote>{ref.original_text}</blockquote>
    </li>)}</ul>
  </details>
}

function CardDialog({title,actions,onClose,children}:{
  title:string; actions?:ReactNode; onClose:()=>void; children:ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    const close = element?.querySelector<HTMLButtonElement>(".card-dialog-close")
    close?.focus({preventScroll:true})
  }, [])
  const close = () => dialog.current?.close()
  return <dialog ref={dialog} className="card-preview" aria-label={title} onClose={onClose}>
    <div className="card-preview-toolbar">
      <h3>{title}</h3>
      {actions}
      <button className="card-dialog-close" aria-label="关闭预览" onClick={close}>×</button>
    </div>
    <div className="card-preview-image">{children}</div>
  </dialog>
}

function FrameDialog({modal,seek,onClose}:{
  modal:Extract<CardModal,{kind:"frame"}>; seek:(ms:number)=>void; onClose:()=>void
}) {
  const [picture,setPicture] = useState(modal.frame || modal.cover)
  const ref = modal.evidence
  const hasFrame = Boolean(picture && picture === modal.frame)
  return <CardDialog title={hasFrame ? "原片画面" : "视频封面"} onClose={onClose}
    actions={hasFrame && ref && isTimed(ref) && <button onClick={() => {onClose();seek(ref.start_ms)}}>播放 {evidenceTime(ref)}</button>}>
    {/* eslint-disable-next-line @next/next/no-img-element -- Session-protected media and local previews must load directly in the browser. */}
    {picture ? <img src={picture} alt={hasFrame && ref ? `原片画面 ${evidenceTime(ref)}` : "原视频封面"}
      onError={() => setPicture(hasFrame && modal.cover !== modal.frame ? modal.cover : "")}/>
      : <p className="card-image-error">暂时无法加载画面，可从原文依据回看视频。</p>}
  </CardDialog>
}

export function KnowledgeCards({cards,saved,onSave,seek,video,initialCardId,onOpenArgument,argumentTitles,onEvidence,reviews,onReview}:CardProps) {
  const [filter,setFilter] = useState<"all" | "saved">("all")
  const [query,setQuery] = useState("")
  const [kind,setKind] = useState("")
  const [sort,setSort] = useState("original")
  const [selected,setSelected] = useState(initialCardId ?? "")
  const [review,setReview] = useState(false)
  const [revealed,setRevealed] = useState(false)
  const [localReviews,setLocalReviews] = useState<Record<string,ReviewStatus>>({})
  const [saving,setSaving] = useState<string|null>(null)
  const [marking,setMarking] = useState(false)
  const [busy,setBusy] = useState<Format|null>(null)
  const [error,setError] = useState("")
  const [modal,setModal] = useState<CardModal|null>(null)
  const cardHeading = useRef<HTMLHeadingElement>(null)
  const listHeading = useRef<HTMLHeadingElement>(null)
  const answerHeading = useRef<HTMLHeadingElement>(null)
  const focusReader = useRef(false)
  const focusList = useRef(false)
  const listReturn = useRef<{id:string;y:number}|null>(null)
  const listButtons = useRef(new Map<string,HTMLButtonElement>())
  const types = Array.from(new Map(cards.map(card => [card.kind,cardKindLabel(card.kind)])).entries())
  const needle = query.trim().toLocaleLowerCase()
  const visible = cards.filter(card => (!kind || card.kind === kind) &&
    (filter === "all" || saved.includes(card.id)) &&
    (!needle || [card.title,card.text,card.context ?? "",card.question].some(text => text.toLocaleLowerCase().includes(needle))))
  if (sort === "importance") visible.sort((a,b) => (b.importance ?? 0)-(a.importance ?? 0))

  const selectedCard = cards.find(card => card.id === selected)
  const reviewFeed = (selectedCard && !visible.some(card => card.id === selectedCard.id) ? cards : visible)
    .filter(card => card.question.trim())
  const card = review
    ? reviewFeed.find(item => item.id === selected) ?? reviewFeed[0]
    : selectedCard ?? (cards.length === 1 ? cards[0] : undefined)
  const status = card ? (reviews?.[card.id] ?? localReviews[card.id]) : undefined
  const refs = card ? cardEvidence(card) : []
  const frameRef = card ? cardFrameEvidence(card) : undefined
  const {root} = useVideo()
  const frame = card && frameRef ? `${root}/videos/${video.id}/cards/${encodeURIComponent(card.id)}/frame` : ""
  const exportUrl = modal?.kind === "export" ? modal.url : undefined
  const reviewIndex = card ? reviewFeed.findIndex(item => item.id === card.id) : -1
  const readerFeed = card && visible.some(item => item.id === card.id) ? visible : cards
  const cardIndex = card ? readerFeed.findIndex(item => item.id === card.id) : -1
  const savedCount = cards.filter(item => saved.includes(item.id)).length

  useEffect(() => {
    if (focusReader.current && cardHeading.current) {
      focusReader.current = false
      cardHeading.current.focus({preventScroll:true})
      const top = cardHeading.current.getBoundingClientRect().top
      if (top < 0 || top > window.innerHeight-50) cardHeading.current.scrollIntoView({block:"start"})
    }
    if (focusList.current && listHeading.current) {
      focusList.current = false
      const previous = listReturn.current
      const row = previous && listButtons.current.get(previous.id)
      if (row) {
        row.focus({preventScroll:true})
        window.scrollTo(window.scrollX,previous.y)
      } else {
        listHeading.current.focus({preventScroll:true})
        if (listHeading.current.getBoundingClientRect().top < 0) listHeading.current.scrollIntoView({block:"start"})
      }
    }
  }, [card?.id, review])

  useEffect(() => {
    if (revealed) answerHeading.current?.focus({preventScroll:true})
  }, [revealed])

  useEffect(() => () => {if (exportUrl) URL.revokeObjectURL(exportUrl)}, [exportUrl])

  function select(id:string) {
    focusReader.current = true
    setSelected(id)
    setRevealed(false)
    setError("")
  }

  function returnToList() {
    focusList.current = cards.length > 1
    focusReader.current = cards.length === 1
    setSelected("")
    setReview(false)
    setRevealed(false)
    setError("")
  }

  function startReview() {
    const next = card?.question.trim() ? card : reviewFeed[0]
    if (!next) return
    select(next.id)
    setReview(true)
  }

  function exitReview() {
    focusReader.current = true
    setReview(false)
    setRevealed(false)
    setError("")
  }

  async function save(cardId:string) {
    setSaving(cardId)
    setError("")
    try {
      await onSave(cardId,!saved.includes(cardId))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法更新收藏，请重试。")
    } finally {setSaving(null)}
  }

  async function rate(cardId:string, value:ReviewStatus) {
    setMarking(true)
    setError("")
    try {
      await onReview?.(cardId,value)
      setLocalReviews(previous => ({...previous,[cardId]:value}))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "无法保存掌握程度，请重试。")
    } finally {setMarking(false)}
  }

  async function exportCard(format:Format) {
    if (!card) return
    setBusy(format)
    setError("")
    const source = {title:video.title,line:video.attribution,link:(ms:number) => archiveLink(video.id,ms)}
    try {
      if (format === "md") {
        downloadFile(new Blob([cardMarkdown(card,source)],{type:"text/markdown;charset=utf-8"}),fileName(card.title)+".md")
        return
      }
      const artwork = await cardArtwork(frame,video.cover)
      if (format === "html") {
        downloadFile(new Blob([cardHtml(card,source,artwork)],{type:"text/html;charset=utf-8"}),fileName(card.title)+".html")
        return
      }
      const blob = await cardPng(card,source,artwork)
      setModal({kind:"export",url:URL.createObjectURL(blob),blob})
    } catch {
      setError("卡片导出失败，请重试。")
    } finally {setBusy(null)}
  }

  function bookmark(item:ReadingCard) {
    const isSaved = saved.includes(item.id)
    return <button className="card-bookmark" aria-label={isSaved ? "取消收藏" : "收藏"}
      title={isSaved ? "取消收藏" : "收藏"} aria-pressed={isSaved} disabled={saving !== null}
      onClick={() => void save(item.id)}>
      <span aria-hidden="true">{isSaved ? "★" : "☆"}</span><span className="card-bookmark-text">{isSaved ? "已收藏" : "收藏"}</span>
    </button>
  }

  return <section className="insight-section visual-cards" aria-label="知识卡片">
    {error && <p className="card-export-error" role="alert">{error}</p>}

    {!card ? <>
      <div className="visual-cards-head">
        <div><h2 ref={listHeading} tabIndex={-1}>知识卡片</h2><p className="card-count">{cards.length} 张</p></div>
        {reviewFeed.length > 0 && <button className="card-subtle card-start-review" onClick={startReview}>开始自测</button>}
      </div>
      {cards.length > 0 && <>
        <div className="card-list-tabs" aria-label="卡片筛选">
          <button className="card-tab" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>全部 <span>{cards.length}</span></button>
          <button className="card-tab" aria-pressed={filter === "saved"} onClick={() => setFilter("saved")}>已收藏 <span>{savedCount}</span></button>
        </div>
        <div className="card-filters">
          <label className="card-search"><span>搜索卡片</span><input aria-label="搜索卡片" type="search" placeholder="搜索卡片" value={query}
            onChange={event => setQuery(event.target.value)}/></label>
          <label><span>知识类型</span><select aria-label="知识类型" value={kind} onChange={event => setKind(event.target.value)}>
            <option value="">全部类型</option>
            {types.map(([value,label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          <label><span>排序</span><select aria-label="卡片排序" value={sort} onChange={event => setSort(event.target.value)}>
            <option value="original">原始顺序</option><option value="importance">按重要性</option>
          </select></label>
        </div>
      </>}
      {visible.length ? <ul className="card-list">
        {visible.map(item => <li className="card-row" key={item.id}>
          <button className="card-row-open" ref={button => {
            if (button) listButtons.current.set(item.id,button)
            else listButtons.current.delete(item.id)
          }} onClick={() => {
            listReturn.current = {id:item.id,y:window.scrollY}
            select(item.id)
          }}>
            <span className="card-type">{cardKindLabel(item.kind)}</span>
            <strong>{item.title}</strong>
            <span className="card-row-takeaway">{item.text}</span>
          </button>
          {bookmark(item)}
        </li>)}
      </ul> : <p className="card-empty" role="status">{query || kind ? "没有符合筛选条件的卡片。" : filter === "saved" ? "还没有收藏的知识卡片。" : "这段视频暂时没有生成知识卡片。"}</p>}
    </> : review ? <>
      <div className="card-reader-toolbar">
        <button className="card-subtle" onClick={exitReview}>‹ 退出自测</button>
        <span className="card-count">{reviewIndex + 1} / {reviewFeed.length}</span>
      </div>
      <article className="card-recall">
        <p className="card-type">主动回忆</p>
        <h2 ref={cardHeading} tabIndex={-1}>{card.question}</h2>
        {!revealed ? <button className="card-primary" onClick={() => setRevealed(true)}>显示答案</button> : <>
          <div className="card-review-answer">
            <h3 ref={answerHeading} tabIndex={-1}>参考答案</h3>
            <p>{card.review_answer?.trim() || card.text}</p>
            <EvidenceEntry refs={refs} seek={seek} onEvidence={onEvidence}/>
          </div>
          <fieldset className="card-ratings">
            <legend>掌握程度</legend>
            {(["learning","uncertain","mastered"] as const).map(value =>
              <button aria-pressed={status === value} disabled={marking} key={value} onClick={() => void rate(card.id,value)}>{reviewLabels[value]}</button>
            )}
          </fieldset>
          <div className="card-review-navigation">
            <button className="card-subtle" onClick={exitReview}>查看这张卡片</button>
            {reviewIndex < reviewFeed.length - 1
              ? <button className="card-primary" disabled={marking} onClick={() => select(reviewFeed[reviewIndex+1].id)}>下一题</button>
              : <button className="card-primary" disabled={marking} onClick={returnToList}>完成自测</button>}
          </div>
        </>}
      </article>
    </> : <>
      <div className="card-reader-toolbar">
        <div className="card-reader-back">
          {cards.length > 1 && <button className="card-subtle" onClick={returnToList}>‹ 知识卡片</button>}
          {readerFeed.length > 1 && <span className="card-count">{cardIndex + 1} / {readerFeed.length}</span>}
        </div>
        <div className="card-reader-commands">
          {bookmark(card)}
          <details className="card-actions-menu" onKeyDown={event => {
            if (event.key === "Escape" && event.currentTarget.open) {
              event.currentTarget.open = false
              event.currentTarget.querySelector("summary")?.focus()
            }
          }}>
            <summary aria-label="卡片操作">更多 <span aria-hidden="true">⌄</span></summary>
            <div className="card-menu-panel">
              {card.question.trim() && <button onClick={event => {event.currentTarget.closest("details")!.open = false;startReview()}}>自测这张卡片</button>}
              {([["png","查看 PNG 长图"],["html","下载 HTML 卡片"],["md","下载 Markdown 卡片"]] as const).map(([format,label]) =>
                <button key={format} disabled={busy !== null} onClick={event => {
                  const menu = event.currentTarget.closest("details")
                  if (menu) {
                    menu.open = false
                    menu.querySelector("summary")?.focus()
                  }
                  void exportCard(format)
                }}>{label}</button>
              )}
            </div>
          </details>
        </div>
      </div>
      {busy && <p role="status" className="card-export-status">正在准备导出…</p>}
      <article className="feature-card">
        <p className="card-type">{cardKindLabel(card.kind)}</p>
        <h2 ref={cardHeading} tabIndex={-1}>{card.title}</h2>
        <p className="feature-answer">{card.text}</p>
        <EvidenceExcerpt refs={card.evidence} onPlay={seek} limit={1}/>
        {(card.context?.trim() || !!card.sections?.length || card.application.trim()) && <details key={card.id} className="card-explanation" open>
          <summary>案例与细节</summary>
          <div className="card-explanation-body">
            {card.context?.trim() && <p>{card.context}</p>}
            {card.sections?.map((part,index) => <section className="feature-part" key={index}>
              <p className="card-type">{sectionLabels[part.kind]}</p>
              <h3>{part.title}</h3>
              <p>{part.text}</p>
              <EvidenceExcerpt refs={part.evidence} onPlay={seek} limit={1}/>
            </section>)}
            {card.application.trim() && <section className="feature-part"><h3>如何应用</h3><p>{card.application}</p></section>}
          </div>
        </details>}
        <div className="card-sources">
          <EvidenceEntry refs={refs} seek={seek} onEvidence={onEvidence}/>
          {(frame || video.cover) && <button className="card-evidence-trigger" onClick={() => setModal({kind:"frame",frame,cover:video.cover,evidence:frameRef})}>
            {frame ? "查看关键画面" : "查看视频封面"} <span aria-hidden="true">↗</span>
          </button>}
        </div>
        <RelatedCards card={card} cards={cards} select={select} openArgument={onOpenArgument} argumentTitles={argumentTitles}/>
        {readerFeed.length > 1 && <nav className="card-next" aria-label="卡片导航">
          {cardIndex > 0 && <button className="card-subtle" onClick={() => select(readerFeed[cardIndex-1].id)}>‹ 上一张</button>}
          {cardIndex < readerFeed.length - 1 && <button className="card-subtle" onClick={() => select(readerFeed[cardIndex+1].id)}>下一张 ›</button>}
        </nav>}
      </article>
    </>}

    {modal?.kind === "frame" && <FrameDialog modal={modal} seek={seek} onClose={() => setModal(null)}/>}
    {modal?.kind === "export" && <CardDialog title="PNG 长图预览" onClose={() => setModal(null)}
      actions={<button className="card-primary" onClick={() => downloadFile(modal.blob,fileName(card?.title ?? "知识卡片")+".png")}>下载 PNG</button>}>
      {/* eslint-disable-next-line @next/next/no-img-element -- Session-protected media and local previews must load directly in the browser. */}
      <img src={modal.url} alt={(card?.title ?? "知识卡片")+" · 知识卡长图"}/>
    </CardDialog>}
  </section>
}

function RelatedCards({card,cards,select,openArgument,argumentTitles}:{
  card:ReadingCard;cards:ReadingCard[];select:(id:string)=>void
  openArgument?:CardProps["onOpenArgument"];argumentTitles?:CardProps["argumentTitles"]
}) {
  const relatedCards = cards.filter(item => item.id !== card.id && card.related_card_ids?.includes(item.id))
  const nodeIds = openArgument ? card.related_node_ids ?? [] : []
  const namedNodes = nodeIds.filter(id => argumentTitles?.[id])
  if (!relatedCards.length && !nodeIds.length) return null
  return <section className="card-related">
    <h3>关联知识</h3>
    <ul>
      {relatedCards.map(item => <li key={item.id}><button onClick={() => select(item.id)}>{item.title} ›</button></li>)}
      {namedNodes.map(id => <li key={id}><button onClick={() => openArgument?.(id)}>{argumentTitles?.[id]} ›</button></li>)}
      {nodeIds.length > 0 && !namedNodes.length &&
        <li><button onClick={() => openArgument?.(nodeIds[0])}>查看关联观点 ›</button></li>}
    </ul>
  </section>
}
