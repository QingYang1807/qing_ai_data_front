// Only the currently authorized projection is queried. No model or browser storage is involved.
const integer = new Intl.NumberFormat('zh-CN')
const amount = new Intl.NumberFormat('zh-CN', { maximumSignificantDigits: 12 })
const labels = { count: '行数', sum: '求和', avg: '平均值', max: '最大值', min: '最小值' }
const show = value => value == null ? '（空值）' : value === '' ? '（空字符串）' : String(value)

function element(tag, className, ...children) {
  const node = document.createElement(tag)
  if (className) node.className = 'bi-' + className
  node.append(...children)
  return node
}

function input(name, hint) {
  const node = element('input')
  node.type = 'search'
  node.autocomplete = 'off'
  node.spellcheck = false
  node.maxLength = 200
  node.placeholder = hint
  node.setAttribute('aria-label', name)
  return node
}

function select(name, options) {
  const node = element('select')
  node.setAttribute('aria-label', name)
  for (const [value, text] of options) node.add(new Option(text, value))
  return node
}

function button(text, action, signal) {
  const node = element('button', '', text)
  node.type = 'button'
  node.addEventListener('click', action, { signal })
  return node
}

function paging(page, pages, move, signal) {
  const prev = button('上一页', () => move(page - 1), signal)
  const next = button('下一页', () => move(page + 1), signal)
  prev.disabled = !page
  next.disabled = page + 1 >= pages
  return element('div', 'paging', prev, `${page + 1} / ${pages}`, next)
}

// Do not coerce booleans, blank cells, large integer identifiers or hexadecimal strings to numbers.
function numeric(value) {
  if (typeof value === 'string') {
    const raw = value.trim()
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(raw)) return null
    value = Number(raw)
  }
  return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value)) ? value : null
}

function measure(bucket, mode) {
  if (mode === 'count') return bucket.count
  if (!bucket.n) return null
  const value = mode === 'avg' ? bucket.sum / bucket.n : bucket[mode]
  return Number.isFinite(value) ? value : null
}

function aggregate(rows, group, field, mode) {
  const groups = new Map()
  let skipped = 0
  for (const row of rows) {
    const key = row[group]
    if (!groups.has(key)) groups.set(key, { key, count: 0, n: 0, sum: 0, max: -Infinity, min: Infinity })
    const item = groups.get(key)
    item.count++
    if (mode === 'count') continue
    const value = numeric(row[field])
    if (value == null) { skipped++; continue }
    item.n++
    item.sum += value
    item.max = Math.max(item.max, value)
    item.min = Math.min(item.min, value)
  }
  const data = Array.from(groups.values(), item => ({ ...item, value: measure(item, mode) }))
  return { data, skipped }
}

function rowTable(columns, rows) {
  const wrap = element('div', 'table')
  wrap.tabIndex = 0
  wrap.setAttribute('aria-label', '已授权的数据明细')
  const header = element('tr', '', ...columns.map(key => element('th', '', key)))
  const body = element('tbody')
  for (const row of rows) body.append(element('tr', '', ...row.map(v => element('td', '', show(v)))))
  wrap.append(element('table', '', element('thead', '', header), body))
  return wrap
}

function dataset(panel, { columns, rows }, signal) {
  if (!columns.length) { panel.append(element('p', 'result', '暂无可分析字段。')); return }
  const fields = columns.map((name, i) => [String(i), name])
  const group = select('分组字段', fields)
  const mode = select('计算方式', Object.entries(labels))
  const metric = select('数值字段', fields)
  const numericIndex = columns.findIndex((_, i) => rows.some(row => numeric(row[i]) != null))
  const dimension = columns.findIndex((_, i) => rows.some(row => row[i] != null && numeric(row[i]) == null))
  group.selectedIndex = Math.max(0, dimension)
  metric.selectedIndex = Math.max(0, numericIndex)
  const sort = select('排序', [['desc', '数值从高到低'], ['asc', '数值从低到高'], ['name', '按分组名']])
  const scope = select('筛选字段', [['all', '所有字段'], ...fields])
  const search = input('筛选数据', '按单元格内容筛选')
  const chart = button('图表', () => { drill = undefined; table = false; draw() }, signal)
  const raw = button('数据明细', () => { drill = undefined; table = true; draw() }, signal)
  const result = element('p', 'result')
  result.setAttribute('role', 'status')
  const content = element('div', 'data')
  const field = (text, control) => element('label', '', text, control)
  panel.append(
    element('div', 'controls', field('分组字段', group), field('计算方式', mode),
      field('数值字段', metric), field('排序', sort)),
    element('div', 'search', scope, search),
    element('div', 'top', result, element('div', 'switch', chart, raw)),
    content,
  )
  let table = false, drill
  function draw() {
    metric.disabled = mode.value === 'count'
    sort.disabled = table
    chart.setAttribute('aria-pressed', String(!table))
    raw.setAttribute('aria-pressed', String(table))
    const query = search.value.toLocaleLowerCase()
    const matches = cell => cell != null && String(cell).toLocaleLowerCase().includes(query)
    const selected = query ? rows.filter(row => scope.value === 'all' ? row.some(matches) : matches(row[+scope.value])) : rows
    const filtered = drill === undefined ? selected : selected.filter(row => row[+group.value] === drill)
    const size = table ? 20 : 12
    const { data, skipped } = aggregate(filtered, +group.value, +metric.value, mode.value)
    const byName = (a, b) => show(a.key).localeCompare(show(b.key), 'zh-CN', { numeric: true })
    if (!table) data.sort((a, b) => {
      if (sort.value === 'name') return byName(a, b)
      if (a.value == null || b.value == null) return (a.value == null) - (b.value == null) || byName(a, b)
      return (sort.value === 'asc' ? a.value - b.value : b.value - a.value) || byName(a, b)
    })
    const count = table ? filtered.length : data.length
    const max = data.reduce((m, x) => Math.max(m, Math.abs(x.value ?? 0)), 0) || 1
    result.textContent = `${integer.format(filtered.length)} / ${integer.format(rows.length)} 行 · ${integer.format(data.length)} 组`
    function display(page) {
      content.replaceChildren()
      if (!count) { content.append(element('p', 'empty', '没有匹配的行，请调整筛选条件。')); return }
      const start = page * size
      if (table) {
        if (drill !== undefined) content.append(button('清除分组筛选 · ' + show(drill), () => { drill = undefined; draw() }, signal))
        content.append(rowTable(columns, filtered.slice(start, start + size)))
      } else {
        const measureLabel = mode.value === 'count' ? '行数' : metric.selectedOptions[0].text + ' · ' + labels[mode.value]
        content.append(element('div', 'head', element('strong', '', group.selectedOptions[0].text), element('span', '', measureLabel)))
        for (const item of data.slice(start, start + size)) {
          const bar = element('progress', item.value < 0 ? 'negative' : 'positive')
          bar.max = max
          bar.value = Math.abs(item.value ?? 0)
          bar.setAttribute('aria-hidden', 'true')
          const line = button('', () => { drill = item.key; table = true; draw() }, signal)
          line.className = 'bi-bar'
          line.append(element('span', '', show(item.key)), bar, element('b', '', item.value == null ? '—' : amount.format(item.value)))
          content.append(line)
        }
        const note = '横条长度按绝对值比较。点击分组查看明细。'
        content.append(element('p', 'note', note + (mode.value === 'count' ? '' :
          ` 已排除 ${skipped} 个空值或非数值，无法计算的组显示为 —。`)))
      }
      if (count > size) content.append(paging(page, Math.ceil(count / size), display, signal))
    }
    display(0)
  }
  for (const node of [group, mode, metric, scope, sort, search]) {
    node.addEventListener(node === search ? 'input' : 'change', () => { drill = undefined; draw() }, { signal })
  }
  draw()
}

function documentText(panel, text, signal) {
  const search = input('查找原文', '查找关键词并统计出现次数')
  const result = element('p', 'result')
  result.setAttribute('role', 'status')
  const body = element('div', 'body')
  const chunks = []
  let hits = [], index = 0, page = 0
  const prev = button('上一处', () => go(-1), signal)
  const next = button('下一处', () => go(1), signal)
  panel.append(element('div', 'find', search, prev, next), result, body)
  const chars = integer.format(Array.from(text.replace(/\s/g, '')).length)
  const lines = text.split(/\r?\n/).filter(s => s.trim()).length
  let from = 0
  while (from < text.length) {
    let to = Math.min(text.length, from + 1800)
    if (/[\udc00-\udfff]/.test(text[to])) to--
    chunks.push([from, to])
    from = to
  }
  function go(step) {
    index = (index + step + hits.length) % hits.length
    page = chunks.findIndex(([, end]) => hits[index] < end)
    display(page)
  }
  function display(i) {
    page = i
    body.replaceChildren()
    const [start, end] = chunks[i] || [0, 0]
    result.textContent = `${chars} 个非空白字符 · ${integer.format(lines)} 个非空行` + (search.value ?
      ` · ${integer.format(hits.length)} 处匹配` + (hits.length ? `（第 ${integer.format(index+1)} 处）` : '') : '')
    prev.disabled = next.disabled = hits.length < 2
    const article = element('article')
    const current = hits[index]
    if (current >= start && current < end) {
      const after = current + search.value.length
      article.append(text.slice(start, current), element('mark', '', text.slice(current, after)), text.slice(after, end))
    } else article.textContent = text.slice(start, end) || '这份文档没有可检索的正文。'
    body.append(article)
    if (chunks.length > 1) body.append(paging(i, chunks.length, display, signal))
    const mark = article.querySelector('mark')
    if (mark) article.scrollTop = Math.max(0, mark.offsetTop - article.clientHeight / 3)
  }
  search.addEventListener('input', () => {
    const literal = search.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    hits = literal ? Array.from(text.matchAll(new RegExp(literal, 'giu')), match => match.index) : []
    index = 0
    if (hits.length) go(0)
    else display(0)
  }, { signal })
  display(0)
}

// A shared source is a live view. Do not make it the active workspace dataset,
// copy it to snapshots or pass it to the private conversation or model.
export function mountLibrary(host, { items, openSource }) {
  if (!items.length) return () => {}
  const grid = document.querySelector('#root .canvas main .source-grid')
  const events = new AbortController()
  const cards = items.map(item => {
    const table = item.kind === 'dataset'
    const card = button('', () => openSource(item.id), events.signal)
    card.className = 'panel source-online'
    card.dataset.dataopsSource = item.id
    const title = element('span', '', element('b', '', item.name), element('small', '', 'DataOps'))
    title.className = 'row'
    const subtitle = element('span', '', item.workspace + ' · ' + (table ? '数据集' : '文档') +
      ' · ' + item.revision.slice(0, 8) + ' · ' + (table ? '分析数据' : '查找原文'))
    subtitle.className = 'hint'
    card.append(title, subtitle)
    return card
  })
  if (grid) {
    // React may reconcile the existing workspace list without replacing its container.
    const refresh = () => {
      if (cards.some(card => card.parentNode !== grid)) grid.append(...cards)
    }
    refresh()
    const observer = new MutationObserver(refresh)
    observer.observe(grid, {childList:true})
    return () => {
      observer.disconnect()
      events.abort()
      for (const card of cards) card.remove()
    }
  }
  const shadow = host.shadowRoot || host.attachShadow({mode:'open'})
  const css = element('link')
  css.rel = 'stylesheet'
  css.href = new URL('material.css', import.meta.url)
  const summary = element('summary', '', 'DataOps 数据集与文档 · ' + items.length)
  shadow.replaceChildren(css, element('details', 'sources', summary, element('div', 'sources-grid', ...cards)))
  return () => { events.abort(); shadow.replaceChildren() }
}

export function mountMaterial(root, { detail }) {
  const events = new AbortController()
  const panel = element('section', 'material')
  root.replaceChildren(panel)
  if (detail.kind === 'dataset') dataset(panel, detail, events.signal)
  else documentText(panel, detail.text, events.signal)
  return () => {
    events.abort()
    for (const box of panel.querySelectorAll('input')) box.value = ''
    panel.replaceChildren()
    panel.remove()
  }
}
