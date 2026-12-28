import { mountLibrary, mountMaterial } from './material.js'

const base = new URL('.', import.meta.url)
const product = '__PRODUCT__'
const editor = product !== 'chatbi'
const unconfirmed = new Set()
let gateway

function connect() {
  if (gateway) return gateway
  const frame = document.createElement('iframe')
  frame.hidden = true
  frame.title = 'DataOps 授权检查'
  frame.src = new URL('gateway.html',base)
  gateway = new Promise((resolve,reject) => {
    const timeout = setTimeout(fail,8000)
    function fail() {
      clearTimeout(timeout)
      frame.remove()
      gateway = undefined
      reject(new Error('授权服务未加载'))
    }
    frame.onload = () => {
      clearTimeout(timeout)
      try {
        if (frame.contentWindow.materialFeed) resolve(frame.contentWindow.materialFeed)
        else fail()
      } catch { fail() }
    }
    frame.onerror = fail
    document.body.append(frame)
  })
  return gateway
}

async function ack(ticket,event) {
  try { return await (await connect()).ack(ticket,event) }
  catch { return false }
}
async function discard(ticket) {
  unconfirmed.add(ticket)
  if (navigator.onLine && await ack(ticket,'cleared')) unconfirmed.delete(ticket)
}

function node(tag,cls,copy='') {
  const e=document.createElement(tag)
  if (cls) e.className=cls
  e.textContent=copy
  return e
}
const revisionKey = item => [item.id,item.stamp,item.revision].join('/')
const clock = new Intl.DateTimeFormat('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})

export function attach(host, full=false, library=null) {
  const root=host.attachShadow({mode:'open'})
  for (const css of ['materials.css','material.css']) {
    const link=node('link')
    link.rel='stylesheet'
    link.href=new URL(css,base)
    root.append(link)
  }
  const box=node('section','box '+product)
  const heading=node('div','heading')
  heading.append(node('span','', 'DataOps'),node('strong','', '数据集与文档'))
  const tools=node('div','tools')
  const scope=node('div','scope')
  const picker=node('select')
  picker.setAttribute('aria-label','选择共享资料')
  const reload=node('button','','刷新')
  reload.type='button'
  const note=node('div','note')
  const state=node('span','state','正在检查共享权限…')
  state.setAttribute('role','status')
  const login=node('a','sign','登录 DataOps')
  login.href='__DATAOPS__/login'
  login.target='_blank'
  login.rel='noreferrer'
  const sso=node('a','sign','统一登录')
  sso.href='__DATAOPS__/api/dataops/sso'
  sso.target='_blank'
  sso.rel='noreferrer'
  picker.hidden=login.hidden=sso.hidden=true
  scope.append(picker,reload)
  tools.append(heading,scope)
  note.append(state,sso,login)
  const body=node('div','body')
  box.append(tools,note,body)
  root.append(box)

  const events=new AbortController()
  const fragment=new URLSearchParams(location.hash.slice(1))
  let selected=fragment.get(full?'share':'dataops') || ''
  let draftId='', libraryKey='', disposeList
  let savedItems=[], savedDrafts=[]
  let writeNumber=0
  function clearList() {
    disposeList?.()
    disposeList=undefined
    libraryKey=''
    savedDrafts=[]
    savedItems=[]
  }
  function showLibrary(items,drafts) {
    if (!library) return
    const key=JSON.stringify([items,drafts])
    if (key===libraryKey) return
    clearList()
    libraryKey=key
    savedItems=items
    savedDrafts=drafts
    disposeList=mountLibrary(library,{items,drafts,
      openSource:id=>choose(id),
      open:id=>{
        const entry=savedDrafts.find(d=>d.id===id)
        if (entry) choose(entry.share_id,id)
      },
    })
  }
  let active,loading,deadline,timer
  let dirty=false
  let label=''
  const expired=()=>events.signal.aborted || document.hidden || !host.isConnected || !navigator.onLine
  const describe=()=>{
    const hint=editor ? (dirty ? '尚未保存，切换标签页、离开、换版或撤权会清空修改' :
      active?.writable ? '可保存到个人文稿库，撤权后自动清理' : '仅编辑本页草稿，原文不变') : '单独分析，不会切换问数数据源'
    state.textContent=label+(active ? ' · '+hint : '')
  }
  function close() {
    const old=active
    active=undefined
    dirty=false
    old?.lifetime.abort()
    try { old?.stop?.() } finally {
      body.replaceChildren()
      if (old) void discard(old.ticket)
    }
  }
  function reset(message) {
    clearTimeout(deadline)
    close()
    clearList()
    picker.hidden=login.hidden=sso.hidden=true
    picker.replaceChildren()
    label=message
    describe()
  }
  function pause() {
    clearTimeout(timer)
    loading?.abort()
    loading=undefined
    reset('内容已清除，恢复连接后重新核验。')
  }
  function options(items) {
    const entries=[['','请选择资料 · '+items.length+' 份'],...items.map(i=>[i.id,
      i.workspace+' / '+(i.kind==='dataset'?'数据集':'文档')+' · '+i.name])]
    if (picker.length!==entries.length || entries.some(([v,t],i)=>picker[i].value!==v || picker[i].text!==t))
      picker.replaceChildren(...entries.map(([v,t])=>new Option(t,v)))
    picker.hidden=!items.length
    picker.value=items.some(i=>i.id===selected)?selected:''
  }
  async function update() {
    if (expired()) { pause();return }
    if (loading) return
    clearTimeout(timer)
    const controller=new AbortController()
    const {signal}=controller
    const beforeWrite=writeNumber
    loading=controller
    try {
      const feed=await connect()
      const {items,account,drafts=[]}=await feed.list(signal,!!library)
      if (signal.aborted || expired()) return
      if (beforeWrite!==writeNumber) return
      login.hidden=sso.hidden=true
      for (const ticket of unconfirmed) void discard(ticket)
      const item=items.find(i=>i.id===selected)
      showLibrary(items,drafts)
      options(items)
      clearTimeout(deadline)
      deadline=setTimeout(()=>{pause();void update()},20000)
      const entry=drafts.find(d=>d.id===draftId && d.share_id===selected)
      if (!item || (draftId && !entry)) {
        close()
        label=selected?'此资料已撤回、换权或不可用，页面内容已清除。':
          items.length?'DataOps 账号 '+account+' · 选择一份授权资料，在此页直接使用。':'暂无共享资料，请在 DataOps 资产库或数据集中授权。'
        describe()
        return
      }
      const key=account+'/'+revisionKey(item)+'/'+!!item.writable
      label=account+' · '+item.workspace+' · 版本 '+item.revision.slice(0,8)+' · '+clock.format(Date.now())+' 已核验'
      if (active?.key===key && active.draft?.id===entry?.id) {
        if (active.draft?.version===entry?.version || active.saving) { describe();return }
        if (dirty) { label+=' · 其他窗口已保存新版本，请重新打开合并'; describe();return }
      }
      close()
      state.textContent='正在同步最新版本…'
      const res=await feed.open(item,signal,draftId)
      if (signal.aborted || expired() || account!==res.account || res.detail.revision!==item.revision ||
          res.detail.kind!==item.kind || (draftId && res.draft?.id!==draftId)) {
        void discard(res.receipt)
        throw new Error('授权已变化')
      }
      const mounted={key,ticket:res.receipt,draft:res.draft,writable:!!item.writable,lifetime:new AbortController()}
      active=mounted
      body.hidden=true
      const save=async ({title,payload})=>{
        if (active!==mounted || expired() || mounted.saving) throw new Error('403')
        mounted.saving=true
        try {
          const next=await feed.save({title,payload,receipt:mounted.ticket,
            id:mounted.draft?.id ?? null,version:mounted.draft?.version ?? 0},mounted.lifetime.signal)
          if (active!==mounted || expired()) throw new Error('403')
          writeNumber++
          mounted.draft=next
          draftId=next.id
          showLibrary(savedItems,[next,...savedDrafts.filter(d=>d.id!==next.id)])
          return {...next,payload}
        } catch (err) {
          if (active===mounted && ['401','403'].includes(err.message)) {
            pause()
            void update()
          }
          throw err
        } finally { mounted.saving=false }
      }
      mounted.stop=mountMaterial(body,{detail:res.detail,draft:res.draft,save:mounted.writable?save:undefined,onDirty(value) {
        if (active===mounted) {dirty=value;describe()}
      }})
      if (!await ack(res.receipt,'displayed')) throw new Error('授权失效')
      if (signal.aborted || expired() || active!==mounted) return
      body.hidden=false
      describe()
    } catch (error) {
      if (signal.aborted) return
      const required=error.message==='401'
      reset(required?'登录 DataOps 后，在本页使用已授权的资料。':
        '无法读取或权限已变化，内容已清除。请刷新或核对源文件。')
      login.hidden=!required
      sso.hidden=!required || sso.protocol!=='https:'
    } finally {
      if (loading===controller) {
        loading=undefined
        if (!expired()) timer=setTimeout(update,beforeWrite!==writeNumber?0:selected?6000:15000)
      }
    }
  }
  function choose(id,book='') {
    selected=id
    draftId=book
    if (full) history.replaceState(null,'',location.pathname+(selected?'#share='+encodeURIComponent(selected):''))
    pause()
    void update()
    if (!full) host.scrollIntoView({block:'start'})
  }
  picker.onchange=()=>choose(picker.value)
  reload.onclick=update
  const listen=(target,event,callback)=>target.addEventListener(event,callback,{signal:events.signal})
  for (const event of ['pagehide','offline']) listen(window,event,pause)
  for (const event of ['focus','pageshow','online']) listen(window,event,update)
  listen(document,'visibilitychange',()=>document.hidden?pause():update())
  void update()
  return ()=>{events.abort();pause();root.replaceChildren()}
}

const standalone = document.querySelector('main.collection > #materials')
if (standalone && location.pathname==='/s/dataops/materials.html') attach(standalone,true)
