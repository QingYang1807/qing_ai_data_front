// This view only operates on the active, authorized aggregate. No query or row leaves the page.
const order = (a, b) => b.source_count - a.source_count
const sum = rows => rows.reduce((n, row) => n + row.source_count, 0)
const percent = (n, total) => Number((100 * n / total).toFixed(1)) + '%'
const clean = text => text.normalize('NFKC').replace(/\s/g, '').toLowerCase()
const presets = ['哪个主题最多？', '至少 2 条的主题', '查看全部']

function aggregate(detail) {
  const { rows, total } = detail
  if (!Array.isArray(rows) || !rows.length || !Number.isSafeInteger(total) ||
      !rows.every(row => typeof row?.topic === 'string' && row.topic.trim() &&
        Number.isSafeInteger(row.source_count) && row.source_count > 0) ||
      new Set(rows.map(row => row.topic)).size !== rows.length || sum(rows) !== total) return null
  return rows.map(({ topic, source_count }) => ({ topic, source_count })).sort(order)
}

function plan(text, rows) {
  const query = clean(text).replace(/[?!。，.]+$/, '')
  if (!query) return
  if (/^(?:查看全部|全部|汇总|总计|合计|共多少条|各主题|按主题统计(?:来源数|需求数)?|(?:一共|总共|共|总计|合计)?(?:有)?(?:多少|几)(?:个主题|条(?:需求|来源)?)|(?:每个|各)主题有多少条需求|主题排名|按topic统计source_count)$/.test(query)) {
    return { title: '全部主题', rows }
  }
  const rank = query.match(/^(?:(?:哪个|哪些|什么)主题的?)?(?:需求量?|需求数|来源数|占比)?最(多|少|高|低)(?:的?主题)?(?:是哪个|是什么|有哪些|是谁)?$/)
  if (rank) {
    const descending = ['多', '高'].includes(rank[1])
    const count = rows[descending ? 0 : rows.length - 1].source_count
    return { title: descending ? '需求最多' : '需求最少', rows: rows.filter(row => row.source_count === count) }
  }
  const top = query.match(/^(?:排名)?(?:前|top)([1-9]\d?|[一二三四五六七八九十])(?:个主题|个|名)?(?:有多少条)?$/)
  if (top) {
    const n = Number(top[1]) || '一二三四五六七八九十'.indexOf(top[1]) + 1
    const matches = rows.filter(row => row.source_count >= rows[Math.min(n, rows.length) - 1].source_count)
    return { title: `前 ${n} 个主题` + (matches.length > n ? '（含并列）' : ''), rows: matches }
  }
  const threshold = query.match(/^(?:哪些主题|需求数|来源数)?(至少|不低于|超过|大于|少于|低于|不超过|最多|等于|>=|>|<|<=|=)(\d{1,5})条?(?:的?主题)?(?:有哪些)?$/)
  if (threshold) {
    const [, op, value] = threshold
    const n = Number(value)
    const matches = rows.filter(({ source_count: count }) => {
      if (['至少', '不低于', '>='].includes(op)) return count >= n
      if (['超过', '大于', '>'].includes(op)) return count > n
      if (['少于', '低于', '<'].includes(op)) return count < n
      if (['最多', '不超过', '<='].includes(op)) return count <= n
      return count === n
    })
    return { title: `${op} ${n} 条`, rows: matches }
  }
  const keyword = query.replace(/(?:的?占比(?:是多少|多少)?|有?(?:多少|几)条(?:需求)?|的?需求数|的?来源数)$/, '')
  if (!keyword) return
  const exact = rows.filter(row => clean(row.topic) === keyword)
  const matches = exact.length ? exact : rows.filter(row => clean(row.topic).includes(keyword))
  if (matches.length) return { title: matches.length === 1 ? matches[0].topic : `匹配“${keyword}”`, rows: matches }
}

function el(tag, name = '', text = '') {
  const node = document.createElement(tag)
  if (name) node.className = 'bi-' + name
  if (text) node.textContent = text
  return node
}

function button(text, name, action) {
  const control = el('button', name, text)
  control.type = 'button'
  control.addEventListener('click', action)
  return control
}

function input(label, placeholder) {
  const field = el('input')
  field.setAttribute('aria-label', label)
  field.placeholder = placeholder
  field.autocomplete = 'off'
  field.maxLength = 120
  field.spellcheck = false
  return field
}

function chartBar(value, max) {
  const ns = 'http://www.w3.org/2000/svg'
  const bar = document.createElementNS(ns, 'svg')
  bar.setAttribute('aria-hidden', 'true')
  const mark = document.createElementNS(ns, 'rect')
  mark.setAttribute('width', value / max * 100 + '%')
  mark.setAttribute('height', '100%')
  mark.setAttribute('rx', '3')
  bar.append(mark)
  return bar
}

function table(rows, total) {
  const result = el('table')
  const head = result.createTHead().insertRow()
  for (const label of ['主题', '来源数', '占整版']) {
    const th = el('th', '', label)
    th.scope = 'col'
    head.append(th)
  }
  const body = result.createTBody()
  for (const { topic, source_count: n } of rows) {
    const row = body.insertRow()
    row.append(el('td', '', topic), el('td', '', n + ' 条'), el('td', '', percent(n, total)))
  }
  const footer = result.createTFoot().insertRow()
  const n = sum(rows)
  footer.append(el('td', '', '当前合计'), el('td', '', n + ' 条'), el('td', '', percent(n, total)))
  return result
}

function evidence(detail) {
  const list = el('dl', 'evidence')
  for (const [key, value] of [
    ['数据源', detail.source], ['采集周', detail.week_start + ' 起，按上海时间'],
    ['同步时问数', detail.question], ['计算方式', '每条公开需求只归入一个主题。占比的分母始终是整版 ' + detail.total + ' 条。'],
    ['版本', detail.version_id], ['汇总摘要', detail.digest],
  ]) {
    if (value) list.append(el('dt', '', key), el('dd', '', String(value)))
  }
  return list
}

export function mount(root, { detail }) {
  const host = el('section', 'scope')
  host.setAttribute('aria-label', 'ChatBI 需求问数')
  const cleanup = () => {
    host.remove()
    host.replaceChildren()
  }
  root.replaceChildren(host)
  const rows = detail && aggregate(detail)
  if (!rows) {
    const error = el('p', 'error', '本版主题与汇总数量未通过核对，请刷新或切换版本。')
    error.setAttribute('role', 'alert')
    host.append(error)
    return cleanup
  }
  const total = detail.total
  let result = { title: '全部主题', rows }
  let mode = '图表'
  const form = el('form', 'ask')
  const field = input('向本版数据提问', '例如“前三个主题”')
  const submit = el('button', 'submit', '问数')
  submit.type = 'submit'
  form.append(field, submit)
  const shortcuts = el('div', 'shortcuts')
  const hint = el('p', 'hint', '本页按主题、条数和占比计算，不调用外部模型。')
  hint.setAttribute('aria-live', 'polite')
  for (const text of presets) shortcuts.append(button(text, 'shortcut', () => ask(text)))
  const summary = el('p', 'summary')
  summary.setAttribute('role', 'status')
  const panel = el('div', 'panel')
  const tabs = el('div', 'tabs')
  const bar = el('div', 'bar')
  const filter = input('筛选主题', '在结果中筛选主题')
  filter.type = 'search'
  const sort = el('select')
  sort.setAttribute('aria-label', '排序')
  for (const name of ['来源数从高到低', '来源数从低到高', '主题名称']) {
    sort.append(el('option', '', name))
  }
  const heading = el('div', 'heading')
  const tally = el('span', 'muted')
  tally.setAttribute('aria-live', 'polite')
  heading.append(el('strong', '', '主题分布'), tally)
  const content = el('div', 'content')
  const reset = button('重置', 'reset', () => ask('查看全部'))
  const segments = ['图表', '数据明细', '查询依据'].map(name => button(name, 'segment', () => {
    mode = name
    draw()
  }))
  tabs.append(...segments)
  bar.append(filter, sort, reset)
  panel.append(tabs, bar, heading, content)
  host.append(form, shortcuts, hint, summary, panel)
  function draw() {
    for (const item of segments) item.setAttribute('aria-pressed', String(mode === item.textContent))
    bar.hidden = heading.hidden = mode === '查询依据'
    if (bar.hidden) {
      content.replaceChildren(evidence(detail))
      return
    }
    const part = clean(filter.value)
    const visible = result.rows.filter(row => clean(row.topic).includes(part))
    if (sort.selectedIndex === 1) visible.sort((a, b) => order(b, a))
    if (sort.selectedIndex === 2) visible.sort((a, b) => a.topic.localeCompare(b.topic, 'zh-CN'))
    tally.textContent = `${visible.length} 个主题 · ${sum(visible)} / ${total} 条`
    if (!visible.length) {
      content.replaceChildren(el('p', 'empty', '没有符合条件的主题，可调整筛选或重置。'))
      return
    }
    if (mode === '数据明细') {
      content.replaceChildren(table(visible, total))
      return
    }
    const chart = el('div', 'chart')
    for (const { topic, source_count: count } of visible) {
      const mark = button('', 'mark', () => {
        result = { title: topic, rows: rows.filter(row => row.topic === topic) }
        showAnswer()
        reset.focus({ preventScroll: true })
      })
      mark.setAttribute('aria-label', `只看${topic}，${count} 条，占整版 ${percent(count, total)}`)
      mark.append(el('span', 'topic', topic), chartBar(count, total),
        el('b', 'count', count + ' 条'), el('span', 'percent', percent(count, total)))
      chart.append(mark)
    }
    content.replaceChildren(chart, el('p', 'caption', '横条表示占整版 ' + total + ' 条需求的比例。点击主题可单独查看。'))
  }
  function showAnswer() {
    const n = sum(result.rows)
    const label = result.rows.length === 1 && result.title !== result.rows[0].topic
      ? result.title + ' · ' + result.rows[0].topic : result.title
    summary.replaceChildren(el('strong', '', label), el('span', '', `${result.rows.length} 个主题，共 ${n} 条，占整版 ${percent(n, total)}。`))
    field.value = ''
    filter.value = ''
    sort.selectedIndex = 0
    field.removeAttribute('aria-invalid')
    hint.textContent = '本页按主题、条数和占比计算，不调用外部模型。'
    if (mode === '查询依据') mode = '图表'
    draw()
  }
  function ask(query) {
    const next = plan(query, rows)
    if (!next) {
      hint.textContent = '这份汇总无法回答该问题，下方保留上次结果。可问“哪个主题最多”。'
      field.setAttribute('aria-invalid', 'true')
      field.focus()
      return
    }
    result = next
    showAnswer()
  }
  form.addEventListener('submit', event => {
    event.preventDefault()
    ask(field.value)
  })
  filter.addEventListener('input', draw)
  sort.addEventListener('change', draw)
  showAnswer()
  return cleanup
}
