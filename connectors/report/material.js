// The product controls storage, access checks and removal. Never copy into browser storage.
function node(tag, name, ...children) {
  const el = document.createElement(tag)
  if (name) el.className = 'report-' + name
  el.append(...children)
  return el
}

function action(label, run, signal) {
  const button = node('button', '', label)
  button.type = 'button'
  button.addEventListener('click', run, { signal })
  return button
}

function field(tag, name, value) {
  const el = node(tag)
  el.setAttribute('aria-label', name)
  el.autocomplete = 'off'
  el.spellcheck = false
  el.value = value
  return el
}

function renderBody(parent, text) {
  // Keep external references inert, including raw HTML and Markdown links.
  const pieces = text.split(/^(?=#{1,4}\s+\S)/m)
  const fragment = document.createDocumentFragment()
  for (const section of pieces) {
    const head = /^(#{1,4})[ \t]+([^\n]+)/.exec(section)
    if (head) fragment.append(node('h' + Math.min(5, head[1].length + 2), '', head[2]))
    const body = (head ? section.slice(head[0].length).replace(/^\n/, '') : section).replace(/\n+$/, '')
    if (body) fragment.append(node('p', '', body))
  }
  parent.replaceChildren(fragment)
}

function appendix(columns, rows, insert, signal) {
  const table = node('table')
  const heading = node('tr', '', ...columns.map(key => node('th', '', key)), node('th', '', '引用'))
  const body = node('tbody')
  table.append(node('thead', '', heading), body)
  const viewport = node('div', 'table', table)
  if (columns.length <= 6) viewport.classList.add('report-short')
  viewport.tabIndex = 0
  viewport.setAttribute('aria-label', '报告数据表')
  const status = node('span')
  const previous = action('上一页', () => show(page - 1), signal)
  const next = action('下一页', () => show(page + 1), signal)
  const controls = node('div', 'pages', previous, status, next)
  const source = node('section', 'source',
    node('h3', '', '数据附表'), node('p', 'note', '点击“引用这行”，将已授权字段插入正文。'),
    viewport, controls,
  )
  const size = 10
  let page = 0
  const format = value => value == null ? '（空值）' : value === '' ? '（空字符串）' : String(value)
  function show(i) {
    page = i
    body.replaceChildren()
    const start = page * size
    for (const row of rows.slice(start, start + size)) {
      const cells = row.map((value, index) => {
        const cell = node('td', '', format(value))
        cell.dataset.label = columns[index]
        return cell
      })
      const quote = action('引用这行', () => {
        insert(columns.map((header, j) => header + '：' + format(row[j])).join('，'))
      }, signal)
      body.append(node('tr', '', ...cells, node('td', '', quote)))
    }
    previous.disabled = !i
    next.disabled = start + size >= rows.length
    controls.hidden = rows.length <= size
    status.textContent = `${start + 1}–${Math.min(start + size, rows.length)} / ${rows.length} 行`
    viewport.scrollTop = 0
  }
  show(0)
  return source
}

export function mountLibrary(host, { drafts, open }) {
  const root = host.shadowRoot || host.attachShadow({mode: 'open'})
  root.replaceChildren()
  if (!drafts.length) return () => {}
  const events = new AbortController()
  const style = node('link')
  style.rel = 'stylesheet'
  style.href = new URL('./material.css', import.meta.url)
  const heading = node('h2')
  const rows = node('div', 'entries')
  const section = node('section', 'library', heading, rows)
  const params = new URLSearchParams(location.search)
  const search = document.querySelector('#filters #query')
  const date = new Intl.DateTimeFormat('zh-CN', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
  const byTitle = params.get('sort') === 'title'
  const ordered = [...drafts].sort((a,b) =>
    byTitle ? a.title.localeCompare(b.title,'zh-CN') : b.updated - a.updated)
  if (document.querySelector('#content .report-list')) rows.classList.add('report-rows')
  function filter() {
    const term = (search?.value ?? params.get('q') ?? '').trim().toLocaleLowerCase()
    const matches = ordered.filter(d => d.title.toLocaleLowerCase().includes(term))
    section.hidden = !matches.length
    heading.textContent = 'DataOps 文稿 · ' + matches.length
    rows.replaceChildren(...matches.map(item => {
      const entry = node('button', 'entry',
        node('span', 'entry-name', item.title),
        node('span', 'entry-time', `第 ${item.version} 版 · ${date.format(item.updated * 1000)} 保存`),
        node('span', 'entry-action', '继续编辑'),
      )
      entry.type = 'button'
      entry.dataset.id = item.id
      return entry
    }))
  }
  rows.addEventListener('click', event => {
    const entry = event.target.closest('button')
    if (entry) open(entry.dataset.id)
  }, { signal: events.signal })
  search?.addEventListener('input', filter, { signal: events.signal })
  filter()
  root.append(style, section)
  return () => {
    events.abort()
    rows.replaceChildren()
    section.remove()
    style.remove()
  }
}

// Preserve the source as a live reference wherever it remains intact. A complete
// rewrite stays separate from the current source so it can never be silently lost.
function serialize(original, title, body) {
  const payload = { linkedTitle: title === original.title }
  if (body !== original.body) {
    const offset = body.indexOf(original.body)
    if (offset < 0 || !original.body) payload.body = body
    else {
      payload.before = body.slice(0, offset)
      payload.after = body.slice(offset + original.body.length)
    }
  }
  return {title, payload}
}

export function mountMaterial(root, { detail, onDirty, draft = null, save }) {
  const events = new AbortController()
  const { signal } = events
  const dataset = detail.kind === 'dataset'
  const rows = detail.rows || []
  const columns = detail.columns || []
  const title = field('input', '报告标题', detail.name)
  const initial = dataset
    ? `这份报告基于 ${detail.name}。本版包含 ${rows.length} 行、${columns.length} 个授权字段。` +
      '\n\n## 字段范围\n' + columns.join('、') +
      (rows.length ? '\n\n## 样本摘录\n' + columns.map((name, i) => name + '：' + (rows[0][i] ?? '（空值）')).join('，') : '')
    : detail.text
  const body = field('textarea', '报告正文', initial)
  const original = { title: title.value, body: body.value }
  if (draft) {
    const value = draft.payload
    if (!value.linkedTitle) title.value = draft.title
    body.value = value.body ?? ((value.before ?? '') + original.body + (value.after ?? ''))
  }
  let baseline = {title: title.value, body: body.value}
  const editor = node('div', 'editor', node('label', '', '报告标题', title), node('label', '', '报告正文', body))
  const article = node('article', 'preview')
  const head = node('h2')
  const content = node('div', 'body')
  article.append(head, content)
  const open = action('编辑', () => { mode(true); body.focus({ preventScroll: true }) }, signal)
  const preview = action('预览', () => mode(false), signal)
  const state = node('span', 'state')
  state.setAttribute('role', 'status')
  const stats = node('span', 'stats')
  const undo = action('还原本版', () => {
    if (saved) {
      title.value = saved.title
      body.value = saved.body
      saved = null
    } else {
      saved = { title: title.value, body: body.value }
      title.value = original.title
      body.value = original.body
    }
    update()
    mode(!editor.hidden)
  }, signal)
  const tools = node('div', 'tools', node('div', 'tabs', preview, open), stats, undo)
  const paper = node('div', 'paper', node('div', 'flag', dataset ? '数据报告' : '文档报告', state), editor, article)
  const result = node('p', 'result')
  result.setAttribute('role', 'status')
  const change = node('aside', 'change')
  const panel = node('section', 'material', tools, result, change, paper)
  const store = action('', persist, signal)
  if (save) {
    store.className = 'report-save'
    tools.append(store)
  }
  let dirty = false, saved = null, pending = false
  function describeSource() {
    change.replaceChildren()
    const revised = draft && draft.revision !== detail.revision
    const custom = draft && draft.payload.body != null
    change.hidden = !revised && !custom
    if (revised) {
      const caption = `来源已更新 · ${draft.revision.slice(0,8)} → ${detail.revision.slice(0,8)}`
      const info = custom ? '保留了手工改写的正文，请对照最新来源。' : '已同步最新内容，保留了你的修改。'
      change.append(node('strong', '', caption), node('p', '', info))
    }
    if (custom) {
      const compare = node('details', '',
        node('summary', '', '查看最新来源 · ' + detail.name), node('div', 'original', original.body))
      change.append(compare)
    }
  }
  function update(message = '') {
    const changed = baseline.title !== title.value || baseline.body !== body.value
    if (changed !== dirty) {
      dirty = changed
      onDirty?.(dirty)
    }
    result.textContent = message
    state.textContent = dirty ? '本页草稿' : draft ? '报告库 · 第 ' + draft.version + ' 版' : '同步原版'
    store.textContent = draft ? '保存修改' : '保存到报告库'
    store.disabled = pending || Boolean(draft && !dirty && draft.revision === detail.revision)
    stats.textContent = dataset ? `${rows.length} 行 · ${columns.length} 列` :
      Array.from(body.value.replace(/\s/g, '')).length.toLocaleString('zh-CN') + ' 个非空白字符'
    undo.hidden = !saved && original.title === title.value && original.body === body.value
    undo.textContent = saved ? '撤销还原' : '还原本版'
  }
  async function persist() {
    if (!save || pending || signal.aborted) return
    const name = title.value.trim()
    if (!name || Array.from(name).length > 160) {
      result.textContent = '请输入 1 至 160 个字符的报告标题。'
      mode(true)
      title.focus()
      return
    }
    const text = body.value
    const changeSet = serialize(original, name, text)
    if (new TextEncoder().encode(JSON.stringify(changeSet.payload)).length > 1500000) {
      result.textContent = '修改内容超过 1.5 MB，请精简后再保存。'
      return
    }
    pending = true
    store.disabled = true
    result.textContent = '正在保存…'
    try {
      const next = await save(changeSet)
      if (signal.aborted) return
      draft = next
      baseline = {title: name, body: text}
      if (title.value.trim() === name) title.value = name
      describeSource()
      pending = false
      update('已保存到报告库。')
      if (dirty) result.textContent = '上一版已保存。还有新修改，请再次保存。'
    } catch (error) {
      if (signal.aborted) return
      pending = false
      update(error.message === '409'
        ? '版本冲突。请重新打开报告库中的最新版本，再合并修改。'
        : '保存失败。请检查连接和授权后重试。')
    }
  }
  function mode(editing) {
    open.setAttribute('aria-pressed', String(editing))
    preview.setAttribute('aria-pressed', String(!editing))
    editor.hidden = !editing
    article.hidden = editing
    if (!editing) {
      head.textContent = title.value || '未命名报告'
      renderBody(content, body.value)
    } else {
      content.replaceChildren()
      head.textContent = ''
    }
  }
  for (const box of [body, title]) {
    box.addEventListener('input', () => { saved = null; update() }, { signal })
  }
  function insert(quote) {
    const old = body.value
    const start = editor.hidden ? old.length : body.selectionStart
    const end = editor.hidden ? old.length : body.selectionEnd
    mode(true)
    saved = null
    const addition = (start ? '\n\n' : '') + quote + (end < old.length ? '\n' : '')
    body.setRangeText(addition, start, end, 'end')
    body.focus()
    update()
  }
  if (dataset && rows.length) paper.append(appendix(columns, rows, insert, signal))
  panel.append(node('p', 'note', save
    ? '保存在报告库的个人文稿随来源授权管理。撤权会清除文稿，离开页面前请保存修改。'
    : '草稿只在当前页面中编辑，关闭、切到后台或失去授权会清除。源文件保持不变。'))
  root.replaceChildren(panel)
  describeSource()
  update()
  mode(Boolean(draft))
  return () => {
    events.abort()
    title.value = body.value = ''
    original.title = original.body = ''
    draft = baseline = null
    saved = null
    content.replaceChildren()
    panel.replaceChildren()
    panel.remove()
  }
}
