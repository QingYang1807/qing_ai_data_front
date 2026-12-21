export function downloadFile(blob:Blob, name:string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export function archiveLink(id:string, milliseconds:number) {
  const workspace = new URLSearchParams(location.search).get("workspace") ?? ""
  return new URL("/dashboard?" + new URLSearchParams({workspace,view:"video",video:id,at:String(milliseconds)}),location.origin).href
}

export function fileName(title:string) {
  return Array.from(title.replace(/[<>:"/\\|?*\x00-\x1f]/g," ").trim()).slice(0,52).join("") || "视频知识"
}
