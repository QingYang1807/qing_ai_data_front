function el(tag, name, ...children) {
  const node = document.createElement(tag)
  if (name) node.className = 'slides-' + name
  node.append(...children)
  return node
}

function button(label, action, signal) {
  const control = el('button', '', label)
  control.type = 'button'
  control.addEventListener('click', action, { signal })
  return control
}

function field(type, label) {
  const box = el(type)
  box.autocomplete = 'off'
  box.spellcheck = false
  box.setAttribute('aria-label', label)
  return box
}

// Build table pages lazily. With a wide source, each block of rows continues on the next page.
function tablePages({ name, rows, columns }) {
  const blocks = Math.max(1, Math.ceil(columns.length / 3))
  const total = 1 + Math.ceil(rows.length / 4) * blocks
  const show = value => value == null ? '（空值）' : value === '' ? '（空字符串）' : String(value)
  function get(index) {
    if (!index) return { title: name, text: `${rows.length} 行数据 · ${columns.length} 个字段` }
    const start = Math.floor((index - 1) / blocks) * 4
    const column = ((index - 1) % blocks) * 3
    const fields = columns.slice(column, column + 3)
    const group = rows.slice(start, start + 4)
    const title = `第 ${start + 1}–${start + group.length} 行` + (blocks > 1 ?
      ` · 第 ${column + 1}–${column + fields.length} 列` : '')
    const text = group.map(row => fields.map((label, i) =>
      label + '：' + show(row[column + i]).replace(/\r?\n/g, ' ')).join(' · ')).join('\n')
    return { title, text }
  }
  return { total, get }
}

function documentPages({ name, text }) {
  const pages = [{ title: name, text: '文档简报' }]
  let heading = '内容提要', lines = [], length = 0, section = 0
  function finish() {
    if (!lines.length) return
    section++
    pages.push({ title: heading + (section > 1 ? ` · ${section}` : ''), text: lines.join('\n') })
    lines = []
    length = 0
  }
  let hasHeading = false
  for (const raw of text.split(/[\r\n]+/)) {
    const line = raw.trim()
    if (!line) continue
    const header = /^#{1,6}\s+(.+)/u.exec(line)
    if (header) {
      finish()
      if (hasHeading && !section) pages.push({ title: heading, text: '' })
      heading = header[1]
      hasHeading = true
      section = 0
      continue
    }
    const chars = Array.from(line)
    let from = 0
    while (from < chars.length) {
      // Prefer sentence breaks and never split UTF-16 surrogate pairs.
      let end = Math.min(from + 120, chars.length)
      if (end < chars.length) {
        for (let k = end; k > from + 65; k--) {
          if (/[。？！；,.?!\s]/u.test(chars[k - 1])) { end = k; break }
        }
      }
      if (length + end - from > 205 || lines.length === 4) finish()
      lines.push(chars.slice(from, end).join(''))
      length += end - from
      from = end
    }
  }
  finish()
  if (hasHeading && !section) pages.push({ title: heading, text: '' })
  pages[0].text = `文档简报 · ${pages.length - 1} 页正文`
  return { total: pages.length, get: index => pages[index] }
}

function pageContent(index, data, kind) {
  const label = index ? (kind === 'dataset' ? '表格摘录' : '文档摘录') : 'DataOps  /  ' + (kind === 'dataset' ? '数据集' : '文档')
  const article = el('article', index ? 'body' : 'cover')
  article.append(el('div', 'eyebrow', label), el('h2', '', data.title || '未命名页面'))
  const lines = data.text.split(/\r?\n/).filter(line => line.trim())
  if (index) article.append(el('ul', '', ...lines.map(line => el('li', '', line))))
  else article.append(el('p', '', data.text))
  return article
}

export function mountMaterial(root, { detail, onDirty }) {
  const events = new AbortController()
  const { signal } = events
  const pages = detail.kind === 'dataset' ? tablePages(detail) : documentPages(detail)
  const drafts = new Map()
  let index = 0
  const stage = el('div', 'stage')
  stage.setAttribute('aria-label', '幻灯片预览')
  stage.tabIndex = 0
  const title = field('input', '本页标题')
  const text = field('textarea', '本页要点')
  const previous = button('上一页', () => show(index - 1), signal)
  const next = button('下一页', () => show(index + 1), signal)
  const counter = el('span', 'page')
  counter.setAttribute('role', 'status')
  const home = button('封面', () => show(0), signal)
  const play = button('放映', start, signal)
  const stop = button('结束放映', exit, signal)
  const jump = field('input', '转到页码')
  jump.type = 'number'
  jump.min = 1
  jump.max = pages.total
  jump.addEventListener('change', () => {
    const current = Number(jump.value)
    if (Number.isInteger(current) && current > 0 && current <= pages.total) show(current - 1)
    else jump.value = index + 1
  }, { signal })
  const restore = button('还原本页', () => {
    drafts.delete(index)
    onDirty?.(drafts.size > 0)
    show(index)
  }, signal)
  const nav = el('div', 'nav', previous, counter, next)
  const player = el('div', 'player', stage, nav)
  const modal = el('dialog', 'modal')
  modal.setAttribute('aria-label', '幻灯片放映')
  const tip = el('p', 'note', '修改只保留在本页。关闭、切到后台或失去授权会清除草稿。')
  const editor = el('section', 'editor', el('div', 'ed-head', el('strong', '', '编辑当前页'), restore),
    el('label', '', '本页标题', title), el('label', '', '本页要点', text), tip)
  const layout = el('div', 'layout', player, editor)
  const bar = el('div', 'bar', home, el('label', '', '转到', jump, '页'), play)
  const panel = el('section', 'material', bar, layout, modal)
  root.replaceChildren(panel)
  function render(data) {
    stage.replaceChildren(pageContent(index, data, detail.kind))
    restore.disabled = !drafts.has(index)
    counter.textContent = `${index + 1} / ${pages.total}`
  }
  function show(n) {
    if (n < 0 || n >= pages.total) return
    index = n
    const data = drafts.get(index) ?? pages.get(index)
    title.value = data.title
    text.value = data.text
    jump.value = index + 1
    previous.disabled = !index
    home.disabled = !index
    next.disabled = index === pages.total - 1
    render(data)
    stage.scrollTop = 0
  }
  function edit() {
    const data = { title: title.value, text: text.value }
    const original = pages.get(index)
    if (original.title === data.title && original.text === data.text) drafts.delete(index)
    else drafts.set(index, data)
    onDirty?.(drafts.size > 0)
    render(data)
  }
  function start() {
    if (modal.open) return
    modal.append(player, stop)
    modal.showModal()
    stage.focus()
  }
  function exit() {
    if (!modal.open) return
    modal.close()
    layout.prepend(player)
    stop.remove()
    play.focus()
  }
  function navigate(event) {
    if (event.target !== stage && !modal.open) return
    const destinations = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: pages.total - 1 }
    if (!Object.hasOwn(destinations, event.key)) return
    event.stopPropagation()
    event.preventDefault()
    show(destinations[event.key])
  }
  panel.addEventListener('keydown', navigate, { signal })
  modal.addEventListener('cancel', event => { event.preventDefault(); exit() }, { signal })
  title.addEventListener('input', edit, { signal })
  text.addEventListener('input', edit, { signal })
  show(0)
  return () => {
    events.abort()
    if (modal.open) modal.close()
    drafts.clear()
    title.value = text.value = ''
    stage.replaceChildren()
    panel.replaceChildren()
    panel.remove()
  }
}
