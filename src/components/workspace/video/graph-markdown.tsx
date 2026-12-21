import Markdown from "react-markdown"
import remarkGfm from "remark-gfm"

export default function GraphMarkdown({markdown}:{markdown:string}) {
  return <div className="knowledge-graph-markdown"><Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
    a:({href,children}) => /^https?:\/\//i.test(href ?? "") ?
      <a href={href} target="_blank" rel="noreferrer noopener">{children}</a> : <span>{children}</span>,
    img:({alt}) => alt ? <span>{alt}</span> : null,
    table:({children}) => <div className="knowledge-graph-table" tabIndex={0}><table>{children}</table></div>,
  }}>{markdown}</Markdown></div>
}
