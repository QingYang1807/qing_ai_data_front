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

// Studio rebuilds #results when its own filters change. Keep its cards and handlers intact.
export function mountLibrary(host, { drafts, open }) {
  if (!drafts.length) return () => {}
  const results = document.querySelector('#app #results')
  const search = document.querySelector('#app #search')
  const scope = document.querySelector('#app #scope')
  const events = new AbortController()
  const { signal } = events
  const cards = drafts.map(draft => {
    const card = button('', () => open(draft.id), signal)
    card.className = 'deckcard'
    card.dataset.dataopsDraft = draft.id
    const art = el('div')
    art.className = 'artwork soft-pastel'
    if (results) {
      const image = el('img')
      image.loading = 'lazy'
      image.alt = ''
      image.src = '/static/covers/soft-pastel.jpg'
      art.append(image)
    }
    art.append(el('strong', '', draft.title), el('span', '', 'DATAOPS'))
    art.setAttribute('aria-hidden', 'true')
    const date = new Date(draft.updated * 1000).toLocaleDateString('zh-CN')
    card.append(art, el('strong', '', draft.title), el('small', '', '个人文稿 · DataOps · ' + date))
    card.setAttribute('aria-label', '继续编辑 ' + draft.title)
    return card
  })
  if (!results) {
    const shadow = host.shadowRoot || host.attachShadow({mode:'open'})
    const css = el('link')
    css.rel = 'stylesheet'
    css.href = new URL('material.css',import.meta.url)
    shadow.replaceChildren(css, el('div', 'library', ...cards))
    return () => { events.abort(); shadow.replaceChildren() }
  }
  // Studio normally displays a second empty-state message when there are no local decks.
  // Leave existing private entries alone and restore the empty state on teardown.
  const emptyRecent = document.querySelector('#app .view-library .side-recent > p')
  const recent = el('div', 'recent')
  if (emptyRecent) {
    for (const draft of drafts.slice(0, 5)) {
      const link = button('', () => open(draft.id), signal)
      link.append(el('span', '', 'DataOps · ' + draft.title))
      recent.append(link)
    }
    emptyRecent.replaceWith(recent)
  }
  const observer = new MutationObserver(render)
  let ownGrid, placeholder
  function clear() {
    observer.disconnect()
    for (const card of cards) card.remove()
    if (ownGrid?.parentNode === results) {
      if (placeholder) ownGrid.replaceWith(placeholder)
      else ownGrid.remove()
    }
    ownGrid = placeholder = null
  }
  function render() {
    clear()
    if (signal.aborted) return
    const term = search?.value.trim().toLowerCase() || ''
    const visible = !scope?.value || scope.value === 'private'
      ? cards.filter((card, i) => drafts[i].title.toLowerCase().includes(term))
      : []
    if (visible.length) {
      let grid = results.querySelector(':scope > .deckgrid')
      if (!grid) {
        placeholder = results.querySelector(':scope > .empty')
        grid = ownGrid = el('div')
        grid.className = 'deckgrid'
        if (placeholder) placeholder.replaceWith(grid)
        else results.prepend(grid)
      }
      grid.prepend(...visible)
    }
    observer.observe(results, {childList:true})
  }
  search?.addEventListener('input', render, {signal})
  scope?.addEventListener('change', render, {signal})
  render()
  return () => {
    events.abort()
    clear()
    if (emptyRecent) recent.replaceWith(emptyRecent)
  }
}

// Store only edits. Unmodified cells, sentences and slide headings follow the authorized source.
function savedChanges(payload) {
  const changes = new Map()
  if (!Array.isArray(payload?.pages)) return changes
  for (const page of payload.pages) {
    if (!Number.isSafeInteger(page?.index) || page.index < 0) continue
    const edit = {}
    if (typeof page.title === 'string') edit.title = page.title
    if (typeof page.text === 'string') edit.text = page.text
    if (Object.keys(edit).length) changes.set(page.index, edit)
  }
  return changes
}

export function mountMaterial(root, { detail, onDirty, draft = null, save }) {
  const events = new AbortController()
  const { signal } = events
  const pages = detail.kind === 'dataset' ? tablePages(detail) : documentPages(detail)
  const changes = savedChanges(draft?.payload)
  let baseline = new Map(changes)
  const modified = new Set()
  let index = 0
  const persist = typeof save === 'function'
  const name = field('input', '文稿名称')
  name.maxLength = 160
  name.value = draft?.title || Array.from(detail.name).slice(0, 160).join('')
  let savedName = name.value
  let saving = false
  const submit = button(draft ? '保存修改' : '保存到我的文稿', store, signal)
  const status = el('span', 'save-status')
  status.setAttribute('role', 'status')
  const notice = el('p', 'sync')
  const original = el('p')
  const source = el('details', 'original', el('summary', '', '查看本页最新来源'), original)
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
    changes.delete(index)
    edited()
    show(index)
  }, signal)
  const nav = el('div', 'nav', previous, counter, next)
  const player = el('div', 'player', stage, nav)
  const modal = el('dialog', 'modal')
  modal.setAttribute('aria-label', '幻灯片放映')
  const tip = el('p', 'note', persist
    ? '保存后可在「我的文稿」继续编辑。未改写的内容自动更新，失去授权后文稿会被清除。'
    : '修改只保留在本页。关闭、切到后台或失去授权会清除草稿。')
  const editor = el('section', 'editor', el('div', 'ed-head', el('strong', '', '编辑当前页'), restore),
    el('label', '', '本页标题', title), el('label', '', '本页要点', text), tip)
  if (persist) editor.append(source)
  const layout = el('div', 'layout', player, editor)
  const bar = el('div', 'bar', home, el('label', '', '转到', jump, '页'), play)
  const panel = el('section', 'material', bar, layout, modal)
  if (persist) {
    const saveRow = el('div', 'save', el('label', '', '文稿名称', name), submit, status)
    panel.prepend(saveRow, notice)
    if (draft && draft.revision !== detail.revision) {
      const removed = Array.from(changes.keys()).filter(i => i >= pages.total).length
      notice.textContent = `来源已更新 · ${draft.revision.slice(0,8)} → ${detail.revision.slice(0,8)}。${changes.size ? '按页码保留手动修改，请对照最新来源检查。' : '已同步全部页面。'}` +
        (removed ? `另有 ${removed} 页修改已超出当前页数，不参与放映。` : '')
    }
    name.addEventListener('input', edited, {signal})
    if (draft) status.textContent = '已保存 · 第 ' + draft.version + ' 版'
  }
  root.replaceChildren(panel)
  function edited() {
    const now = changes.get(index), before = baseline.get(index)
    if (now?.title === before?.title && now?.text === before?.text) modified.delete(index)
    else modified.add(index)
    const dirty = !!modified.size || savedName !== name.value
    if (persist) status.textContent = dirty ? '修改未保存' : draft ? '已保存' : ''
    onDirty?.(dirty)
  }
  async function store() {
    if (saving || signal.aborted) return
    const heading = name.value.trim()
    if (!heading) {
      status.textContent = '未保存，请填写文稿名称。'
      name.focus()
      return
    }
    const payload = { page: index, pages: Array.from(changes, ([index, fields]) => ({ index, ...fields })) }
    if (new TextEncoder().encode(JSON.stringify(payload)).length > 1500000) {
      status.textContent = '未保存，改稿超过 1.5 MB。请精简内容。'
      return
    }
    saving = true
    submit.disabled = title.disabled = text.disabled = restore.disabled = name.disabled = true
    status.textContent = '正在保存…'
    try {
      const saved = await save({title:heading, payload})
      if (signal.aborted) return
      draft = saved
      name.value = savedName = saved.title
      baseline = new Map(changes)
      modified.clear()
      submit.textContent = '保存修改'
      notice.textContent = ''
      status.textContent = '已保存 · 第 ' + saved.version + ' 版'
      onDirty?.(false)
    } catch (error) {
      if (signal.aborted) return
      status.textContent = error.message === '409' ? '未保存，版本已变化。请重新打开最新文稿。'
        : '未保存，请核对权限或连接后重试。'
    } finally {
      saving = false
      if (!signal.aborted) {
        submit.disabled = title.disabled = text.disabled = name.disabled = false
        restore.disabled = !changes.has(index)
      }
    }
  }
  function render(data) {
    stage.replaceChildren(pageContent(index, data, detail.kind))
    restore.disabled = saving || !changes.has(index)
    counter.textContent = `${index + 1} / ${pages.total}`
  }
  function show(n) {
    if (n < 0 || n >= pages.total) return
    index = n
    const current = pages.get(index)
    const data = { ...current, ...changes.get(index) }
    if (persist) original.textContent = current.title + '\n' + current.text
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
    const current = pages.get(index)
    const fields = {}
    if (current.title !== data.title) fields.title = data.title
    if (current.text !== data.text) fields.text = data.text
    if (Object.keys(fields).length) changes.set(index, fields)
    else changes.delete(index)
    edited()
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
  const initial = draft?.payload?.page
  show(Number.isSafeInteger(initial) && initial >= 0 && initial < pages.total ? initial : 0)
  return () => {
    events.abort()
    if (modal.open) modal.close()
    changes.clear()
    baseline.clear()
    name.value = title.value = text.value = original.textContent = ''
    stage.replaceChildren()
    panel.replaceChildren()
    panel.remove()
  }
}
