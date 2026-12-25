import "./theme.css"
import { useEffect, useEffectEvent, useRef, useState } from "react"
import type { Workspace } from "../api"
import { dashboardLink } from "../navigation"
import { ImportFile } from "./files"
import type { FormEvent } from "react"
import { CriticalAnalysis, time } from "./insights"
import type { Insights, Note } from "./insights"
import { GraphWorkspace } from "./graph-workspace"
import type { GraphData } from "./graph-workspace"
import { MindMap } from "./mind-map"
import type { ChapterMap } from "./mind-map"
import { ArgumentOutline } from "./argument-outline"
import { EvidenceDrawer } from "./evidence-drawer"
import { EvidenceTranscript } from "./evidence-excerpt"
import { ArchiveAssets } from "./archive-assets"
import type { AssetManifest } from "./archive-assets"
import { CopyTranscript, KnowledgeSummary, ReaderActions, ReaderTitle, ReadingNavigation, readingSections, sections, VideoSource } from "./video-reading"
import { commentPreference, NoteOptions, sharePlatforms } from "./note-options"
import { audioFile, commentBadge, noteLabel, NoteReader, type NoteFields } from "./note-reader"
import { VideoQuestions } from "./video-questions"
import type { Section } from "./video-reading"
import { readingCards, sourceRefs } from "./knowledge-v2"
import type { KnowledgeDocument, KnowledgeScope, ReviewStatus, SourceEvidence } from "./knowledge-v2"
import { KnowledgeCards } from "./knowledge-cards"
import { VideoWorkspace, useVideo } from "./api"
import { Icon } from "./ui"
import { jobProgress, jobStates, platformName, TaskCenter } from "./tasks"
import type { Job, TaskGroup } from "./tasks"
import "./style.css"

type Video = NoteFields & {id:string; title:string; platform:string; duration_seconds:number; canonical_url?:string; share_url?:string; author?:{name?:string}; collected_at:string; favorite?:boolean}
type Usage = {workspace: string; library: {items: number; duration_seconds: number}; daily: {used: number; limit: number | null; reset_at: number}; queue: {used: number; limit: number | null}; max_upload_bytes: number}
type Segment = {segment_id:string; text:string; start_ms:number; end_ms:number; speaker?:string|null}
type Chapter = {title:string; summary:string; start_ms:number}
type Knowledge = {summary:Record<string,string>; cards:Note[]; claims:Note[]; chapters:Chapter[]; corrected:Segment[]; quality:{evidence_integrity:{valid_references:number; discarded_references:number}}}
type Detail = {metadata:Video; manifest:AssetManifest; transcript:null|{segments:Segment[]; language?:string}; knowledge:Knowledge|null; insights:Insights|null; saved_cards:string[]; can_build_insights:boolean; can_regenerate_knowledge?:boolean;
  knowledge_document?:KnowledgeDocument|null; knowledge_revision?:string|null; chapter_map?:ChapterMap|null; card_reviews?:Record<string,ReviewStatus>;
  can_ask_questions?:boolean;
  job:(Pick<Job,"id"|"status"|"stage"|"error"> & {knowledge_scope?:KnowledgeScope})|null}
type Hit = {video_id:string; title:string; kind:string; start_ms:number|null; text:string}
const labels: Record<string,string> = {title:"标题与正文",comment:"公开评论",transcript:"逐字稿",article:"整理文稿",claims:"观点",cards:"知识卡片",summary:"分析与摘要",analysis:"AI 分析",concepts:"图谱概念"}
function playable(d:Detail) {
  return !!(d.manifest.assets["original.mp4"] || audioFile(d.metadata,d.manifest))
}

function mediaLabel(v:Video) {
  if (v.note_type === "image" || v.note_type === "text" || (v.note_type && !v.duration_seconds)) return noteLabel(v)
  return (v.note_type === "audio" ? "音频 · " : "") + time(v.duration_seconds)
}
const navigation = [
  ["home","采集","collect"], ["library","视频库","library"], ["graph","图谱","graph"], ["jobs","任务","tasks"],
] as const
const active = (j:Job) => ["queued","running"].includes(j.status)
export default function VideoLibrary({workspace,assetId}:{workspace:Workspace;assetId:string|null}) {
  return <VideoWorkspace.Provider value={workspace}>
    <div className="ops-video" data-role={workspace.role}>
      <Library assetId={assetId} />
    </div>
  </VideoWorkspace.Provider>
}

function Library({assetId}:{assetId:string|null}) {
  const {workspace,root,request,writable} = useVideo()
  const base = (id:string) => root + "/videos/" + id
  const fileUrl = (id:string, file:string) => base(id) + "/artifacts/" + file
  function route(params = new URLSearchParams()) {
    const target = dashboardLink({workspace:workspace.id,view:"video"})
    history.replaceState(null,"",target + (params.size ? "&" + params.toString() : ""))
  }
  const [jobs, setJobs] = useState<Job[]>([])
  const [videos, setVideos] = useState<Video[]>([])
  const [detail, setDetail] = useState<Detail | null>(null)
  const [view, changeView] = useState(() => {
    const initial = new URLSearchParams(location.search).get("library")
    return initial === "jobs" || initial === "library" ? initial : writable ? "home" : "library"
  })
  function setView(next:string) {
    if (next !== "detail" && next !== "graph") route(new URLSearchParams({library:next}))
    changeView(next)
  }
  const [section, setSection] = useState<Section>("摘要")
  const [graph,setGraph] = useState<GraphData|null>(null)
  const [graphScope,setGraphScope] = useState<string>()
  const [building,setBuilding] = useState(false)
  const [mobile,setMobile] = useState(() => window.matchMedia("(max-width: 800px)").matches)
  const [videoOpen,setVideoOpen] = useState(false)
  const [mediaError,setMediaError] = useState(false)
  const [readerSearch,setReaderSearch] = useState(false)
  const [evidenceOpen,setEvidenceOpen] = useState<SourceEvidence[]>([])
  const [targetId,setTargetId] = useState<string>()
  const [share, setShare] = useState("")
  const [query, setQuery] = useState("")
  const [transcriptQuery, setTranscriptQuery] = useState("")
  const [searched, setSearched] = useState("")
  const [hits, setHits] = useState<Hit[]>([])
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [favorites, setFavorites] = useState(false)
  const [grid, setGrid] = useState(false)
  const [loading, setLoading] = useState(true)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [jobFilter, setJobFilter] = useState<TaskGroup>("all")
  const shareField = useRef<HTMLTextAreaElement>(null)
  const searchField = useRef<HTMLInputElement>(null)
  const player = useRef<HTMLMediaElement|null>(null)
  const pendingSeek = useRef<{ms:number;play:boolean}|null>(null)
  const mobilePlayer = useRef<HTMLDialogElement>(null)
  const watchButton = useRef<HTMLButtonElement>(null)
  const libraryScroll = useRef(0)
  const loaded = useRef(false)


  async function load() {
    const [newJobs, newVideos, currentUsage] = await Promise.all([
      request<Job[]>("/jobs"),
      request<Video[]>("/videos"),
      request<Usage>("/workspace/usage").catch(() => null),
    ])
    setJobs(newJobs)
    setVideos(newVideos)
    setUsage(currentUsage)
    const shown = detail
    const id = shown?.metadata.id
    const job = newJobs.filter(candidate => candidate.video_id === id).sort((a,b) => b.updated-a.updated)[0]
    if (id && job && (shown.job?.id !== job.id || shown.job.status !== job.status || shown.job.stage !== job.stage
        || shown.job.error !== job.error)) {
      const updated = await request<Detail>("/videos/" + id)
      setDetail(previous => previous?.metadata.id === id ? updated : previous)
    }
  }

  const reload = useEffectEvent(load)
  const openInitialVideo = useEffectEvent(openVideo)
  const openInitialGraph = useEffectEvent(openGraph)
  useEffect(() => {
    let mounted = true
    const refresh = () => { reload().then(() => { if (mounted) {setLoading(false); loaded.current = true} })
      .catch((e:Error) => {if (mounted && !loaded.current) {setLoading(false); setError(e.message)}}) }
    const timer = window.setInterval(refresh, 3200)
    refresh()
    const params = new URLSearchParams(location.search)
    const videoId = params.get("video")
    const tab = sections.find(name => name === params.get("tab"))
    const at = params.get("at")
    const target = params.get("card") ?? params.get("node") ?? params.get("segment")
    if (videoId && /^[a-f0-9]{64}$/.test(videoId)) void openInitialVideo(videoId,at && /^\d{1,9}$/.test(at) ? Number(at) : null,tab,target ?? undefined)
    if (params.get("library")==="graph") {
      const source = params.get("source") ?? ""
      void openInitialGraph(/^[a-f0-9]{64}$/.test(source) ? source : undefined)
    }
    return () => { mounted = false; window.clearInterval(timer) }
  }, [])

  useEffect(() => {
    const width = window.matchMedia("(max-width: 800px)")
    const change = () => setMobile(width.matches)
    width.addEventListener("change",change)
    return () => width.removeEventListener("change",change)
  },[])

  useEffect(() => {
    if (videoOpen && mobile && mobilePlayer.current && !mobilePlayer.current.open) mobilePlayer.current.showModal()
  },[videoOpen,mobile,view,detail?.metadata.id])

  useEffect(() => {
    if (section !== "逐字稿" || !targetId) return
    const target = document.getElementById("source-" + targetId)
    target?.scrollIntoView({block:"center"})
    target?.focus({preventScroll:true})
  },[section,targetId,detail?.metadata.id])

  function readerUrl(id:string,name:Section,target?:string,start?:number|null) {
    const params = new URLSearchParams({video:id,tab:name})
    if (target) params.set(name==="知识卡片" ? "card" : name==="观点树" ? "node" : "segment", target)
    if (start !== null && start !== undefined) params.set("at",String(start))
    route(params)
  }

  function selectSection(name:Section,target?:string) {
    setTargetId(target)
    setSection(name)
    if (detail) readerUrl(detail.metadata.id,name,target)
    if (target && name !== "逐字稿") requestAnimationFrame(() => {
      document.getElementById("reader-navigation")?.scrollIntoView({block:"start"})
    })
  }

  async function openVideo(id:string, start:number|null = null, tab?:Section,target?:string) {
    try {
      if (view === "library") libraryScroll.current = window.scrollY
      setError("");setTranscriptQuery("");setSeconds(0);setMediaError(false)
      setEvidenceOpen([])
      setReaderSearch(false)
      const loaded = await request<Detail>("/videos/" + id)
      const available = readingSections(loaded.metadata)
      const preferred = tab ?? (start === null ? available[0] : "逐字稿")
      const name = available.includes(preferred) ? preferred : available[0]
      const showPlayer = start !== null && playable(loaded)
      const segment = start !== null && !showPlayer ? cueAt(loaded,start)?.segment_id : target
      setSection(name);setTargetId(segment);setVideoOpen(showPlayer)
      pendingSeek.current = showPlayer ? {ms:start,play:false} : null
      setDetail(loaded);setView("detail")
      readerUrl(id,name,segment,showPlayer ? start : null)
      window.scrollTo(0,0)
      if (name === "笔记" && target === "comments") requestAnimationFrame(() => document.getElementById("note-comments")?.scrollIntoView())
    } catch (e) {setError((e as Error).message)}
  }

  function backToLibrary() {
    closeVideo()
    setView("library")
    requestAnimationFrame(() => window.scrollTo(0,libraryScroll.current))
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(""); setBusy(true)
    try {
      const body = {source:share,include_comments:commentPreference(event.currentTarget)}
      await request<Job>("/ingestions",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
      setShare(""); setJobFilter("all"); await load(); setView("jobs")
    } catch (e) {setError((e as Error).message)} finally {setBusy(false)}
  }

  async function pasteShare() {
    try {
      const clipboard = await navigator.clipboard.readText()
      if (!clipboard.trim()) {
        setError(`剪贴板没有文字，先复制${sharePlatforms} 分享内容。`)
        return
      }
      setShare(clipboard.slice(0, 8192))
      setError("")
    } catch {
      setError("浏览器没有授予剪贴板权限，请在输入框中手动粘贴。")
    } finally {
      shareField.current?.focus()
    }
  }

  async function upload(file:File) {
    if (usage && file.size > usage.max_upload_bytes) {
      setError("文件超过 " + Math.floor(usage.max_upload_bytes / 1024 ** 2) + " MB 上传上限。")
      return false
    }
    setError(""); setBusy(true)
    const body = new FormData()
    body.append("file",file)
    try {
      await request<Job>("/imports",{method:"POST",body}); setJobFilter("all"); await load(); setView("jobs")
      return true
    } catch (e) {setError((e as Error).message);return false} finally {setBusy(false)}
  }

  async function search(event:FormEvent) {
    event.preventDefault()
    if (!query.trim()) return
    try { setError(""); setHits(await request<Hit[]>("/search?q=" + encodeURIComponent(query))); setSearched(query); setView("search") }
    catch (e) {setError((e as Error).message)}
  }

  async function control(job:Job, action:string) {
    try { setError(""); await request("/jobs/" + job.id + "/" + action,{method:"POST"}); await load() }
    catch (e) {setError((e as Error).message)}
  }

  async function favorite(id:string) {
    try { await request("/videos/" + id + "/favorite",{method:"POST"}); await load() }
    catch (e) {setError((e as Error).message)}
  }

  function seek(ms:number,play=true) {
    if (!Number.isFinite(ms) || ms < 0) return
    const video = player.current
    if (!video || video.readyState === 0) {
      pendingSeek.current = {ms,play}
      return
    }
    pendingSeek.current = null
    const at = Math.min(ms/1000,Number.isFinite(video.duration) ? video.duration : ms/1000)
    video.currentTime = at
    setSeconds(at)
    if (play) void video.play().catch(() => {})
  }

  const library = videos.filter(v => !favorites || v.favorite)
  const duration = videos.reduce((n,v) => n + v.duration_seconds,0)
  const current = jobs.filter(active)
  const daily = usage?.daily
  const queue = usage?.queue
  const dailyFull = daily?.limit != null && daily.used >= daily.limit
  const queueFull = queue?.limit != null && queue.used >= queue.limit

  function jobRows(rows:Job[]) {
    return rows.length ? <div className="jobs">{rows.map(j => <article className="job" key={j.id}>
      <span className={"job-state state-" + j.status}>{jobStates[j.status] ?? j.status}</span>
      <div className="job-main"><strong>{j.title || j.input}</strong>
        <p>{[jobProgress(j),new Date(j.updated*1000).toLocaleString("zh-CN")].filter(Boolean).join(" · ")}</p>
        {j.error && <p className="job-error">{j.error}</p>}
      </div>
      <div className="actions">
        {j.video_id && <button onClick={() => openVideo(j.video_id!)}>查看档案</button>}
        {active(j) && !j.control && <><button onClick={() => control(j,"pause")}>暂停</button><button onClick={() => control(j,"cancel")}>取消</button></>}
        {j.status === "paused" && <button onClick={() => control(j,"resume")}>恢复</button>}
        {["failed","partially_completed"].includes(j.status) && <button onClick={() => control(j,"retry")}>重试</button>}
        {["DOWNLOAD_NOT_ALLOWED","PUBLIC_PLAYBACK_UNAVAILABLE"].includes(j.error_code ?? "") && <button onClick={() => setView("home")}>导入本地文件</button>}
      </div>
    </article>)}</div> : <div className="empty">{loading ? "正在加载…" : "暂无任务"}</div>
  }

  function videoRows(rows:Video[]) {
    if (!rows.length) return <div className="empty video-empty" role="status">
      <Icon name={favorites ? "star" : "video"} size={30}/>
      {loading ? "正在加载…" : favorites ? "暂无收藏" : "采集的视频和笔记会出现在这里"}
    </div>
    return <div className={view === "home" ? "video-grid recent" : grid ? "video-grid" : "video-list"}>
      {rows.map(v => <article className="video-row" key={v.id}>
        <button className="video-open" onClick={() => openVideo(v.id)}>
          <span className="cover">
            <Icon name={v.note_type === "image" ? "grid" : v.note_type === "text" ? "list" : v.note_type === "audio" ? "audio" : "video"} size={28}/>
            {(!v.note_type || v.note_type === "video" || !!v.xhs_assets?.images.length) &&
              // eslint-disable-next-line @next/next/no-img-element -- Session-protected workspace previews load directly in the browser.
              <img alt="" loading="lazy" src={fileUrl(v.id,"cover.jpg")} onError={e => {e.currentTarget.hidden = true}}/>}
            {v.note_type && v.comments && <span className="note-comment-badge">{commentBadge(v.comments)}</span>}
            <span>{mediaLabel(v)}</span>
          </span>
          <span className="video-text">
            <strong title={v.title}>{v.title}</strong>
            <small><span>{platformName(v.platform)}{v.author?.name && " · " + v.author.name}</span>
              <time dateTime={v.collected_at}>{new Date(v.collected_at).toLocaleDateString("zh-CN")}</time>
            </small>
          </span>
        </button>
        <button disabled={!writable} className="favorite" aria-pressed={v.favorite ?? false} onClick={() => favorite(v.id)}
          aria-label={v.favorite ? "取消收藏" : "收藏"}><Icon name="star" size={19}/></button>
      </article>)}
    </div>
  }

  async function openGraph(videoId?:string) {
    setError("");setGraph(null);setGraphScope(videoId);setView("graph")
    route(new URLSearchParams({library:"graph",...(videoId ? {source:videoId} : {})}))
    window.scrollTo(0,0)
    try {await loadGraph(videoId)}
    catch (e) {setError((e as Error).message);setGraph({nodes:[],links:[]})}
  }

  async function loadGraph(videoId?:string) {
    setGraph(await request<GraphData>("/graph" + (videoId ? "?video_id=" + videoId : "")))
  }

  async function buildKnowledge(id:string,scope:KnowledgeScope) {
    setBuilding(true);setError("")
    try {
      const job = await request<Job>("/videos/" + id + "/knowledge/regenerate", {
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope}),
      })
      setDetail(previous => previous?.metadata.id === id ? {...previous,job} : previous)
      await load()
    } catch (e) {setError((e as Error).message)} finally {setBuilding(false)}
  }

  async function saveCard(videoId:string,cardId:string,saved:boolean) {
    const result = await request<{saved_cards:string[]}>("/videos/" + videoId + "/cards/" + cardId,
      {method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({saved})})
    setDetail(previous => previous?.metadata.id === videoId ? {...previous,saved_cards:result.saved_cards} : previous)
  }

  async function reviewCard(videoId:string,cardId:string,status:ReviewStatus) {
    const result = await request<{card_reviews:Record<string,ReviewStatus>}>("/videos/" + videoId + "/cards/" + cardId + "/review",
      {method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({status})})
    setDetail(previous => previous?.metadata.id === videoId ? {...previous,card_reviews:result.card_reviews} : previous)
  }

  function seekEvidence(ms:number) {
    setEvidenceOpen([])
    if (detail && !playable(detail)) {
      setSeconds(ms/1000);setTranscriptQuery("")
      selectSection("逐字稿",cueAt(detail,ms)?.segment_id)
      return
    }
    setVideoOpen(true)
    setMediaError(false)
    seek(ms)
  }

  function closeVideo(restoreFocus=false) {
    player.current?.pause()
    pendingSeek.current = null
    setVideoOpen(false)
    if (restoreFocus) watchButton.current?.focus({preventScroll:true})
  }

  function resumeSeek() {
    const pending = pendingSeek.current
    if (pending) seek(pending.ms,pending.play)
  }

  function detailView(d:Detail) {
    const v = d.metadata, k = d.knowledge, insights = d.insights, doc = d.knowledge_document
    const headline = section === "笔记" ? v.title : doc?.title || insights?.thesis?.title || v.title
    const selected = (d.transcript?.segments ?? []).filter(row => !transcriptQuery ||
      row.text.toLocaleLowerCase().includes(transcriptQuery.toLocaleLowerCase()))
    const running = d.job?.status === "queued" || d.job?.status === "running"
    const hasJobError = ["partially_completed","failed"].includes(d.job?.status ?? "") && !!d.job?.error
    const cards = doc ? readingCards(doc) : insights?.cards ?? []
    const cardTitles = Object.fromEntries(cards.map(card => [card.id,card.title]))
    const argumentTitles = Object.fromEntries((doc?.argument.nodes ?? []).map(node => [node.id,node.title]))
    const showCard = (id:string) => selectSection("知识卡片",id)
    const showNode = (id:string) => selectSection("观点树",id)
    const attribution = [platformName(v.platform),v.author?.name,mediaLabel(v)].filter(Boolean).join(" · ")
    const sourcePlatform = v.platform === "local" ? "本地导入" : platformName(v.platform)
    const source = v.share_url || v.canonical_url
    const canPlay = playable(d)
    const audio = audioFile(v,d.manifest)
    const playerLabel = audio ? "音频" : "原视频"
    const showSources = (refs:SourceEvidence[]) => setEvidenceOpen(refs)
    const mediaContent = <div className="media-panel">
      {audio ? <audio key={v.id} ref={node => {player.current = node}} controls preload="metadata"
        src={fileUrl(v.id,audio)} aria-label="笔记音频" onError={() => setMediaError(true)}
        onTimeUpdate={event => setSeconds(event.currentTarget.currentTime)} onLoadedMetadata={resumeSeek}/>
        : <video key={v.id} data-id={v.id} ref={node => {player.current = node}} controls playsInline preload="metadata"
        poster={d.manifest.assets["cover.jpg"] ? fileUrl(v.id,"cover.jpg") : undefined} src={base(v.id) + "/media"}
        onError={() => setMediaError(true)}
        onTimeUpdate={event => setSeconds(event.currentTarget.currentTime)}
        onLoadedMetadata={resumeSeek}>
        {d.transcript && <track kind="subtitles" src={fileUrl(v.id,"subtitles.vtt")} label="逐字稿" srcLang={d.transcript.language || "zh"}/>}
      </video>}
      {mediaError && <div className="reader-media-error" role="alert">{playerLabel}暂时无法播放。 <button onClick={() => {
        setMediaError(false);player.current?.load()
      }}>重试</button></div>}
      <div className="actions media-actions">
        <label>倍速 <select aria-label="播放速度" defaultValue="1" onChange={event => {if(player.current) player.current.playbackRate = Number(event.target.value)}}>
          {["0.75","1","1.25","1.5","2"].map(value => <option key={value} value={value}>{value}×</option>)}
        </select></label>
        {(v.share_url || v.canonical_url) && <a href={v.share_url || v.canonical_url} target="_blank" rel="noreferrer">原始链接 ↗</a>}
        <a href={fileUrl(v.id,audio ?? "original.mp4") + "?download=true"}>下载 {audio ? "音频" : "MP4"} ↓</a>
      </div>
    </div>
    return <EvidenceTranscript segments={d.transcript?.segments} duration={v.duration_seconds} canPlay={canPlay}><div className="archive article-reader">
      <header className="detail-title reader-detail-title">
        <button className="back with-icon" onClick={backToLibrary}><Icon name="back" size={16}/>视频知识库</button>
        <div className="reader-heading">
          <ReaderTitle title={headline}/>
          <div className="reader-heading-meta">
            <VideoSource platform={sourcePlatform} author={v.author?.name} duration={mediaLabel(v) ?? ""}
              title={v.title} url={source}/>
            <div className="reader-heading-actions">
              {canPlay ? <button ref={watchButton} className="reader-watch" aria-expanded={videoOpen}
                onClick={() => {
                  if (videoOpen) closeVideo()
                  else {setMediaError(false);setVideoOpen(true)}
                }}>{audio ? (videoOpen ? "隐藏音频" : "▶ 听音频") : (videoOpen ? "隐藏原片" : "▶ 看原片")}</button> : source ?
                <a className="reader-watch" href={source} target="_blank" rel="noreferrer">打开原始链接 ↗</a> :
                d.manifest.missing["original.mp4"]==="USER_REMOVED" && <span className="muted">原片已清理</span>}
              <ReaderActions exportUrl={base(v.id)+"/export"} hasV2={doc?.source==="generated"}
                supported={writable && !!d.can_regenerate_knowledge && !!d.transcript} busy={running || building}
                onAssets={() => selectSection("资产")} onGraph={v.note_type && !d.transcript ? undefined : () => void openGraph(v.id)}
                onGenerate={scope => void buildKnowledge(v.id,scope)} onSearch={mobile ? () => {
                  setReaderSearch(true)
                  requestAnimationFrame(() => {searchField.current?.scrollIntoView({block:"start"});searchField.current?.focus()})
                } : undefined}/>
            </div>
          </div>
        </div>
      </header>
      <div id="reader-navigation"><ReadingNavigation section={section} metadata={v} onSelect={selectSection}/></div>
      <div className="reader-grid">
        <div className="reading">
          {(running || building) && <p className="reader-job-state" role="status">
            {doc ? "正在更新知识内容，可继续阅读当前版本。" : v.note_type ? "正在处理，可以先查看笔记。" : "视频正在处理，可以先查看原片。"}
          </p>}
          {hasJobError && <div className="reader-job-state" role="alert">{d.job?.error}
            {writable && d.can_regenerate_knowledge && d.transcript && <button onClick={() => void buildKnowledge(v.id,d.job?.knowledge_scope ?? "full")}>重试生成</button>}
          </div>}
          {section === "笔记" && <NoteReader key={v.id} id={v.id} note={v} manifest={d.manifest}/>}
          {section === "摘要" && (doc ? <KnowledgeSummary doc={doc} chapterTopics={d.chapter_map?.topics}
            onCard={showCard} onEvidence={showSources} onPlay={seekEvidence}/> :
            <p className="reader-empty">摘要目前不可用。可以查看原片或逐字稿。</p>)}
          {section === "观点树" && (doc ? <ArgumentOutline key={v.id} argument={doc.argument} evidence={doc.evidence}
            initialNodeId={targetId} contextTitle={headline} cardTitles={cardTitles} onOpenCard={showCard}
            onEvidence={showSources} onPlay={seekEvidence}/> :
            <p className="reader-empty">还没有可浏览的观点。</p>)}
          {section === "思维导图" && (insights || d.chapter_map ? <MindMap key={`${v.id}:${d.knowledge_revision ?? "archive"}`} insights={insights}
            chapters={d.chapter_map} id={v.id} title={headline} seek={seekEvidence}
            onRelated={refs => {
              const related = doc?.cards.filter(card => card.evidence_ids.some(id => refs.includes(id))) ?? []
              return related.slice(0,3).map(card => <button key={card.id} onClick={() => showCard(card.id)}>{card.title} →</button>)
            }}/> : <p className="reader-empty">生成深读后可以浏览思维导图。</p>)}
          {section === "知识卡片" && <KnowledgeCards key={v.id + (targetId ?? "")} cards={cards} initialCardId={targetId} saved={d.saved_cards}
            reviews={d.card_reviews} onOpenArgument={showNode} argumentTitles={argumentTitles}
            onReview={(id,status) => reviewCard(v.id,id,status)}
            onSave={(id,saved) => saveCard(v.id,id,saved)} seek={seekEvidence}
            onEvidence={refs => showSources(doc ? sourceRefs(doc,refs.map(ref => ref.segment_id)) :
              refs.map(ref => ({...ref,end_ms:ref.end_ms ?? null})))}
            video={{id:v.id,title:v.title,attribution,
              cover:d.manifest.assets["cover.jpg"] ? fileUrl(v.id,"cover.jpg") : ""}}/>}
          {section === "AI 分析" && (insights ? <CriticalAnalysis analysis={insights.analysis} seek={seekEvidence}/> :
            k ? <div className="summary">{Object.entries({作者论证:"author_arguments",AI推论:"inference",条件与局限:"limitations",待核实问题:"further_questions"}).map(([label,key]) =>
              k.summary[key] && <section key={key}><h3>{label}</h3><p>{k.summary[key]}</p></section>)}</div> :
              <p className="reader-empty">暂时没有可阅读的分析。</p>)}
          {section === "AI 问答" && <VideoQuestions key={v.id} videoId={v.id}
            available={!!d.can_ask_questions} hasTranscript={!!d.transcript?.segments.length}
            onEvidence={showSources} onPlay={seekEvidence}/>}
          {section === "逐字稿" && <div className="transcript">
            <div className="transcript-tools">
              <input aria-label="搜索逐字稿" placeholder="搜索逐字稿" value={transcriptQuery} onChange={event => setTranscriptQuery(event.target.value)}/>
              <CopyTranscript key={v.id} segments={d.transcript?.segments}/>
            </div>
            {selected.map(row => <div key={row.segment_id}>
              <button id={"source-"+row.segment_id}
                className={"quote" + (seconds*1000 >= row.start_ms && seconds*1000 < row.end_ms ? " current" : "") +
                (targetId === row.segment_id ? " transcript-target" : "")}
                onClick={() => seekEvidence(row.start_ms)}><time>{time(row.start_ms/1000)}</time><span>{row.speaker && <b>{row.speaker} · </b>}{row.text}</span></button>
              {targetId === row.segment_id && doc && <div className="reader-inline-actions">
                {doc.cards.filter(card => card.evidence_ids.includes(row.segment_id)).map(card =>
                  <button key={card.id} onClick={() => showCard(card.id)}>{card.title} →</button>)}
                {doc.argument.nodes.filter(node => node.evidence_ids.includes(row.segment_id)).map(node =>
                  <button key={node.id} onClick={() => showNode(node.id)}>{node.title} →</button>)}
              </div>}
            </div>)}
            {selected.length === 0 && <div className="empty">{d.transcript ? "没有匹配片段" : "逐字稿暂不可用"}</div>}
          </div>}
          {section === "文稿" && (k ? <div className="summary"><p className="muted">AI 整理文稿</p>{k.corrected.map(row =>
            <button key={row.segment_id} className="quote" onClick={() => seekEvidence(row.start_ms)}><time>{time(row.start_ms/1000)}</time><span>{row.text}</span></button>)}</div> :
            <p className="reader-empty">文稿暂不可用。</p>)}
          {section === "资产" && <ArchiveAssets key={v.id} id={v.id} manifest={d.manifest} active={running || building} source={source}
            onUpdate={manifest => {if (!manifest.assets["original.mp4"] && (!audio || !manifest.assets[audio])) closeVideo();setDetail(previous => previous?.metadata.id===v.id ? {...previous,manifest} : previous)}}
            onRemove={() => {backToLibrary();setDetail(null);setVideos(previous => previous.filter(item => item.id!==v.id));void load().catch(() => {})}}/>}
        </div>
        {!mobile && videoOpen && <aside className="media-side" aria-label={playerLabel}>
          <div className="reader-dialog-bar"><strong>{playerLabel}</strong>
            <button onClick={() => closeVideo(true)}>关闭播放器</button></div>
          {mediaContent}
        </aside>}
      </div>
      {mobile && videoOpen && <dialog ref={mobilePlayer} className="reader-video-dialog" aria-labelledby="reader-video-label"
        onClose={() => closeVideo()}>
        <div className="reader-dialog-bar"><strong id="reader-video-label">{playerLabel}</strong>
          <button onClick={() => mobilePlayer.current?.close()}>关闭播放器</button></div>
        {mediaContent}
      </dialog>}
      {evidenceOpen.length > 0 && <EvidenceDrawer evidence={evidenceOpen} onClose={() => setEvidenceOpen([])} onSeek={seekEvidence}
        onTranscript={id => {setEvidenceOpen([]);setTranscriptQuery("");selectSection("逐字稿",id)}}
        frameUrl={ref => ref.start_ms === null ? undefined : base(v.id)+"/knowledge/evidence/"+encodeURIComponent(ref.segment_id)+"/frame"}/>}
    </div></EvidenceTranscript>
  }

  return <>
    <a className="skip-link" href="#content">跳到主要内容</a>
    <header className={"site-header" + (view === "detail" ? " reader-top" : "")}>
      <div className="top">
        <nav aria-label="视频知识库">
          {navigation.filter(([id]) => writable || id !== "home").map(([id,label,icon]) => <button key={id} aria-current={view===id ? "page" : undefined}
            onClick={() => {
              if (id === "graph") return void openGraph()
              if (id === "jobs") setJobFilter("all")
              setView(id)
            }}>
            <Icon name={icon}/>{label}
            {id === "jobs" && current.length > 0 && <span className="job-count">{current.length}</span>}
          </button>)}
        </nav>
        <form className={"search"+(readerSearch ? " reader-search-open" : "")} onSubmit={search}>
          <div className="search-field">
            <input ref={searchField} aria-label="搜索视频、笔记和逐字稿" placeholder="搜索视频、笔记和逐字稿" value={query} onChange={e => setQuery(e.target.value)}/>
            <button aria-label="执行搜索" title="搜索"><Icon name="search"/></button>
          </div>
        </form>
      </div>
    </header>
    <div className="video-content" id="content" tabIndex={-1}>
      {error && <div className="alert" role="alert">{error}<button onClick={() => setError("")} aria-label="关闭错误">×</button></div>}
      {view === "home" && <>
        <div className="intake">
          <section className="intake-main" aria-label="提交视频或笔记">
            <h1>采集视频与笔记</h1>
            <p>生成视频逐字稿和摘要，下载小红书图文、视频和音频。</p>
            <form onSubmit={submit}>
              <div className="share-field">
                <Icon name="link" size={20}/>
                <textarea id="share-input" ref={shareField} aria-label={sharePlatforms + " 分享链接"}
                  placeholder={`粘贴${sharePlatforms} 分享内容`} rows={2} value={share}
                  onChange={e => setShare(e.target.value)} maxLength={8192} required/>
                <button type="button" disabled={busy} onClick={pasteShare}><Icon name="paste" size={16}/>粘贴</button>
              </div>
              <NoteOptions source={share} disabled={busy}/>
              <div className="actions intake-actions">
                <button className="primary" disabled={busy || !share.trim()}>{busy ? "正在提交…" : "开始采集"}<Icon name="arrow"/></button>
                <label className="upload"><Icon name="upload"/>导入本地视频<input type="file" aria-label="导入本地视频" disabled={busy}
                  accept="video/mp4,.mp4" onChange={e => {if(e.target.files?.[0]) void upload(e.target.files[0]);e.target.value=""}}/></label>
                {usage && <small className="upload-limit">MP4 · {Math.floor(usage.max_upload_bytes / 1024 ** 2)} MB 以内</small>}
              </div>
            </form>
            <ImportFile assetId={assetId} maxBytes={usage?.max_upload_bytes} onImport={() => {setJobFilter("all");setView("jobs");void load().catch(e => setError(e.message))}}/>
          </section>
          <aside className="workspace-usage" aria-label="工作区用量">
            <h2 className="workspace-name">{workspace.name}</h2>
            <dl>
              <div><dt><Icon name="video"/>已收录档案</dt><dd>{usage?.library?.items ?? videos.length}</dd></div>
              <div><dt><Icon name="clock"/>已收录时长</dt><dd>{time(usage?.library?.duration_seconds ?? duration)}</dd></div>
              <div><dt><Icon name="tasks"/>待处理任务</dt><dd>{queue?.used ?? current.length}{queue?.limit != null ? " / " + queue.limit : ""}</dd></div>
              {daily?.limit != null && <div><dt title="每天 UTC 00:00 重置"><Icon name="collect"/>本周期采集</dt><dd>{daily.used} / {daily.limit}</dd></div>}
            </dl>
            {dailyFull && <p className="usage-notice">额度重置于 {new Date(daily!.reset_at * 1000).toLocaleString("zh-CN", {hour:"2-digit", minute:"2-digit"})}（本地时间）。</p>}
            {queueFull && <p className="usage-notice">队列已满，任务完成后可继续提交。</p>}
          </aside>
        </div>
        {current.length > 0 && <>
          <div className="content-head"><h2>正在处理</h2><button onClick={() => {setJobFilter("active");setView("jobs")}}>任务中心<Icon name="arrow" size={16}/></button></div>
          {jobRows(current.slice(0, 3))}
        </>}
        <div className="content-head"><h2>最近采集</h2><button onClick={() => setView("library")}>查看全部<Icon name="arrow" size={16}/></button></div>
        {videoRows(videos.slice(0, 6))}
      </>}
      {view === "library" && <>
        <div className="content-head first"><h1>视频知识库</h1>
          <div className="actions library-tools">
            <button className="with-icon" aria-pressed={favorites} onClick={() => setFavorites(!favorites)}><Icon name="star" size={16}/>仅收藏</button>
            <button className="with-icon" onClick={() => setGrid(!grid)}><Icon name={grid ? "list" : "grid"} size={16}/>{grid ? "列表视图" : "网格视图"}</button>
          </div>
        </div>
        {videoRows(library)}
      </>}
      {view === "jobs" && <TaskCenter initialGroup={jobFilter} onArchive={id => void openVideo(id)} onAssets={id => void openVideo(id,null,"资产")}
        onImport={upload} onChange={() => {void load().catch(() => {})}}/>}
      {view === "graph" && (graph ? <GraphWorkspace key={graphScope ?? "library"} data={graph} scope={graphScope}
        openSource={(id,ms) => void openVideo(id,ms)} clearScope={() => void openGraph()} refresh={() => loadGraph(graphScope)}/> :
        <div className="empty" role="status">正在加载知识图谱…</div>)}
      {view === "detail" && detail && detailView(detail)}
      {view === "search" && <><h1>“{searched}”</h1><p className="muted">{hits.length} 个相关片段</p>
        {hits.length === 0 && <div className="empty search-empty">试试更短的关键词，或检索标题。</div>}
        <div className="hits">{hits.map((hit,i) => <button key={i} onClick={() => hit.kind === "comment"
          ? openVideo(hit.video_id,null,"笔记","comments") : openVideo(hit.video_id,hit.start_ms)}>
          <strong>{hit.title}</strong><small>{labels[hit.kind]}{hit.start_ms !== null && " · " + time(hit.start_ms / 1000)}</small>
          <span>{hit.text.slice(0,180)}</span></button>)}</div></>}
    </div>
  </>
}

function cueAt(detail:Detail,ms:number) {
  return detail.transcript?.segments.find(row => row.end_ms>ms) ?? detail.transcript?.segments.at(-1)
}
