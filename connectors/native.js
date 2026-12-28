// Loaded only on the product's own shell. Private data stays inside the shared view.
;(() => {
  const target = {
    chatbi: '#root .canvas main .source-grid',
    report: '#content #home-favorites',
    slides: '#app #results',
  }['__PRODUCT__']
  const attach = () => {
    const section = document.querySelector(target)
    if (!section || !section.isConnected || document.querySelector('.qy-dataops-card')) return
    const frame = document.createElement('iframe')
    frame.src = '/s/dataops/?compact=1'
    frame.className = 'qy-dataops-card'
    frame.title = 'DataOps 共享周报'
    frame.referrerPolicy = 'no-referrer'
    if ('__PRODUCT__' === 'report') document.querySelector('#content').firstElementChild.after(frame)
    else section.before(frame)
  }
  const host = document.querySelector('#root, #app, #content')
  if (host) {
    new MutationObserver(attach).observe(host,{childList:true,subtree:true})
    attach()
  }
})()
