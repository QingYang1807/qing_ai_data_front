export const sharePlatforms = "小红书、抖音、快手、X 或 YouTube"

export function NoteOptions({source,checked=false,disabled=false}:{
  source:string; checked?:boolean; disabled?:boolean
}) {
  const link = source.match(/(?:https?:\/\/(?:www\.)?xhslink|https:\/\/(?:(?:www|m)\.)?xiaohongshu)\.com(?::443)?\/[^\s<>「」【】。，、；！？]+/i)
  if (!link) return null
  // Replacing a link must not carry consent over to an unrelated note.
  return <label key={link[0]} className="note-options">
    <input type="checkbox" name="include_comments" disabled={disabled} defaultChecked={checked}/>
    <span>同时保存公开评论</span>
    <small>仅限小红书分享页可见的评论和回复</small>
  </label>
}

export function commentPreference(form:HTMLFormElement) {
  const input = form.elements.namedItem("include_comments")
  return input instanceof HTMLInputElement ? input.checked : undefined
}
