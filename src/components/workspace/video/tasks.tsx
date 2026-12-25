import { useEffect, useRef, useState } from "react"
import type { FormEvent, ReactNode } from "react"
import { useVideo } from "./api"
import { Icon } from "./ui"
import { commentPreference, NoteOptions, sharePlatforms } from "./note-options"
import "./tasks.css"

export type Job = {
  id:string; kind:"local"|"douyin"|"kuaishou"|"twitter"|"youtube"|"xiaohongshu"|"knowledge"; title?:string; display_title?:string; input:string; status:string;
  include_comments?:boolean;
  stage:string; control?:string; attempts:number; created:number; updated:number; video_id?:string;
  error?:string; error_code?:string; rerun_requested?:number
}
const groups = {all:"全部",active:"处理中",needs:"需要处理",completed:"已完成",cancelled:"已取消"} as const
export type TaskGroup = keyof typeof groups
type JobPage = {items:Job[]; total:number; counts:Record<TaskGroup,number>}
type Editor = {mode:"create"} | {mode:"edit"|"detail"; job:Job} | {mode:"delete"; ids:string[]}
type BatchResult = {succeeded:string[]; errors:{id:string;message:string}[]}
export const jobStates: Record<string,string> = {
  queued:"排队中",running:"处理中",completed:"已完成",partially_completed:"部分完成",failed:"失败",
  cancelled:"已取消",paused:"已暂停",resolving:"解析链接",fetching_metadata:"查询作品详情",downloading:"保存素材",
  validating_media:"校验媒体",extracting_audio:"提取音频",preparing:"整理资产",transcribing:"语音识别",
  analyzing:"提取知识",regenerating:"重新生成总结",building_insights:"生成深读",indexing:"建立索引",
}
const date = new Intl.DateTimeFormat("zh-CN",{dateStyle:"short",timeStyle:"short"})
const pageSize = 20
const titleOf = (job:Job) => job.display_title || job.title || (job.kind === "local" ? "本地视频" : job.input)
const payload = (method:string,body:unknown):RequestInit => ({method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)})
const platformLabels:Record<string,string> = {xiaohongshu:"小红书", douyin:"抖音", kuaishou:"快手", twitter:"X（推特）", youtube:"YouTube", knowledge:"知识档案"}
export const platformName = (platform:string) => platformLabels[platform] ?? "本地视频"

export function jobProgress(job:Job) {
  if (job.control === "queued") return "将在当前步骤结束后重跑"
  if (job.control === "cancelled") return "等待安全取消"
  if (job.control === "paused") return "等待安全暂停"
  if (job.rerun_requested && job.status === "queued") return "等待重跑"
  return ["running","partially_completed","failed"].includes(job.status) && job.stage !== job.status
    ? jobStates[job.stage] || job.stage : ""
}

function TaskDialog({title,onClose,children}: {title:string; onClose:()=>void; children:ReactNode}) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])
  return <dialog ref={dialog} className="task-dialog" aria-labelledby="task-dialog-title"
    onCancel={event => {event.preventDefault();onClose()}}>
    <div className="task-dialog-heading"><h2 id="task-dialog-title">{title}</h2>
      <button onClick={onClose} aria-label="关闭任务弹窗">×</button></div>
    {children}
  </dialog>
}

function TaskForm({job,onSubmit,busy}: {job?:Job; onSubmit:(title:string,source?:string,comments?:boolean)=>void; busy:boolean}) {
  const [title,setTitle] = useState(job?.title ?? "")
  const [source,setSource] = useState(job?.input ?? "")
  const canEditSource = !job || (job.kind !== "local" && !job.video_id && job.status !== "running")
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    onSubmit(title.trim(),canEditSource && source.trim() !== job?.input ? source.trim() : undefined,
      commentPreference(event.currentTarget))
  }
  return <form className="task-form" onSubmit={submit}>
    <label htmlFor="task-title">任务名称 <small>选填</small></label>
    <input id="task-title" value={title} maxLength={180} placeholder="例如：端午习俗资料" onChange={event => setTitle(event.target.value)}/>
    {canEditSource ? <>
      <label htmlFor="task-source">{sharePlatforms} 分享链接</label>
      <textarea id="task-source" required maxLength={8192} value={source} onChange={event => setSource(event.target.value)}
        placeholder="也可以粘贴完整分享文字"/>
      <NoteOptions source={source} checked={source === job?.input && !!job.include_comments} disabled={busy}/>
    </> : job && job.kind !== "local" && job.kind !== "knowledge" && <div className="task-source"><span>来源</span><a href={job.input} target="_blank" rel="noreferrer">{job.input}</a></div>}
    <div className="task-dialog-actions"><button className="primary" disabled={busy || (canEditSource && !source.trim())}>
      {busy ? "正在保存…" : job ? "保存修改" : "加入采集队列"}
    </button></div>
  </form>
}

export function TaskCenter({initialGroup,onArchive,onAssets,onImport,onChange}: {
  initialGroup:TaskGroup; onArchive:(id:string)=>void; onAssets:(id:string)=>void; onImport:(file:File)=>Promise<boolean>; onChange:()=>void
}) {
  const {request,writable} = useVideo()
  const [group,setGroup] = useState<TaskGroup>(initialGroup)
  const [query,setQuery] = useState("")
  const [pageNum,setPageNum] = useState(0)
  const [results,setResults] = useState<JobPage>()
  const [loading,setLoading] = useState(true)
  const [reload,setReload] = useState(0)
  const [selected,setSelected] = useState<string[]>([])
  const [editor,setEditor] = useState<Editor|null>(null)
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState("")
  const [error,setError] = useState("")
  const rowSelect = useRef<HTMLInputElement>(null)
  const rows = results?.items ?? []
  const allSelected = rows.length > 0 && rows.every(row => selected.includes(row.id))
  const someSelected = rows.some(row => selected.includes(row.id))

  useEffect(() => {
    const controller = new AbortController()
    const params = new URLSearchParams({group,q:query,limit:String(pageSize),offset:String(pageNum * pageSize)})
    const refresh = async () => {
      try {
        const data = await request<JobPage>("/jobs/page?" + params,{signal:controller.signal})
        if (controller.signal.aborted) return
        setResults(data)
        setLoading(false)
        if (pageNum > 0 && !data.items.length) setPageNum(Math.max(0,Math.ceil(data.total / pageSize) - 1))
      } catch (failure) {
        if (!controller.signal.aborted) {setError((failure as Error).message);setLoading(false)}
      }
    }
    const initial = window.setTimeout(() => void refresh(),150)
    const interval = window.setInterval(() => void refresh(),3500)
    return () => {controller.abort();window.clearTimeout(initial);window.clearInterval(interval)}
  },[group,query,pageNum,reload,request])
  useEffect(() => {if (rowSelect.current) rowSelect.current.indeterminate = someSelected && !allSelected},[someSelected,allSelected,loading])

  function filter(next:TaskGroup, text:string, page=0) {
    setGroup(next);setQuery(text);setPageNum(page);setLoading(true)
  }

  function toggle(ids:string[],add:boolean) {
    const next = add ? Array.from(new Set([...selected,...ids])) : selected.filter(id => !ids.includes(id))
    if (next.length > 100) {setError("一次最多选择 100 个任务。");return}
    setSelected(next)
  }

  function refresh() {
    setReload(value => value + 1)
    onChange()
  }

  async function control(job:Job,action:string) {
    setBusy(true);setError("");setNotice("")
    try {
      const updated = await request<Job>(`/jobs/${job.id}/${action}`,{method:"POST"})
      if (action === "rerun") setNotice(updated.control === "queued" ? "任务将在当前步骤结束后重跑。" : "任务已加入重跑队列。")
      refresh()
    } catch (failure) {setError((failure as Error).message)} finally {setBusy(false)}
  }

  async function save(title:string,source?:string,comments?:boolean) {
    const adding = editor?.mode === "create"
    setBusy(true);setError("");setNotice("")
    try {
      const body = {source,title,include_comments:comments}
      if (adding) await request("/ingestions",payload("POST",body))
      if (editor?.mode === "edit") await request(`/jobs/${editor.job.id}`,payload("PATCH",body))
      if (adding) filter("all","")
      setEditor(null)
      setNotice(adding ? "任务已加入采集队列。" : "任务已更新。")
      refresh()
    } catch (failure) {setError((failure as Error).message)} finally {setBusy(false)}
  }

  async function importVideo(file:File) {
    setBusy(true)
    setNotice("")
    try {
      if (await onImport(file)) {
        filter("all","")
        setNotice("视频已加入采集队列。")
        refresh()
      }
    } finally {setBusy(false)}
  }

  async function batch(action:"rerun"|"delete",ids:string[]) {
    setBusy(true);setError("");setNotice("")
    try {
      const result = await request<BatchResult>("/jobs/batch",payload("POST",{action,ids}))
      setSelected(previous => previous.filter(id => !result.succeeded.includes(id)))
      setEditor(null)
      if (result.succeeded.length) setNotice(action === "rerun" ? `已安排 ${result.succeeded.length} 个任务重跑。` :
        `已删除 ${result.succeeded.length} 个任务记录，归档资料保留。`)
      if (result.errors.length) setError(`${result.errors.length} 个任务未处理。 ${Array.from(new Set(result.errors.map(item => item.message))).join("；")}`)
      refresh()
    } catch (failure) {setError((failure as Error).message)} finally {setBusy(false)}
  }

  return <section className="task-center">
    <div className="content-head first task-page-heading"><h1>任务中心</h1>{writable && <div className="actions">
      <label className="upload"><Icon name="upload"/>导入本地视频<input type="file" aria-label="导入本地视频" accept="video/mp4,.mp4" disabled={busy}
        onChange={event => {if (event.target.files?.[0]) void importVideo(event.target.files[0]);event.target.value=""}}/></label>
      <button className="primary" onClick={() => {setError("");setEditor({mode:"create"})}}><Icon name="plus"/>新增任务</button>
    </div>}</div>
    <div className="task-toolbar">
      <nav className="job-filters" aria-label="任务状态筛选">
        {Object.entries(groups).map(([key,label]) => <button key={key} aria-pressed={key === group}
          onClick={() => {if (key !== group) filter(key as TaskGroup,query)}}>{label} <span>{results?.counts[key as TaskGroup] ?? 0}</span></button>)}
      </nav>
      <div className="task-search">
        <input aria-label="搜索任务" value={query} maxLength={180} placeholder="搜索任务名、标题或链接"
          onChange={event => filter(group,event.target.value)}/>
        {query && <button aria-label="清空任务搜索" onClick={() => filter(group,"")}>×</button>}
      </div>
    </div>
    {notice && <div className="task-notice" role="status">{notice}</div>}
    {error && !editor && <div className="alert" role="alert">{error}<button onClick={() => setError("")} aria-label="关闭错误">×</button></div>}
    <div className="task-selection">
      {writable && <label><input type="checkbox" ref={rowSelect} checked={allSelected} disabled={loading || !rows.length}
        onChange={event => toggle(rows.map(row => row.id),event.target.checked)}/> 全选本页</label>}
      {writable && selected.length ? <div className="actions">
        <span className="muted">已选 {selected.length} 个</span>
        <button className="task-rerun" disabled={busy} onClick={() => void batch("rerun",selected)}>批量重跑</button>
        <button className="task-danger" disabled={busy} onClick={() => {setError("");setEditor({mode:"delete",ids:selected})}}>批量删除</button>
        <button className="task-text-button" onClick={() => setSelected([])}>清空选择</button>
      </div> : <span className="muted">{results?.total ?? 0} 个任务</span>}
    </div>
    {loading ? <div className="empty" role="status">正在加载任务…</div> : rows.length ? <div className="jobs task-list">
      {rows.map(job => <article className="job task-row" key={job.id}>
        {writable && <input className="task-checkbox" type="checkbox" aria-label={"选择任务 " + titleOf(job)}
          checked={selected.includes(job.id)} onChange={event => toggle([job.id],event.target.checked)}/>}
        <div className="job-main">
          <div className="task-title-line"><button title={titleOf(job)} className="task-title"
            onClick={() => {setError("");setEditor({mode:"detail",job})}}>{titleOf(job)}</button>
            <span className={"job-state state-" + job.status}>{jobStates[job.status] ?? job.status}</span></div>
          <p>{[platformName(job.kind),job.include_comments && "采集公开评论",jobProgress(job),date.format(job.updated*1000)].filter(Boolean).join(" · ")}</p>
          {job.error && <p className="job-error">{job.error}</p>}
        </div>
        <div className="actions task-actions">
          {job.video_id && <button onClick={() => onArchive(job.video_id!)}>查看档案</button>}
          {writable && <>
          <button className="task-rerun" disabled={busy} onClick={() => void control(job,"rerun")}>重跑</button>
          <details className="task-more">
            <summary aria-label={"任务操作 " + titleOf(job)}>更多</summary>
            <div className="task-more-menu">
              <button onClick={event => {event.currentTarget.closest("details")?.removeAttribute("open");setError("");setEditor({mode:"edit",job})}}>编辑任务</button>
              {["queued","running"].includes(job.status) && !job.control && <>
                <button disabled={busy} onClick={() => void control(job,"pause")}>暂停</button>
                <button disabled={busy} onClick={() => void control(job,"cancel")}>取消任务</button>
              </>}
              {job.status === "paused" && <button disabled={busy} onClick={() => void control(job,"resume")}>恢复</button>}
              {job.video_id && <button onClick={() => onAssets(job.video_id!)}>管理档案资产</button>}
              <button className="task-danger" disabled={job.status === "running"}
                onClick={event => {event.currentTarget.closest("details")?.removeAttribute("open");setError("");setEditor({mode:"delete",ids:[job.id]})}}>删除任务</button>
            </div>
          </details>
          </>}
        </div>
      </article>)}
    </div> : <div className="empty">{query.trim() ? "没有匹配的任务，试试其他关键词。" : "当前分类没有任务。"}</div>}
    {(results?.total ?? 0) > pageSize && <nav className="task-pagination" aria-label="任务分页">
      <button disabled={loading || pageNum === 0} onClick={() => filter(group,query,pageNum-1)}>上一页</button>
      <span>{pageNum+1} / {Math.ceil((results?.total ?? 0)/pageSize)}</span>
      <button disabled={loading || (pageNum+1)*pageSize >= (results?.total ?? 0)} onClick={() => filter(group,query,pageNum+1)}>下一页</button>
    </nav>}
    {editor && <TaskDialog title={editor.mode === "create" ? "新增任务" : editor.mode === "edit" ? "编辑任务" :
      editor.mode === "delete" ? "删除任务" : "任务详情"} onClose={() => {if (!busy) {setEditor(null);setError("")}}}>
      {error && <div className="alert" role="alert">{error}</div>}
      {(editor.mode === "create" || editor.mode === "edit") && <TaskForm busy={busy}
        job={editor.mode === "edit" ? editor.job : undefined} onSubmit={save}/>}
      {editor.mode === "delete" && <>
        <p className="task-delete-copy">删除这 {editor.ids.length} 个任务记录？已归档的素材、逐字稿和知识内容会保留。</p>
        <div className="task-dialog-actions"><button disabled={busy} onClick={() => setEditor(null)}>取消</button>
          <button className="task-delete-confirm" disabled={busy} onClick={() => void batch("delete",editor.ids)}>
            {busy ? "正在删除…" : "确认删除"}</button></div>
      </>}
      {editor.mode === "detail" && <div className="task-detail">
        <h3>{titleOf(editor.job)}</h3>
        <dl><div><dt>状态</dt><dd>{jobStates[editor.job.status]}</dd></div><div><dt>阶段</dt><dd>{jobStates[editor.job.stage]}</dd></div>
          <div><dt>本轮尝试</dt><dd>{editor.job.attempts}</dd></div><div><dt>更新时间</dt><dd>{date.format(editor.job.updated*1000)}</dd></div>
          {editor.job.kind === "xiaohongshu" && <div><dt>公开评论</dt><dd>{editor.job.include_comments ? "已选择采集" : "不采集"}</dd></div>}
          <div><dt>任务编号</dt><dd>{editor.job.id}</dd></div>
        </dl>
        {editor.job.kind !== "local" && <a href={editor.job.input} target="_blank" rel="noreferrer">{editor.job.input}</a>}
        {editor.job.error && <p className="task-danger">{editor.job.error}</p>}
        <div className="task-dialog-actions">{writable && <button onClick={() => setEditor({mode:"edit",job:editor.job})}>编辑任务</button>}
          {editor.job.video_id && <button className="primary" onClick={() => onArchive(editor.job.video_id!)}>查看档案</button>}</div>
      </div>}
    </TaskDialog>}
  </section>
}
