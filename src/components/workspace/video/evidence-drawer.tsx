import { useId, useLayoutEffect, useRef, useState } from "react"
import type { SourceEvidence } from "./knowledge-v2"
import { time } from "./insights"
import "./evidence-drawer.css"

type Props = {
  evidence:SourceEvidence[]
  onClose:()=>void
  onSeek:(milliseconds:number)=>void
  onTranscript:(segmentId:string)=>void
  frameUrl?:(source:SourceEvidence)=>string | undefined
}

export function EvidenceDrawer({evidence,onClose,onSeek,onTranscript,frameUrl}:Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  const [frames,setFrames] = useState<Record<string,boolean>>({})
  const sources = Array.from(new Map(evidence.map(source => [source.segment_id,source])).values())

  useLayoutEffect(() => {
    const active = dialog.current
    if (!active) return
    if (!active.open) active.showModal()
    return () => {if (active.open) active.close()}
  },[])

  function close() {
    dialog.current?.close()
    onClose()
  }

  return <dialog ref={dialog} className="evidence-drawer" aria-labelledby={title}
    onCancel={event => {event.preventDefault();close()}}>
    <div className="evidence-drawer-heading">
      <div>
        <h2 id={title}>原文依据</h2>
        {sources.length > 0 && <p>{sources.length} 段逐字稿</p>}
      </div>
      <button type="button" className="evidence-close" autoFocus onClick={close} aria-label="关闭原文依据">×</button>
    </div>
    {sources.length > 0 ? <ol className="evidence-drawer-list">{sources.map(source => {
      const start = source.start_ms
      const frame = frameUrl?.(source)
      const timestamp = start !== null && Number.isFinite(start) && start >= 0 ? time(start/1000) : null
      return <li className="evidence-drawer-source" key={source.segment_id}>
        <div className="evidence-drawer-meta">
          {timestamp !== null && start !== null ?
            <button type="button" className="evidence-play" onClick={() => {
              dialog.current?.close()
              onSeek(start)
            }}>
              <span className="evidence-play-icon" aria-hidden="true"/>
              <span><time>{timestamp}</time> 播放</span>
            </button> : <span className="evidence-timestamp-missing">暂无时间戳</span>}
          {source.speaker && <span className="evidence-speaker">{source.speaker}</span>}
        </div>
        <blockquote dir="auto">{source.original_text}</blockquote>
        <div className="evidence-drawer-actions">
          <button type="button" onClick={() => {
            dialog.current?.close()
            onTranscript(source.segment_id)
          }}>在逐字稿查看<span aria-hidden="true"> ↗</span></button>
          {frame && <button type="button" aria-expanded={!!frames[source.segment_id]}
            onClick={() => setFrames(previous => ({...previous,[source.segment_id]:!previous[source.segment_id]}))}>
            {frames[source.segment_id] ? "收起画面" : "查看画面"}
          </button>}
        </div>
        {frame && frames[source.segment_id] && <SourceFrame src={frame}/>}
      </li>
    })}</ol> : <p className="evidence-drawer-empty">暂无可查看的原文片段。</p>}
  </dialog>
}

function SourceFrame({src}:{src:string}) {
  const [failed,setFailed] = useState(false)
  return failed ? <p className="evidence-drawer-frame-status" role="status">画面暂时无法加载。</p> :
    // eslint-disable-next-line @next/next/no-img-element -- Session-protected media and local previews must load directly in the browser.
    <img className="evidence-drawer-frame" src={src} loading="lazy" alt="原视频关键画面" onError={() => setFailed(true)}/>
}
