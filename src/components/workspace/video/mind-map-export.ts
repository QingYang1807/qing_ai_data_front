import { archiveLink, downloadFile, fileName } from "./exports"
import { fitMindLabel, placeMap } from "./mind-map-layout"
import type { Layout, Node } from "./mind-map-layout"

type Format = "wide" | "full"
const palette = [
  {line:"#3a7866",paper:"#e6f2ec"},
  {line:"#876837",paper:"#f6eddb"},
  {line:"#486498",paper:"#edf1f8"},
  {line:"#865a76",paper:"#f5eaf1"},
  {line:"#786638",paper:"#f5f0df"},
]
const font = "system-ui, PingFang SC, Microsoft YaHei, sans-serif"
const background = "#f6f8f5"
const corner = 11
const leading = 23
const entities:Record<string,string> = {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}

function xml(value:string) {
  return value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,"").replace(/[&<>"]/g,char => entities[char])
}

export async function exportMindMap(root:Node, layout:Layout, id:string, format:Format) {
  const wide = format === "wide"
  const canvas = document.createElement("canvas")
  const context = canvas.getContext("2d")
  if (!context) throw Error("无法创建导出画布")
  const labels = new Map<string,string[]>()
  const diagram = placeMap(root,wide ? "balanced" : layout,new Set(),(node,depth) => {
    const maxWidth = depth === 0 ? 310 : depth === 1 ? 265 : 350
    context.font = depth < 2 ? `600 ${depth ? 16 : 19}px ${font}` : `15px ${font}`
    const label = fitMindLabel(node.title,maxWidth-30,text => context.measureText(text).width)
    labels.set(node.id,label.lines)
    return {width:Math.max(74,label.width+30),height:Math.max(42,label.lines.length*23+17)}
  })
  const links = diagram.edges.map(edge => ({path:edge.path,stroke:palette[edge.branch%palette.length].line,
    weight:edge.depth === 1 ? 2.8 : 1.7}))
  const cards = diagram.entries.map(item => {
    const center = item.depth === 0
    const color = palette[Math.max(0,item.branch)%palette.length]
    const size = center ? 19 : item.depth === 1 ? 16 : 15
    const rows = labels.get(item.node.id)!
    const firstLine = item.height/2 - (rows.length-1)*leading/2
    const left = center ? item.width/2 : 14
    return {...item,center,size,rows,firstLine,left,weight:item.depth < 2 ? 600 : 400,
      fill:center ? "#193e34" : item.depth === 1 ? color.paper : "#ffffff",
      stroke:center ? "#193e34" : color.line,ink:center ? "#ffffff" : "#182822"}
  })
  const title = fileName(root.title)
  if (wide) {
    // Draw the shared layout directly so PNG export works under the site's image policy.
    canvas.width = 1920
    canvas.height = 1080
    context.fillStyle = background
    context.fillRect(0,0,canvas.width,canvas.height)
    const scale = Math.min((canvas.width-64)/diagram.width,(canvas.height-56)/diagram.height)
    context.translate((canvas.width-diagram.width*scale)/2,(canvas.height-diagram.height*scale)/2)
    context.scale(scale,scale)
    for (const link of links) {
      context.strokeStyle = link.stroke
      context.lineWidth = link.weight
      context.stroke(new Path2D(link.path))
    }
    context.lineWidth = 1
    context.textBaseline = "middle"
    for (const card of cards) {
      const {x,y,width,height} = card
      context.beginPath()
      context.moveTo(x+corner,y)
      context.arcTo(x+width,y,x+width,y+height,corner)
      context.arcTo(x+width,y+height,x,y+height,corner)
      context.arcTo(x,y+height,x,y,corner)
      context.arcTo(x,y,x+corner,y,corner)
      context.closePath()
      context.fillStyle = card.fill
      context.fill()
      context.strokeStyle = card.stroke
      context.stroke()
      context.fillStyle = card.ink
      context.font = `${card.weight} ${card.size}px ${font}`
      context.textAlign = card.center ? "center" : "left"
      card.rows.forEach((row,index) => context.fillText(row,x+card.left,y+card.firstLine+leading*index))
    }
    const png = await new Promise<Blob>((resolve,reject) =>
      canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("宽屏图片生成失败")),"image/png"),
    )
    downloadFile(png,title+"-宽屏导图.png")
    return
  }

  const svgLinks = links.map(link =>
    `<path d="${link.path}" fill="none" stroke="${link.stroke}" stroke-width="${link.weight}"/>`,
  ).join("")
  const svgNodes = cards.map(item => {
    const text = item.rows.map((line,index) =>
      `<tspan x="${item.left}" y="${item.firstLine+leading*index}">${xml(line)}</tspan>`,
    ).join("")
    const comment = [item.node.title,item.node.note?.text].filter(Boolean).join("\n")
    const card = `<g transform="translate(${item.x} ${item.y})"><title>${xml(comment)}</title><rect width="${item.width}" height="${item.height}" rx="${corner}" fill="${item.fill}" stroke="${item.stroke}"/><text fill="${item.ink}" font-size="${item.size}" font-weight="${item.weight}" text-anchor="${item.center ? "middle" : "start"}" dominant-baseline="central">${text}</text></g>`
    const timestamp = item.node.note?.evidence[0]?.start_ms
    return timestamp !== undefined
      ? `<a href="${xml(archiveLink(id,timestamp))}" target="_blank" rel="noopener">${card}</a>`
      : card
  }).join("")
  const {width,height} = diagram
  const markup = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${xml(root.title)}" font-family="${font}"><rect width="100%" height="100%" fill="${background}"/>${svgLinks}${svgNodes}</svg>`
  downloadFile(new Blob([markup],{type:"image/svg+xml;charset=utf-8"}),title+"-完整导图.svg")
}
