// A report is a draft over one authorized version. Drafts never leave this view.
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

export function mountMaterial(root, { detail, onDirty }) {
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
  const panel = node('section', 'material', tools, paper)
  let dirty = false, saved = null
  function update() {
    const changed = original.title !== title.value || original.body !== body.value
    if (changed !== dirty) {
      dirty = changed
      onDirty?.(dirty)
    }
    state.textContent = dirty ? '本页草稿' : '同步原版'
    stats.textContent = dataset ? `${rows.length} 行 · ${columns.length} 列` :
      Array.from(body.value.replace(/\s/g, '')).length.toLocaleString('zh-CN') + ' 个非空白字符'
    undo.hidden = !dirty && !saved
    undo.textContent = saved ? '撤销还原' : '还原本版'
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
  panel.append(node('p', 'note', '草稿只在当前页面中编辑，关闭、切到后台或失去授权会清除。源文件保持不变。'))
  root.replaceChildren(panel)
  update()
  mode(false)
  return () => {
    events.abort()
    title.value = body.value = ''
    original.title = original.body = ''
    saved = null
    content.replaceChildren()
    panel.replaceChildren()
    panel.remove()
  }
}
