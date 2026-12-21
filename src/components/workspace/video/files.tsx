import Link from "next/link"
import { useEffect, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { canIndex, post, sizeLabel, type Asset } from "../api"
import { useAssetChoices } from "../asset-choices"
import { dashboardLink } from "../navigation"
import { useVideo } from "./api"
import type { AssetManifest } from "./archive-assets"

export function ImportFile({assetId, maxBytes, onImport}:{assetId:string|null; maxBytes?:number; onImport:()=>void}) {
  const video = useVideo()
  const [open, setOpen] = useState(!!assetId)
  const [selected, setSelected] = useState(assetId ?? "")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const files = useAssetChoices(video.workspace.id, open)
  const items = files.items?.filter(file => file.media_type === "video/mp4") ?? []
  const file = items.find(item => item.id === selected)
  const tooLarge = file && maxBytes && file.size_bytes > maxBytes
  const setOpenFiles = files.setOpen
  useEffect(() => { setOpenFiles(open) }, [open, setOpenFiles])
  async function submit() {
    if (!file || tooLarge) return
    setBusy(true)
    setError("")
    try {
      await video.request("/from-file/" + selected, post())
      setOpen(false)
      onImport()
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="workspace-import">
    <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>从我的文件选择</button>
    {open && <div className="actions">
      <select aria-label="选择工作区视频" value={selected} disabled={busy} onChange={event => {setSelected(event.target.value); setError("")}}>
        <option value="">{files.loading ? "正在加载…" : items.length ? "请选择 MP4" : "暂无 MP4 视频"}</option>
        {items.map(item => <option key={item.id} value={item.id}>{item.name} · {sizeLabel(item.size_bytes)}</option>)}
      </select>
      <button className="primary" type="button" disabled={busy || !file || !!tooLarge} onClick={submit}>{busy ? "导入中…" : "导入并分析"}</button>
      <Link href={dashboardLink({workspace:video.workspace.id, view:"assets"})}>打开我的文件</Link>
      {tooLarge && <p role="alert">该视频超过 {sizeLabel(maxBytes)} 的导入上限。请选择较小的 MP4。</p>}
      {selected && !file && !files.loading && !files.error && <p role="alert">在当前工作区找不到该 MP4，请重新选择。</p>}
      {(error || files.error) && <p role="alert">{error || files.error?.message}</p>}
    </div>}
  </div>
}

const labels:Record<string,string> = {
  "original.mp4":"原视频", "transcript.txt":"逐字稿", "transcript.timestamp.md":"带时间码的逐字稿",
  "article.md":"整理文稿", "summary.md":"摘要", "analysis.md":"分析", "knowledge.md":"知识文档",
  "insights.md":"深读笔记", "subtitles.srt":"SRT 字幕", "subtitles.vtt":"VTT 字幕",
}

export function SaveFile({id, manifest}:{id:string;manifest:AssetManifest}) {
  const video = useVideo()
  const client = useQueryClient()
  const names = Object.keys(labels).filter(name => manifest.assets[name])
  const [selected, setSelected] = useState("")
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState<Asset>()
  const [error, setError] = useState("")
  const name = names.includes(selected) ? selected : names[0]
  if (!name || !video.writable) return null
  async function save() {
    setBusy(true)
    setError("")
    try {
      const file = await video.request<Asset>("/to-file/" + id + "/" + name, post())
      setSaved(file)
      void client.invalidateQueries({queryKey:[video.workspace.id,"assets"]})
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const workspace = video.workspace.id
  return <div className="actions save-video-file">
    <select aria-label="选择要保存的文件" disabled={busy} value={name} onChange={event => {setSelected(event.target.value); setSaved(undefined); setError("")}}>
      {names.map(item => <option key={item} value={item}>{labels[item]} · {sizeLabel(manifest.assets[item].size)}</option>)}
    </select>
    {saved ? <>
      <Link href={dashboardLink({workspace,view:"assets",asset:saved.id})}>在我的文件中查看</Link>
      {canIndex(saved) && <Link href={dashboardLink({workspace,view:"knowledge",asset:saved.id})}>加入知识库</Link>}
      {saved.kind === "video" && <Link href={`/subtitles?workspace=${workspace}&video=${saved.id}`}>制作字幕</Link>}
    </> : <button type="button" disabled={busy} onClick={save}>{busy ? "保存中…" : "保存到我的文件"}</button>}
    {error && <p role="alert">{error}</p>}
  </div>
}
