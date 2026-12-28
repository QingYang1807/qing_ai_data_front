import { mount } from './view.js'

const product = document.documentElement.dataset.product
const home = '__DATAOPS__'
const api = home + '/api/dataops/subscriptions/' + product
const compact = new URLSearchParams(location.search).get('compact') === '1'
const byId = id => document.getElementById(id)
const alertBox = byId('alert')
const root = byId('view')
const space = byId('workspace')
const revision = byId('revision')
const controls = document.querySelector('.controls')
const live = document.querySelector('.live')
const clock = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Shanghai',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false})
const label = {chatbi:'问数',report:'阅读',slides:'放映'}[product]
const source = new URLSearchParams(location.hash.slice(1))
let ws = source.get('workspace') || ''
let fixed = source.get('version') || ''
let active, loading, timer, deadline
// Transient network failures should not lose the acknowledgement. Never persist document data.
const pending = new Set()
const sending = new Set()
async function clearReceipt(ticket) {
  pending.add(ticket)
  if (sending.has(ticket) || !navigator.onLine) return
  sending.add(ticket)
  if (await status(ticket, 'cleared')) pending.delete(ticket)
  sending.delete(ticket)
}
const expired = () => navigator.onLine === false || document.hidden
const toolbar = (visible) => { controls.hidden = live.hidden = !visible }
if (compact) document.documentElement.classList.add('mini')

function status(ticket, event) {
  // Only a random receipt ID travels back. Source data is never posted to a product.
  return fetch(api + '/status', {
    method: 'POST', credentials:'include', cache:'no-store', redirect:'error', keepalive:true,
    body:JSON.stringify({receipt:ticket, event}), signal:AbortSignal.timeout(6000),
  }).then(r => r.ok).catch(() => false)
}

function clearDocument() {
  const previous = active
  active = undefined
  if (previous) {
    previous.transfer.abort()
    try { previous.unmount?.() } finally {
      root.replaceChildren()
      void clearReceipt(previous.ticket)
    }
  }
}

function hide() {
  clearTimeout(timer)
  clearTimeout(deadline)
  loading?.abort()
  loading = undefined
  clearDocument()
  toolbar(false)
  for (const item of [space, revision, byId('source'), byId('sync'), alertBox]) item.replaceChildren()
}

function message(title, text, link, action) {
  const heading = document.createElement('h1')
  heading.textContent = title
  const detail = document.createElement('p')
  detail.textContent = text
  const box = document.createElement('div')
  box.append(heading,detail)
  alertBox.replaceChildren(box)
  if (link) {
    const open = document.createElement('a')
    open.href = link
    open.textContent = action
    if (compact) open.target = '_top'
    else { open.target = '_blank'; open.rel = 'noreferrer' }
    alertBox.append(open)
  }
  if (!compact) {
    const retry = document.createElement('button')
    retry.textContent = '重新检查'
    retry.onclick = refresh
    alertBox.append(retry)
  }
  alertBox.hidden = false
}

function options(element, choices, selected) {
  const unchanged = choices.length === element.length && choices.every(([value,text],i) =>
    value === element[i].value && text === element[i].text)
  if (!unchanged) element.replaceChildren(...choices.map(([value,text]) => new Option(text,value)))
  element.value = selected
}

function updateLink() {
  const hash = new URLSearchParams()
  if (ws) hash.set('workspace',ws)
  if (fixed) hash.set('version',fixed)
  history.replaceState(null,'',location.pathname + location.search + '#' + hash)
}

function change() {
  hide()
  updateLink()
  void refresh()
}
space.onchange = () => { ws = space.value; fixed = ''; change() }
revision.onchange = () => { fixed = revision.value; change() }
byId('reload').onclick = () => refresh()

async function get(path, signal) {
  const result = await fetch(api + path, {credentials:'include',cache:'no-store',redirect:'error',
    signal:AbortSignal.any([signal,AbortSignal.timeout(8500)])})
  if (!result.ok) throw new Error(String(result.status))
  return result
}

async function exportDocument(context, kind) {
  if (active !== context || expired() || !context.download || kind !== product) return
  const response = await get(context.path + '/file',context.transfer.signal)
  const blob = await response.blob()
  if (product === 'slides') {
    const hash = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer())
    if (Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2,'0')).join('') !== context.checksum)
      throw new Error('文件与所选版本不一致')
  } else if ((await blob.text()) !== context.body) throw new Error('正文与所选版本不一致')
  if (active !== context || expired()) return
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'weekly-' + context.version.slice(0,8) + (product === 'report' ? '.md' : '.pptx')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function remember(item, actor, count) {
  clearTimeout(deadline)
  deadline = setTimeout(() => {
    hide()
    message('需要重新核对权限','上次授权已过期，内容已从页面清除。')
    void refresh()
  }, 22000)
  if (compact) {
    const head = item.versions[0]
    const href = './#' + new URLSearchParams({workspace:item.id})
    message('DataOps · 需求周报' + (count>1 ? ' · '+count+' 个工作区' : ''), head ? item.name + ' · ' + head.total + ' 条 · ' + clock.format(new Date(head.as_of)) : '正在等待首个交付版本', href, label + ' →')
    return
  }
  byId('source').textContent = 'DataOps · ' + actor + ' / ' + item.name
  const sync = byId('sync')
  sync.classList.toggle('warn',item.state==='failed')
  sync.textContent = item.state==='failed' ? '本次同步失败，显示已交付版本' :
    fixed ? '固定版本 · 仍会核验授权' : '自动跟随最新发布 · ' + clock.format(Date.now()) + ' 已核对'
}

async function refresh() {
  clearTimeout(timer)
  if (expired()) { hide(); return }
  if (loading) return
  const controller = new AbortController()
  const {signal} = controller
  loading = controller
  let interval = compact ? 15000 : 8000
  try {
    const {items,account} = await (await get('',signal)).json()
    if (signal.aborted) return
    for (const ticket of pending) void clearReceipt(ticket)
    items.sort((a,b) => (b.versions[0]?.as_of || '').localeCompare(a.versions[0]?.as_of || ''))
    const item = ws ? items.find(x => x.id===ws) : items[0]
    if (!item) {
      clearDocument()
      toolbar(false)
      for (const node of [space,revision,byId('source'),byId('sync')]) node.replaceChildren()
      if (items.length && !compact) {
        message('此工作区已不可用','之前的内容已清除。可切换至当前账号的其他授权工作区。')
        const reset = document.createElement('button')
        reset.textContent = '切换工作区'
        reset.onclick = () => { ws = fixed = ''; change() }
        alertBox.append(reset)
      } else message('暂无已授权的周报','请在 DataOps 的需求周报中开启本产品并授予阅读权限。',home+'/dashboard?view=spider&weekly=1','打开 DataOps')
      interval = 15000
      return
    }
    remember(item,account,items.length)
    if (compact) return
    ws = item.id
    toolbar(true)
    options(space,items.map(s => [s.id,s.name]),ws)
    const latest = item.versions[0]
    const chosen = fixed ? item.versions.find(entry => entry.version_id===fixed) : latest
    options(revision,[['','跟随最新版本'], ...item.versions.map(x =>
      [x.version_id,clock.format(new Date(x.as_of)) + ' · ' + x.total + ' 条 · ' + x.version_id.slice(0,8)])],fixed)
    if (!chosen) {
      clearDocument()
      message(fixed ? '固定的版本已失效' : '等待首版交付',fixed ? '可在交付版本中选择其他版本。' : '通过质检后将自动显示。')
      return
    }
    alertBox.hidden = true
    const version = chosen.version_id
    const key = [account,ws,version,item.can_download].join('|')
    if (active?.key===key) return
    clearDocument()
    const path = '/' + encodeURIComponent(ws) + '/' + encodeURIComponent(version)
    const {detail,receipt,can_download,account:actor} = await (await get(path,signal)).json()
    if (signal.aborted || actor!==account || version!==detail.version_id || chosen.digest!==detail.digest ||
        item.can_download!==can_download || detail.rows.reduce((sum,r)=>sum+r.source_count,0)!==detail.total) {
      void clearReceipt(receipt)
      throw new Error('版本或账号已切换')
    }
    const context = {key,path,version,ticket:receipt,download:can_download,transfer:new AbortController(),
      checksum:detail.slides_sha256,body:detail.markdown}
    active = context
    if (!await status(receipt,'displayed')) throw new Error('授权已变化')
    if (signal.aborted || active!==context || expired()) return
    context.unmount = mount(root,{detail,canDownload:can_download,download:async kind=>{
      try { await exportDocument(context,kind) }
      catch (e) { if (active===context) { clearDocument(); message('下载中止','正在复核文件版本和权限。'); void refresh() } throw e }
    }})
  } catch (error) {
    if (signal.aborted) return
    clearDocument()
    toolbar(false)
    for (const node of [space,revision,byId('source'),byId('sync')]) node.replaceChildren()
    if (error.message==='401') {
      message('使用 DataOps 登录','登录后回到本页即可查看已授权的周报。',home+'/login','登录 DataOps')
      interval=15000
    } else message('暂时无法读取周报','连接或授权已变化，页面内容已清除。')
  } finally {
    if (loading===controller) {
      loading=undefined
      timer=setTimeout(refresh,interval)
    }
  }
}

addEventListener('pagehide',hide)
addEventListener('offline',hide)
addEventListener('online',refresh)
addEventListener('pageshow',refresh)
addEventListener('focus',refresh)
document.addEventListener('visibilitychange',()=>{ if(document.hidden) hide(); else void refresh() })
void refresh()
