import { createContext, useContext, useMemo } from "react"
import type { ReactNode } from "react"
import { time } from "./timestamps"
import "./evidence-excerpt.css"

type Cue = {segment_id:string; start_ms:number|null; end_ms?:number|null; original_text:string; speaker?:string|null}
type Segment = Omit<Cue,"original_text"> & {text:string}
const context = createContext<{cues:Cue[]; index:Map<string,number>;canPlay:boolean} | null>(null)

export function EvidenceTranscript({segments,duration,children,canPlay}:{segments?:Segment[];duration:number;children:ReactNode;canPlay:boolean}) {
  const value = useMemo(() => ({
    cues:(segments ?? []).map(cue => {
      const timed = at(cue.start_ms) && at(cue.end_ms) && cue.start_ms<cue.end_ms &&
        (!(duration>0) || cue.end_ms<=Math.round(duration*1000))
      return {...cue,original_text:cue.text,start_ms:timed ? cue.start_ms : null,end_ms:timed ? cue.end_ms : null}
    }),
    index:new Map((segments ?? []).map((cue,index) => [cue.segment_id,index])),
    canPlay,
  }),[segments,duration,canPlay])
  return <context.Provider value={value}>{children}</context.Provider>
}

export function EvidenceExcerpt({refs,onPlay,limit=2}:{refs:readonly Cue[];onPlay:(ms:number)=>void;limit?:number}) {
  const transcript = useContext(context)
  if (!refs.length) return null
  const cited = new Set(refs.map(ref => ref.segment_id))
  const shown = new Set<string>()
  const excerpts:Cue[][] = []
  const sorted = [...refs].sort((a,b) => (a.start_ms ?? Infinity)-(b.start_ms ?? Infinity))
  for (const ref of sorted) {
    if (shown.has(ref.segment_id)) continue
    const index = transcript?.index.get(ref.segment_id)
    const cues = transcript?.cues ?? []
    let passage = index === undefined ? [ref] : [cues[index]]
    if (index !== undefined && at(cues[index].start_ms)) {
      let first = index
      let last = index
      while (first > Math.max(0,index-2) && !shown.has(cues[first-1].segment_id) && connected(cues[first-1],cues[first])) first--
      while (last < Math.min(cues.length-1,index+4) && connected(cues[last],cues[last+1])) last++
      passage = cues.slice(first,last+1)
    }
    for (const cue of passage) shown.add(cue.segment_id)
    excerpts.push(passage)
    if (excerpts.length >= limit) break
  }
  return <div className="evidence-excerpts" aria-label="片中原话">
    {excerpts.map(passage => {
      const first = passage[0]
      const start = first.start_ms
      const end = passage.at(-1)?.end_ms
      return <figure className="evidence-excerpt" key={first.segment_id}>
        <figcaption><span>片中原话{first.speaker ? ` · ${first.speaker}` : ""}</span>
          {at(start) && <button type="button" onClick={() => onPlay(start)} aria-label={transcript?.canPlay===false ? `查看 ${time(start/1000)} 的逐字稿` : `从 ${time(start/1000)} 播放原片`}>
            {transcript?.canPlay===false ? "查看 " : "▶ "}<time>{time(start/1000)}{at(end) && time(end/1000)!==time(start/1000) ? `–${time(end/1000)}` : ""}</time>
          </button>}
        </figcaption>
        <blockquote dir="auto">{passage.map((cue,index) => {
          const space = index > 0 && /[a-z\d]$/i.test(passage[index-1].original_text) && /^[a-z\d]/i.test(cue.original_text) ? " " : ""
          return <span key={cue.segment_id}>{space}{cited.has(cue.segment_id) ? <mark>{cue.original_text}</mark> : cue.original_text}</span>
        })}</blockquote>
      </figure>
    })}
  </div>
}

function at(ms:number|null|undefined):ms is number {
  return typeof ms==="number" && Number.isFinite(ms) && ms>=0
}

function connected(left:Cue, right:Cue) {
  return at(left.start_ms) && at(left.end_ms) && at(right.start_ms) && at(right.end_ms) &&
    left.speaker===right.speaker && right.start_ms>=left.start_ms && right.start_ms-left.end_ms<=2000 && right.end_ms-left.start_ms<=18000
}
