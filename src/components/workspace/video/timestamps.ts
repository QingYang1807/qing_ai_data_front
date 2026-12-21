export function time(seconds:number) {
  if (!Number.isFinite(seconds)) return "–"
  const s = Math.floor(seconds)
  const m = Math.floor(s / 60)
  return (m > 59 ? Math.floor(m / 60) + ":" + String(m % 60).padStart(2,"0") : String(m).padStart(2,"0")) + ":" + String(s % 60).padStart(2,"0")
}
