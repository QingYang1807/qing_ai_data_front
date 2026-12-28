// Product navigation, authentication and private documents remain product-owned.
;(() => {
  const product = '__PRODUCT__'
  const source = new URLSearchParams(location.hash.slice(1)).get('dataops')
  let navigate = Boolean(source && /^[a-f0-9-]{36}$/.test(source))
  let section, container, dispose
  function attach() {
    const target = {
      chatbi:'#root .canvas main .source-grid',
      report:location.pathname === '/reports' ? '#content #filters' : '#content #home-favorites',
      slides:'#app #results',
    }[product]
    const current = document.querySelector(target)
    if (!current && navigate) {
      const nav = product === 'slides' ? document.querySelector('#app #library') :
        product === 'chatbi' && Array.from(document.querySelectorAll('#root .app aside nav button'))
          .find(btn => btn.textContent.trim()==='数据源')
      if (nav) { navigate=false; nav.click() }
    }
    if (current===section && container?.isConnected) return
    dispose?.()
    dispose=undefined
    container?.remove()
    section=current
    if (!section) return
    navigate=false
    const wrapper=document.createElement('div')
    wrapper.className='qy-dataops-sources'
    container=wrapper
    const materials=document.createElement('div')
    materials.className='qy-materials'
    const library=document.createElement('div')
    library.className='qy-library'
    wrapper.append(materials,library)
    if (section.id !== 'filters') {
      const frame=document.createElement('iframe')
      frame.src='/s/dataops/?compact=1'
      frame.className='qy-dataops-card'
      frame.title='DataOps 共享周报'
      frame.referrerPolicy='no-referrer'
      wrapper.append(frame)
    }
    if (section.id==='filters') section.after(wrapper)
    else if (product==='report') document.querySelector('#content').firstElementChild.after(wrapper)
    else section.before(wrapper)
    import('/s/dataops/materials.js').then(({attach}) => {
      if (wrapper.isConnected && wrapper===container) dispose=attach(materials,false,library)
    }).catch(()=>{
      const link=document.createElement('a')
      link.textContent='打开 DataOps 数据集与文档'
      link.href='/s/dataops/materials.html'
      materials.append(link)
    })
  }
  const host=document.querySelector('#root, #app, #content')
  if (host) {
    new MutationObserver(attach).observe(host,{childList:true,subtree:true})
    attach()
  }
})()
