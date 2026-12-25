import { useEffect, useState } from "react"
import { sizeLabel } from "../api"
import { useVideo } from "./api"
import type { AssetManifest } from "./archive-assets"
import "./note.css"

const noteNames = {video:"视频",image:"图文",audio:"音频",text:"文字"}
const statNames = {likes:"点赞",favorites:"收藏",comments:"评论",shares:"分享"} as const
type CommentSummary = {
  status:"skipped"|"partial"|"complete"|"unavailable"; count:number; total:number|null
}
type Comment = {
  id:string; author?:{name?:string}; content:string; published_at?:string; likes?:number|string
  location?:string; reply_count?:number; replies?:Comment[]; images?:string[]
}
export type NoteFields = {
  note_type?:keyof typeof noteNames; audio_tracks?:number; description?:string; published_at?:string; updated_at?:string
  location?:string; notice?:string; tags?:string[]; comments?:CommentSummary
  statistics?:Partial<Record<keyof typeof statNames,number|string>>
  xhs_assets?:{images:string[];image_count:number;live_photos?:string[];audio?:string|null;failures:{name:string;code:string;message:string}[]}
}

export function noteLabel(note:NoteFields) {
  return note.note_type && noteNames[note.note_type]
}

export function commentBadge(summary:CommentSummary) {
  if (summary.status === "skipped") return "未采评论"
  if (summary.status === "unavailable") return "评论不可见"
  return summary.count ? "含评论" : "无评论"
}

export function audioFile(note:NoteFields, manifest:AssetManifest) {
  if (manifest.assets["original.mp4"] || !["audio","video"].includes(note.note_type ?? "")) return
  if (manifest.assets["audio.m4a"]) return "audio.m4a"
  const file = note.xhs_assets?.audio
  if (note.note_type === "audio" && file && manifest.assets[file]) return file
}

function timestamp(value:string) {
  return new Date(value).toLocaleString("zh-CN",{dateStyle:"medium",timeStyle:"short"})
}

type Archive = {path:string;manifest:AssetManifest}
function Pictures({path,manifest,files,label}:{files:string[];label:string} & Archive) {
  return <div className="note-pictures">
    {files.filter(name => manifest.assets[name]).map(name => {
      const url = path + "/artifacts/" + encodeURIComponent(name)
      const caption = label + " " + Number(name.match(/\d+/)?.[0])
      return <figure key={name}>
        <a href={url} target="_blank" rel="noreferrer" aria-label={`查看${caption} 原图`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- Authenticated workspace artifacts are served directly. */}
          <img src={url} alt={caption} loading="lazy"/>
        </a>
        <figcaption><span>{caption}</span><a href={url+"?download=true"} aria-label={"下载"+caption}>下载 ↓</a></figcaption>
      </figure>
    })}
  </div>
}

function Thread({rows,...archive}:{rows:Comment[]} & Archive) {
  return <ul>{rows.map((item,index) =>
    <li key={item.id || index}>
      <div className="note-meta">
        <strong>{item.author?.name || "匿名用户"}</strong>
        {item.published_at && <time dateTime={item.published_at}>{timestamp(item.published_at)}</time>}
        {item.location && <span>{item.location}</span>}
        {item.likes != null && <span>{item.likes} 赞</span>}
      </div>
      {item.content && <p dir="auto">{item.content}</p>}
      {!!item.images?.length && <Pictures {...archive} files={item.images} label="附图"/>}
      {!!item.replies?.length && <Thread {...archive} rows={item.replies}/>}
      {item.reply_count != null && item.reply_count > (item.replies?.length ?? 0) &&
        <small>共 {item.reply_count} 条回复，分享页展示了 {item.replies?.length ?? 0} 条</small>}
    </li>)}</ul>
}

function CommentList({id,...archive}:{id:string} & Archive) {
  const {request} = useVideo()
  const [rows,setRows] = useState<Comment[]>()
  const [failed,setFailed] = useState(false)
  const [version,setVersion] = useState(0)
  const [limit,setLimit] = useState(20)
  useEffect(() => {
    const controller = new AbortController()
    request<{items:Comment[]}>(`/videos/${id}/artifacts/comments.json`,{signal:controller.signal})
      .then(result => {
        if (controller.signal.aborted) return
        if (Array.isArray(result.items)) setRows(result.items)
        else setFailed(true)
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
    return () => controller.abort()
  },[id,request,version])
  if (failed) return <p role="alert">未能加载已保存的评论。 <button onClick={() => {
    setFailed(false); setVersion(v => v + 1)
  }}>重新加载</button></p>
  if (!rows) return <p role="status">正在读取评论…</p>
  if (!rows.length) return <p>评论文件中没有可展示的内容。</p>
  return <>
    <Thread {...archive} rows={rows.slice(0,limit)}/>
    {limit < rows.length && <button onClick={() => setLimit(limit + 20)}>显示更多评论</button>}
  </>
}

export function commentStatus(summary?:CommentSummary) {
  if (!summary) return "没有评论采集记录"
  if (summary.status === "skipped") return "本次未勾选保存公开评论"
  if (summary.status === "unavailable") return "分享页未提供可读取的评论内容"
  if (summary.status === "complete" && summary.count === 0) return "分享页显示暂无评论"
  const total = summary.total != null ? `，平台显示共 ${summary.total} 条` : ""
  return `已保存 ${summary.count} 条（含回复）${total}` + (summary.status === "partial" ? "，仅含分享页可见部分" : "")
}

export function NoteReader({id,note,manifest}:{id:string;note:NoteFields;manifest:AssetManifest}) {
  const {root} = useVideo()
  const path = root + "/videos/" + id
  const archive = {path,manifest}
  const {xhs_assets:media,comments,statistics} = note
  const images = media?.images.filter(file => manifest.assets[file]) ?? []
  const live = media?.live_photos?.filter(file => manifest.assets[file]) ?? []
  const soundtrack = media?.audio && manifest.assets[media.audio] ? media.audio : undefined
  const downloads:Record<string,string> = {
    "original.mp4":"视频","audio.m4a":"音频","note.txt":"笔记正文","comments.json":"评论 JSON","metadata.json":"笔记信息",
  }
  if (soundtrack && soundtrack !== "audio.m4a") downloads[soundtrack] = "原始音频"
  return <article className="note-reader" aria-label="小红书笔记">
    <div className="note-downloads">
      <a className="note-bundle" href={path+"/export"}>打包下载 ZIP ↓</a>
      {Object.entries(downloads).map(([file,title]) => manifest.assets[file] &&
        <a key={file} href={path + "/artifacts/" + encodeURIComponent(file)+"?download=true"}>
          {title} <small>{sizeLabel(manifest.assets[file].size)}</small> ↓
        </a>)}
    </div>
    {!!media?.failures.length && <div role="status" className="note-missing">
      <strong>部分素材未保存</strong>
      {media.failures.map((issue,index) => <p key={index}>{issue.name} · {issue.message}</p>)}
    </div>}
    <div className="note-meta">
      {note.published_at && <time dateTime={note.published_at}>发布于 {timestamp(note.published_at)}</time>}
      {note.updated_at && note.updated_at !== note.published_at && <time dateTime={note.updated_at}>编辑于 {timestamp(note.updated_at)}</time>}
      {note.location && <span>{note.location}</span>}
    </div>
    {note.description && <p className="note-body" dir="auto">{note.description}</p>}
    {!!note.tags?.length && <p className="note-tags">{note.tags.map(tag => "#"+tag.replace(/^#/,"")).join("  ")}</p>}
    {note.notice && <p className="muted">{note.notice}</p>}
    {statistics && <dl className="note-stats">{(Object.keys(statNames) as (keyof typeof statNames)[]).map(key =>
      statistics[key] != null && statistics[key] !== "" && <div key={key}><dt>{statNames[key]}</dt><dd>{statistics[key]}</dd></div>)}</dl>}
    {soundtrack && soundtrack !== "audio.m4a" && note.note_type !== "audio" &&
      <audio controls preload="none" aria-label="原始音频" src={path + "/artifacts/" + encodeURIComponent(soundtrack)}/>}
    {images.length > 0 && <section>
      <h2>{note.note_type === "video" ? "视频封面" : "笔记图片"} <small>{images.length} / {media?.image_count}</small></h2>
      <Pictures {...archive} files={images} label={note.note_type === "video" ? "封面" : "图片"}/>
    </section>}
    {live.length > 0 && <section>
      <h2>实况照片 <small>{live.length} 段</small></h2>
      <div className="note-pictures note-live">{live.map(file => {
        const index = file.match(/\d+/)?.[0]
        const poster = images.find(name => name.startsWith(`image-${index}.`))
        const url = path + "/artifacts/" + encodeURIComponent(file)
        const label = "实况 " + Number(index)
        return <figure key={file}>
          <video controls playsInline preload="none" aria-label={label} src={url}
            poster={poster && path + "/artifacts/" + encodeURIComponent(poster)}/>
          <figcaption><span>{label}</span><a href={url+"?download=true"} aria-label={"下载"+label}>下载 MP4 ↓</a></figcaption>
        </figure>
      })}</div>
    </section>}
    <section className="note-comments" id="note-comments">
      <h2>公开评论</h2>
      <p className="muted">{commentStatus(comments)}</p>
      {!!comments?.count && (manifest.assets["comments.json"]
        ? <CommentList key={id} id={id} {...archive}/>
        : <p role="status">档案中没有评论文件。</p>)}
    </section>
  </article>
}
