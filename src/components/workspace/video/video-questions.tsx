import { useEffect, useEffectEvent, useRef, useState } from "react"
import type { FormEvent } from "react"
import { useVideo } from "./api"
import { EvidenceExcerpt } from "./evidence-excerpt"
import type { SourceEvidence } from "./knowledge-v2"
import "./video-questions.css"

type Answer = {status:"answered"|"insufficient"; blocks:{text:string; evidence:SourceEvidence[]}[]}
type Turn = {id:string; sequence:number; question:string; status:"pending"|"completed"|"failed"; answer:Answer|null; error:string|null}
type HistoryPage = {turns:Turn[]; before:number|null}
const emptyPage:HistoryPage = {turns:[],before:null}
const noEvidence = "这条视频的逐字稿里找不到足够依据回答这个问题。"
const suggestions = ["视频的核心结论是什么？","讲者用了哪些例子？","有哪些观点值得回看片段？"]

export function VideoQuestions({videoId, available, hasTranscript, onEvidence, onPlay}:{
  videoId:string; available:boolean; hasTranscript:boolean
  onEvidence:(refs:SourceEvidence[])=>void; onPlay:(ms:number)=>void
}) {
  const {request} = useVideo()
  const path = `/videos/${videoId}/questions`
  const [page,setPage] = useState<HistoryPage|null>(null)
  const [outgoing,setOutgoing] = useState<Turn|null>(null)
  const [loading,setLoading] = useState(true)
  const [loadingEarlier,setLoadingEarlier] = useState(false)
  const [clearing,setClearing] = useState(false)
  const [historyError,setHistoryError] = useState("")
  const [draft,setDraft] = useState("")
  const input = useRef<HTMLTextAreaElement>(null)
  const tail = useRef<HTMLDivElement>(null)
  const confirm = useRef<HTMLDialogElement>(null)
  const scrollToLatest = useRef(false)
  const sending = useRef(false)
  const turns = outgoing ? [
    ...(page?.turns ?? []).filter(turn => turn.id !== outgoing.id),outgoing,
  ].sort((left,right) => left.sequence-right.sequence) : page?.turns ?? []
  const remotePending = !!page?.turns.some(turn => turn.status === "pending")
  const pending = remotePending || outgoing?.status === "pending"
  const ready = available && hasTranscript && !!page && !clearing

  const initialLoad = useEffectEvent(loadLatest)
  useEffect(() => {
    const controller = new AbortController()
    void initialLoad(controller.signal)
    return () => controller.abort()
  },[path])

  useEffect(() => {
    if (!remotePending || outgoing?.status === "pending") return
    const controller = new AbortController()
    let timer:number
    async function refresh() {
      try {
        const latest = await request<HistoryPage>(path,{signal:controller.signal})
        if (!controller.signal.aborted) {
          scrollToLatest.current = !latest.turns.some(turn => turn.status === "pending")
          setPage(latest)
        }
      } catch {
        // A dropped poll leaves the visible history intact.
      }
      if (!controller.signal.aborted) timer = window.setTimeout(refresh,2500)
    }
    timer = window.setTimeout(refresh,2500)
    return () => {controller.abort();window.clearTimeout(timer)}
  },[path,remotePending,outgoing?.status,request])

  useEffect(() => {
    if (!scrollToLatest.current) return
    scrollToLatest.current = false
    tail.current?.scrollIntoView({block:"nearest"})
  },[page,outgoing])

  async function loadLatest(signal?:AbortSignal) {
    setLoading(true)
    setHistoryError("")
    try {
      const loaded = await request<HistoryPage>(path,{signal})
      if (!signal?.aborted) {
        scrollToLatest.current = loaded.turns.length > 3 || loaded.turns.some(turn => turn.status === "pending")
        setPage(loaded)
      }
    } catch {
      if (!signal?.aborted) setHistoryError("对话历史暂时加载失败。")
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }

  async function loadEarlier() {
    if (page?.before == null) return
    setLoadingEarlier(true)
    setHistoryError("")
    try {
      const earlier = await request<HistoryPage>(`${path}?before=${page.before}`)
      setPage(current => current?.before === page.before ?
        {turns:[...earlier.turns,...current.turns],before:earlier.before} : current)
    } catch {
      setHistoryError("较早的对话暂时加载失败。")
    } finally {
      setLoadingEarlier(false)
    }
  }

  async function ask(question:string, retry?:Turn) {
    if (!ready || pending || sending.current || !question.trim()) return
    sending.current = true
    const id = retry?.id ?? crypto.randomUUID()
    const attempt:Turn = {id,sequence:retry?.sequence ?? Number.MAX_SAFE_INTEGER,
      question,status:"pending",answer:null,error:null}
    scrollToLatest.current = true
    setOutgoing(attempt)
    try {
      const result = await request<{turn:Turn}>(path,{
        method:"POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({question,request_id:id}),
      })
      scrollToLatest.current = true
      setPage(current => ({turns:[...(current?.turns ?? []).filter(turn => turn.id !== id),result.turn]
        .sort((left,right) => left.sequence-right.sequence),before:current?.before ?? null}))
      setOutgoing(null)
    } catch (error) {
      const latest = await request<HistoryPage>(path).catch(() => null)
      if (latest) setPage(latest)
      const saved = latest?.turns.some(turn => turn.id === id)
      setOutgoing(saved ? null : {...attempt,status:"failed",
        error:error instanceof Error ? error.message : "问答暂时失败，请重试。"})
    } finally {
      sending.current = false
    }
  }

  async function clear() {
    if (clearing || pending) return
    setClearing(true)
    setHistoryError("")
    confirm.current?.close()
    try {
      await request(path,{method:"DELETE"})
      setPage(emptyPage)
      setOutgoing(null)
      setDraft("")
    } catch {
      setHistoryError("对话暂时无法清空，请重试。")
    } finally {
      setClearing(false)
    }
  }

  function send(event:FormEvent) {
    event.preventDefault()
    if (!ready || pending || loading || !draft.trim()) return
    void ask(draft.trim())
    setDraft("")
    input.current?.focus({preventScroll:true})
  }

  return <section className="video-questions" aria-labelledby="video-questions-title">
    <header className="video-questions-header">
      <div><h2 id="video-questions-title">关于这条视频提问</h2>
        <p>从逐字稿找答案，查看依据或回看对应片段。</p>
      </div>
      {turns.length > 0 && !pending && <button type="button" disabled={clearing} aria-haspopup="dialog"
        onClick={() => confirm.current?.showModal()}>
        清空对话
      </button>}
    </header>
    {loading && <p className="reader-empty" role="status">正在加载对话历史…</p>}
    {historyError && <div className="video-question-error"><p role="alert">{historyError}</p>
      {!page && <button type="button" onClick={() => void loadLatest()}>重新载入</button>}
    </div>}
    {!loading && (!available || !hasTranscript) && <p className="reader-empty" role="status">
      {hasTranscript ? "线上问答暂不可用。" : "逐字稿生成后就可以提问。"}
    </p>}
    {ready && turns.length === 0 && <div className="video-question-suggestions" aria-label="常用问题">
      {suggestions.map(text => <button type="button" key={text}
        onClick={() => {setDraft(text);input.current?.focus()}}>{text}<span aria-hidden="true"> ↗</span></button>)}
    </div>}
    {page?.before != null && <button type="button" className="video-question-earlier"
      disabled={loadingEarlier || !!pending || clearing} onClick={() => void loadEarlier()}>
      {loadingEarlier ? "正在加载…" : "加载更早的对话"}
    </button>}
    {turns.length > 0 && <div className="video-question-thread" role="log" aria-label="视频对话">
      {turns.map(turn => <article key={turn.id} className="video-question-turn">
        <p className="video-question-prompt" dir="auto">{turn.question}</p>
        {turn.status === "pending" && <p className="video-question-wait" role="status">正在查找片段并组织回答…</p>}
        {turn.status === "failed" && <div className="video-question-error">
          <p role="alert">{turn.error ?? "问答暂时失败，请重试。"}</p>
          {ready && <button type="button" disabled={!!pending} onClick={() => void ask(turn.question,turn)}>重试</button>}
        </div>}
        {turn.answer?.status === "insufficient" ? <p>{noEvidence}</p> :
          turn.answer?.blocks.map((block,blockIndex) => <div className="video-question-block" key={blockIndex}>
            <p dir="auto">{block.text}</p>
            <EvidenceExcerpt refs={block.evidence} onPlay={onPlay}/>
            <div className="video-question-sources">
              <button type="button" onClick={() => onEvidence(block.evidence)}>原文依据 · {block.evidence.length} 段</button>
            </div>
          </div>)}
      </article>)}
    </div>}
    {ready && <form className="video-question-form" onSubmit={send}>
      <label htmlFor="video-question-input">你的问题</label>
      <textarea id="video-question-input" ref={input} rows={2} maxLength={800} value={draft}
        placeholder={turns.length ? "继续追问…" : "输入关于这个视频的问题…"}
        onChange={event => setDraft(event.target.value)} onKeyDown={event => {
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }
        }}/>
      <div className="video-question-submit"><button type="submit" disabled={!draft.trim() || !!pending}>
        {pending ? "回答中…" : "发送问题"}
      </button></div>
    </form>}
    <dialog className="video-question-confirm reader-source-dialog" ref={confirm} aria-labelledby="video-question-clear-title">
      <div className="reader-source-body">
        <h2 id="video-question-clear-title">清空这条视频的对话？</h2>
        <p>这条视频的问答历史会从服务器删除，无法恢复。</p>
        <div className="video-question-confirm-actions">
          <button type="button" autoFocus onClick={() => confirm.current?.close()}>取消</button>
          <button type="button" onClick={() => void clear()}>确认清空</button>
        </div>
      </div>
    </dialog>
    <div ref={tail}/>
  </section>
}
