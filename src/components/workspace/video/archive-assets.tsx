import { useEffect, useRef, useState } from "react"
import { SaveFile } from "./files"
import { useVideo } from "./api"
import "./archive-assets.css"

export type AssetManifest = {assets:Record<string,{size:number}>;missing:Record<string,string>}
const categories = [
  {id:"video",title:"原始视频",files:["original.mp4"],description:"删除原片，保留其他档案文件。"},
  {id:"audio",title:"音频与转写缓存",files:["audio.m4a","asr.wav","soundtrack.mp3","soundtrack.m4a","soundtrack.aac"],description:"删除音轨和转写用的 WAV。"},
  {id:"cover",title:"封面预览图",files:["cover.jpg"],description:"删除预览图，保留原始素材。"},
  {id:"source",title:"采集快照",files:["source_raw.json"],description:"删除采集接口的原始响应。保留来源链接和标题。"},
] as const
type Category = (typeof categories)[number]["id"]

export function ArchiveAssets({id,manifest,active,source,onUpdate,onRemove}:{
  id:string;manifest:AssetManifest;active:boolean;source?:string;onUpdate:(m:AssetManifest)=>void;onRemove:()=>void
}) {
  const {request,root,writable} = useVideo()
  const [selection,setSelection] = useState<Category[]>([])
  const [mode,setMode] = useState<"assets"|"archive"|null>(null)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState("")
  const [error,setError] = useState("")
  const dialog = useRef<HTMLDialogElement>(null)
  const note = !!manifest.assets["note.txt"]
  const needsTranscript = !!manifest.assets["asr.wav"] && !manifest.assets["transcript.raw.json"]
  const used = categories.map(category => ({
    ...category,
    size:category.files.reduce((sum,name) => sum+(manifest.assets[name]?.size ?? 0),0),
    removed:category.files.some(name => manifest.missing[name]==="USER_REMOVED"),
    locked:(category.id === "video" || category.id === "audio") && needsTranscript,
    filesPresent:category.files.filter(name => manifest.assets[name]),
  })).filter(item => !note || item.size || item.removed)
  const selected = used.filter(category => selection.includes(category.id) && category.size>0)
  const total = selected.reduce((sum,category) => sum+category.size,0)
  const path = `/videos/${id}`

  useEffect(() => {
    const element = dialog.current
    if (mode && element && !element.open) element.showModal()
  },[mode])

  async function remove() {
    setBusy(true);setError("");setMessage("")
    try {
      if (mode === "archive") {await request(path,{method:"DELETE"});onRemove();return}
      const result = await request<{freed_bytes:number;manifest:AssetManifest}>(`${path}/artifacts/remove`,{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({categories:selection}),
      })
      onUpdate(result.manifest)
      setSelection([]);setMode(null);setMessage(`已清理 ${fileSize(result.freed_bytes)}。`)
    } catch (failure) {setError((failure as Error).message)}
    finally {setBusy(false)}
  }

  return <section className="archive-assets" aria-labelledby="archive-assets-title">
    <h2 id="archive-assets-title">存储管理</h2>
    <SaveFile id={id} manifest={manifest}/>
    {writable && <>
    {active && <p className="muted">任务处理完成后可以清理。</p>}
    <div className="archive-asset-list">{used.map(item => <label key={item.id}>
      <input type="checkbox" checked={selection.includes(item.id)} disabled={busy || active || !item.size || item.locked}
        onChange={event => setSelection(current => event.target.checked ? [...current,item.id] : current.filter(id => id!==item.id))}/>
      <span><strong>{item.title}</strong>
        <small>{item.id === "audio" && item.size ? "将删除 " + item.filesPresent.join("、") : item.description}</small>
        {item.locked && !!item.size && !active && <small>完成语音转写后可以清理。</small>}
      </span>
      <span className="archive-asset-size">{item.size ? fileSize(item.size) : item.removed ? "已清理" : "无文件"}</span>
    </label>)}</div>
    {message && <p role="status">{message}</p>}
    <div className="archive-asset-actions">
      <button disabled={!total || active || busy} onClick={() => {setError("");setMode("assets")}}>清理所选{total ? ` · ${fileSize(total)}` : ""}</button>
      <button className="archive-delete" disabled={active || busy} onClick={() => {setError("");setMode("archive")}}>删除整个档案</button>
    </div>
    {mode && <dialog className="reader-source-dialog" ref={dialog} aria-labelledby="archive-remove-title"
      onCancel={event => {event.preventDefault();if(!busy) setMode(null)}}>
      <header className="reader-dialog-bar"><h2 id="archive-remove-title">{mode==="archive" ? "删除整个档案？" : "清理已选资产？"}</h2></header>
      <div className="reader-source-body archive-asset-confirm">
        {mode==="archive" ? <p>将永久删除这个档案的全部内容，包括文件、任务、收藏和对话历史。</p> : <>
          <p>将释放约 {fileSize(total)}，{note ? "笔记正文、原始图片和已采集的评论会保留。" : "已生成的逐字稿、知识和 AI 对话会保留。"}</p>
          {selected.some(item => item.id==="audio") && <p>所选音频和缓存将从档案中永久删除。</p>}
          {selected.some(item => item.id==="video") && <p>{source ? "删除原片后仍可打开来源链接。" : "此档案没有来源链接。删除后，如需观看请使用你自己的原文件。"}</p>}
        </>}
        {error && <p className="archive-delete" role="alert">{error}</p>}
        <div className="archive-asset-actions"><button autoFocus disabled={busy} onClick={() => setMode(null)}>取消</button>
          <button className="archive-delete" disabled={busy} onClick={() => void remove()}>{busy ? "正在清理…" : mode==="archive" ? "确认删除档案" : "确认清理"}</button></div>
      </div>
    </dialog>}
    </>}
    <details className="archive-asset-downloads"><summary>档案文件</summary><div className="files">
      {Object.entries(manifest.assets).map(([name,value]) => <a key={name} href={`${root}${path}/artifacts/${name}?download=true`}>{name}<small>{fileSize(value.size)} ↓</small></a>)}
    </div></details>
  </section>
}

function fileSize(bytes:number) {
  const unit = bytes>=1024**3 ? 3 : bytes>=1024**2 ? 2 : bytes>=1024 ? 1 : 0
  return `${(bytes/1024**unit).toLocaleString("zh-CN",{maximumFractionDigits:unit>1 ? 1 : 0})} ${["B","KB","MB","GB"][unit]}`
}
