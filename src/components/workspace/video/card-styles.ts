export const cardStyles = `.card-document {--document-ink:#202926;--document-muted:#52605a;--document-accent:#236147;--document-line:#dfe6e2;--document-paper:#fff;margin:0;padding:clamp(14px,5vw,48px);background:#f4f6f5;color:var(--document-ink);font:16px/1.7 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
.card-document * {box-sizing:border-box}
.card-document main {max-width:740px;margin:auto;padding:clamp(20px,6vw,48px);border:1px solid var(--document-line);border-top:3px solid var(--document-accent);background:var(--document-paper);overflow-wrap:anywhere}
.card-document h1,.card-document h2,.card-document p,.card-document figure,.card-document blockquote {margin:0}
.card-document h1 {margin:7px 0 14px;font-size:clamp(1.45rem,4.5vw,2.3rem);font-weight:710;line-height:1.29;letter-spacing:-.023em}
.card-document h2 {font-size:1.1rem;line-height:1.4;margin-bottom:4px}
.card-document a {color:var(--document-accent);text-underline-offset:3px}
.card-document a:focus-visible {outline:2px solid var(--document-accent);outline-offset:3px}
.card-document .document-lead {font-size:1.14rem;white-space:pre-wrap}
.card-document .document-context {margin-top:12px;color:var(--document-muted)}
.card-document .document-text {white-space:pre-wrap}
.card-document .document-eyebrow,.card-document figcaption,.card-document .document-quote-time {font-size:.85rem;color:var(--document-accent);font-weight:650}
.card-document .document-section,.card-document .document-sources,.card-document footer {border-top:1px solid var(--document-line);padding-top:14px;margin-top:16px}
.card-document figure {margin-top:19px}
.card-document img {display:block;max-width:100%;max-height:25rem;width:auto;height:auto}
.card-document figcaption {margin-top:5px}
.card-document ol {list-style:none;padding:0;margin:0}
.card-document li+li {margin-top:10px}
.card-document footer {font-size:.85rem;color:var(--document-muted)}
.card-document footer p+p {margin-top:3px}
@media (prefers-color-scheme:dark) {
  .card-document {color-scheme:dark;--document-ink:#edf1ee;--document-muted:#b5c0b9;--document-accent:#a2d8b5;--document-line:#3a443f;--document-paper:#1a211d;background:#121614}
}
@media print {
  .card-document {padding:0;--document-ink:#202926;--document-muted:#52605a;--document-accent:#236147;--document-line:#dfe6e2;--document-paper:#fff;background:#fff}
  .card-document main {max-width:none;padding:0;border:0;print-color-adjust:exact}
  .card-document .document-section,.card-document blockquote {break-inside:avoid}
}
`
