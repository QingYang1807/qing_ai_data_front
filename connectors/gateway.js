// A same-origin frame owns the network request. The parent product keeps its
// existing CSP, and only these three requests can use the DataOps session.
;(() => {
  const base = '__DATAOPS__/api/dataops/subscriptions/__PRODUCT__/materials'
  const options = { credentials:'include', cache:'no-store', redirect:'error', referrerPolicy:'no-referrer' }
  const request = async (path, signal) => {
    const res = await fetch(base + path, {...options, signal:AbortSignal.any([signal, AbortSignal.timeout(13000)])})
    if (!res.ok) throw new Error(String(res.status))
    return res.json()
  }
  window.materialFeed = Object.freeze({
    list: signal => request('',signal),
    open: ({id,stamp,revision},signal) => {
      const keys = [id,stamp,revision]
      if (!keys.every(v => /^[a-zA-Z0-9_-]{1,128}$/.test(v))) throw new Error('无效版本')
      return request('/' + keys.join('/'),signal)
    },
    ack: async (receipt,event) => {
      const res = await fetch(base+'/status',{...options,method:'POST',keepalive:true,
        signal:AbortSignal.timeout(5500),body:JSON.stringify({receipt,event})})
      return res.ok
    },
  })
})()
