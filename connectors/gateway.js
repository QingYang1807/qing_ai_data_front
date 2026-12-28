// A same-origin frame owns the network request. The parent product keeps its
// existing CSP. All requests are limited to this product's subscriptions.
;(() => {
  const base = '__DATAOPS__/api/dataops/subscriptions/__PRODUCT__/materials'
  const options = { credentials:'include', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer' }
  const request = async (path, signal) => {
    const res = await fetch(base + path, {...options, signal:AbortSignal.any([signal, AbortSignal.timeout(13000)])})
    if (!res.ok) throw new Error(String(res.status))
    return res.json()
  }
  window.materialFeed = Object.freeze({
    list: (signal,native) => request(native?'?library=1':'',signal),
    open: ({id,stamp,revision},signal,draft) => {
      const keys = [id,stamp,revision]
      if (!keys.every(v => /^[a-zA-Z0-9_-]{1,128}$/.test(v))) throw new Error('无效版本')
      return request('/' + keys.join('/') + (draft?'?draft='+encodeURIComponent(draft):''),signal)
    },
    save: async (body,signal) => {
      const res=await fetch(base+'/library',{...options,method:'POST',
        signal:AbortSignal.any([signal,AbortSignal.timeout(20000)]),body:JSON.stringify(body)})
      if (!res.ok) throw new Error(String(res.status))
      return res.json()
    },
    ack: async (receipt,event) => {
      const res = await fetch(base+'/status',{...options,method:'POST',keepalive:true,
        signal:AbortSignal.timeout(5500),body:JSON.stringify({receipt,event})})
      return res.ok
    },
  })
})()
