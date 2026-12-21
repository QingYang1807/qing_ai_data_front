import { cardStyles } from "./card-styles"
import { time } from "./insights"
import type { Card, Evidence } from "./insights"

export type ReadingCard = Omit<Card,"kind"> & {
  kind:string
  context?:string
  importance?:number
  review_answer?:string
  related_card_ids?:string[]
  related_node_ids?:string[]
  frame_evidence_id?:string
}

type DisplayEvidence = Evidence & {speaker?:string|null}
export type CardSource = {title:string; line:string; link:(ms:number)=>string}
export type Artwork = {data:string; frame:boolean}

const cardLabels:Record<string,string> = {
  idea:"概念",concept:"概念",principle:"原理",practice:"实践",distinction:"辨析",comparison:"对比",
  fact:"事实",claim:"观点",viewpoint:"观点",opinion:"观点",method:"方法",steps:"步骤",case:"案例",
  example:"案例",experience:"经验",data:"数据",decision:"决策",solution:"解决方案",problem_solving:"解决方案",
}
export const sectionLabels = {detail:"要点",example:"片中例子",boundary:"适用条件"}

export function cardKindLabel(kind:string) {
  return cardLabels[kind] ?? "知识"
}

export function isTimed(ref:Evidence):ref is Evidence & {start_ms:number} {
  return typeof ref.start_ms === "number" && Number.isFinite(ref.start_ms) && ref.start_ms >= 0
}

export function evidenceTime(ref:Evidence) {
  return isTimed(ref) ? time(ref.start_ms/1000) : "无可用时间戳"
}

export function cardEvidence(card:ReadingCard):DisplayEvidence[] {
  const all = [...card.evidence,...(card.sections ?? []).flatMap(part => part.evidence)]
  return [...new Map(all.map(ref => [ref.segment_id,ref])).values()].sort(
    (a,b) => (isTimed(a) ? a.start_ms : Infinity) - (isTimed(b) ? b.start_ms : Infinity),
  )
}

export function cardFrameEvidence(card:ReadingCard) {
  const refs = cardEvidence(card).filter(isTimed)
  return refs.find(ref => ref.segment_id === card.frame_evidence_id) ?? card.evidence.find(isTimed) ?? refs[0]
}

export async function cardArtwork(frame:string, cover:string):Promise<Artwork|null> {
  for (const [url,isFrame] of [[frame,true],[cover,false]] as const) {
    if (!url) continue
    const response = await fetch(url).catch(() => null)
    const mime = response?.headers.get("Content-Type")?.split(";")[0]
    if (!response?.ok || !mime || !/^image\/(jpeg|png|webp|avif|gif)$/i.test(mime)) continue
    const blob = await response.blob()
    const data = await new Promise<string>((resolve,reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      reader.readAsDataURL(blob)
    })
    return {data,frame:isFrame}
  }
  return null
}

const htmlEntities:Record<string,string> = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}
const escapeHtml = (value:string) => value.replace(/[&<>"']/g, char => htmlEntities[char])

function sourceHref(source:CardSource, ms:number) {
  const link = source.link(ms)
  const href = URL.canParse(link) ? new URL(link) : null
  return href && (href.protocol === "https:" || href.protocol === "http:") ? href.href : ""
}

function htmlLink(source:CardSource, ms:number, label:string) {
  const href = sourceHref(source,ms)
  return href ? `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>` : escapeHtml(label)
}

export function cardHtml(card:ReadingCard, source:CardSource, artwork:Artwork|null) {
  const refs = cardEvidence(card)
  const frameRef = cardFrameEvidence(card)
  const sections = (card.sections ?? []).map(part => `<section class="document-section">
    <p class="document-eyebrow">${sectionLabels[part.kind]}</p>
    <h2>${escapeHtml(part.title)}</h2><p class="document-text">${escapeHtml(part.text)}</p>
  </section>`).join("")
  const quotes = refs.map(ref => `<li><blockquote>
    <p class="document-quote-time">${isTimed(ref) ? htmlLink(source,ref.start_ms,evidenceTime(ref)) : escapeHtml(evidenceTime(ref))}${ref.speaker ? " · " + escapeHtml(ref.speaker) : ""}</p>
    <p class="document-text">${escapeHtml(ref.original_text)}</p>
  </blockquote></li>`).join("")
  const image = artwork && /^data:image\/(jpeg|png|webp|avif|gif);base64,/i.test(artwork.data)
    ? `<figure><img src="${escapeHtml(artwork.data)}" alt="${artwork.frame ? "原片画面" : "视频封面"}"><figcaption>${artwork.frame && frameRef ? htmlLink(source,frameRef.start_ms,"原片画面 " + evidenceTime(frameRef)) : "视频封面"}</figcaption></figure>`
    : ""
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${escapeHtml(card.title)}</title><style>${cardStyles}</style></head>
<body class="card-document"><main>
<article>
<p class="document-eyebrow">知识卡片 · ${escapeHtml(cardKindLabel(card.kind))}</p>
<h1>${escapeHtml(card.title)}</h1>
<p class="document-lead">${escapeHtml(card.text)}</p>
${card.context?.trim() ? `<p class="document-context document-text">${escapeHtml(card.context)}</p>` : ""}
${sections}
${card.application.trim() ? `<section class="document-section"><h2>如何应用</h2><p class="document-text">${escapeHtml(card.application)}</p></section>` : ""}
${card.question.trim() ? `<section class="document-section"><h2>复习问题</h2><p class="document-text">${escapeHtml(card.question)}</p></section>` : ""}
${image}
${quotes ? `<section class="document-sources"><h2>原文依据</h2><ol>${quotes}</ol></section>` : ""}
<footer><p>${htmlLink(source,refs.find(isTimed)?.start_ms ?? 0,source.title)}</p>
${source.line ? `<p>${escapeHtml(source.line)}</p>` : ""}
<p>视频链接需要访问原知识库。</p></footer>
</article></main></body></html>`
}

function md(text:string) {
  return text.replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/([\\`*_\[\]#|~])/g,"\\$1")
}

function markdownLink(source:CardSource, ms:number, label:string) {
  const href = sourceHref(source,ms)
  return href ? `[${md(label)}](<${href}>)` : md(label)
}

export function cardMarkdown(card:ReadingCard, source:CardSource) {
  const evidence = cardEvidence(card)
  const refs = evidence.map(ref => {
    const at = isTimed(ref) ? markdownLink(source,ref.start_ms,evidenceTime(ref)) : evidenceTime(ref)
    const speaker = ref.speaker ? " · " + md(ref.speaker) : ""
    return `> ${at}${speaker}\n> ${md(ref.original_text).replace(/\r?\n/g,"\n> ")}`
  })
  const parts = (card.sections ?? []).map(part =>
    `### ${md(part.title)}\n\n${md(part.text)}`)
  return [
    `# ${md(card.title)}`,`## 核心结论\n\n${md(card.text)}`,
    ...(card.context?.trim() ? [`## 背景\n\n${md(card.context)}`] : []),
    ...(parts.length ? ["## 知识拆解", ...parts] : []),
    ...(card.application.trim() ? [`## 如何应用\n\n${md(card.application)}`] : []),
    ...(card.question.trim() ? [`## 复习问题\n\n${md(card.question)}`] : []),
    ...(refs.length ? [`## 原文依据\n\n${refs.join("\n\n")}`] : []),
    `视频来源 · ${markdownLink(source,evidence.find(isTimed)?.start_ms ?? 0,source.title)}`,
    ...(source.line ? [md(source.line)] : []),
  ].join("\n\n") + "\n"
}

export async function cardPng(card:ReadingCard, source:CardSource, artwork:Artwork|null):Promise<Blob> {
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")
  if (!context) throw Error("浏览器无法生成长图")
  const image = artwork ? new Image() : null
  if (image && artwork) {image.src = artwork.data;await image.decode()}

  const width = 760
  const gutter = 44
  const content = width-gutter*2
  const ink = "#202926", muted = "#52605a", accent = "#236147", paper = "#ffffff"
  const paint:(() => void)[] = []
  const words = new Intl.Segmenter("zh-CN",{granularity:"word"})
  let y = 44

  function block(text:string, x:number, top:number, max:number, size:number, leading:number, weight:number, color:string) {
    const ctx = context!
    const font = `${weight} ${size}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`
    ctx.font = font
    const lines = text.split(/\r?\n/).flatMap(paragraph => {
      const result:string[] = []
      let line = ""
      for (const {segment} of words.segment(paragraph)) {
        const pieces = ctx.measureText(segment).width > max ? Array.from(segment) : [segment]
        for (const piece of pieces) {
          if (line && ctx.measureText(line+piece).width > max) {result.push(line.trimEnd());line = ""}
          if (line || piece.trim()) line += piece
        }
      }
      return [...result,line.trimEnd()]
    })
    paint.push(() => {
      ctx.font = font
      ctx.fillStyle = color
      ctx.textBaseline = "top"
      lines.forEach((line,i) => ctx.fillText(line,x,top+i*leading))
    })
    return lines.length * leading
  }

  function rule(top:number) {
    paint.push(() => {
      context!.fillStyle = "#dfe6e2"
      context!.fillRect(gutter,top,content,1)
    })
  }

  function section(label:string, title:string, text:string) {
    rule(y)
    y += 16
    if (label) y += block(label,gutter,y,content,15,24,645,accent)+2
    y += block(title,gutter,y,content,23,31,660,ink)+4
    y += block(text,gutter,y,content,20,31,400,ink)+20
  }

  y += block("知识卡片 · "+cardKindLabel(card.kind),gutter,y,content,17,25,650,accent)+10
  y += block(card.title,gutter,y,content,39,51,720,ink)+10
  y += block(card.text,gutter,y,content,24,38,400,ink)+19
  if (card.context?.trim()) y += block(card.context,gutter,y,content,19,30,400,muted)+18
  for (const part of card.sections ?? []) section(sectionLabels[part.kind],part.title,part.text)
  if (card.application.trim()) section("","如何应用",card.application)
  if (card.question.trim()) section("","复习问题",card.question)

  if (image) {
    const imageTop = y
    const factor = Math.min(content/image.naturalWidth,420/image.naturalHeight)
    const imageWidth = image.naturalWidth*factor
    const imageHeight = image.naturalHeight*factor
    paint.push(() => context.drawImage(image,gutter,imageTop,imageWidth,imageHeight))
    y += imageHeight+7
    const frameRef = cardFrameEvidence(card)
    y += block(artwork?.frame && frameRef ? "原片画面  "+evidenceTime(frameRef) : "视频封面",
      gutter,y,content,14,21,620,muted)+18
  }

  const refs = cardEvidence(card)
  if (refs.length) {
    rule(y)
    y += 15
    y += block("原文依据",gutter,y,content,19,28,700,ink)+9
    for (const ref of refs) {
      const attribution = [evidenceTime(ref),ref.speaker].filter(Boolean).join(" · ")
      y += block(attribution,gutter,y,content,15,22,650,accent)+2
      y += block(ref.original_text,gutter,y,content,17,25,400,muted)+11
    }
  }
  rule(y)
  y += 17
  y += block(source.title,gutter,y,content,17,25,650,ink)+4
  if (source.line) y += block(source.line,gutter,y,content,14,22,450,muted)
  y += 28

  const scale = Math.min(2,12000/y,Math.sqrt(14_000_000/(width*y)))
  canvas.width = Math.ceil(width*scale)
  canvas.height = Math.ceil(y*scale)
  context.scale(scale,scale)
  context.fillStyle = paper
  context.fillRect(0,0,width,Math.ceil(y)+1)
  context.fillStyle = accent
  context.fillRect(0,0,width,4)
  paint.forEach(draw => draw())
  return new Promise((resolve,reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("长图生成失败")), "image/png"))
}
