// Optional native extension. Product-owned screens and private storage remain untouched.
;(() => {
  const product='__PRODUCT__'
  const target={
    chatbi:'#root .canvas main .source-grid',
    report:'#content #home-favorites',
    slides:'#app #results',
  }[product]
  let section, container, dispose
  function attach() {
    const current=document.querySelector(target)
    if (current===section && container?.isConnected) return
    dispose?.()
    dispose=undefined
    container?.remove()
    section=current
    if (!section) return
    const wrapper=document.createElement('div')
    wrapper.className='qy-dataops-sources'
    container=wrapper
    const materials=document.createElement('div')
    materials.className='qy-materials'
    const frame=document.createElement('iframe')
    frame.src='/s/dataops/?compact=1'
    frame.className='qy-dataops-card'
    frame.title='DataOps 共享周报'
    frame.referrerPolicy='no-referrer'
    wrapper.append(materials,frame)
    if (product==='report') document.querySelector('#content').firstElementChild.after(wrapper)
    else section.before(wrapper)
    import('/s/dataops/materials.js').then(({attach}) => {
      if (wrapper.isConnected && wrapper===container) dispose=attach(materials)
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
