// Isolated YouTube frame only. No tab capture, background process, storage or network.
(() => {
  if (window === window.top || window.parent !== window.top) return
  const allowed = new Set(['http://localhost:3000', 'http://127.0.0.1:3000'])
  const id = location.pathname.split('/')[2]
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return
  window.addEventListener('message', event => {
    const req = event.data
    if (event.source !== window.parent || !allowed.has(event.origin) ||
        req?.type !== 'smarttutor.frame.request' || req.videoId !== id ||
        typeof req.token !== 'string' || req.token.length > 80) return
    const send = fields => window.parent.postMessage({
      type: 'smarttutor.frame.response', token: req.token, videoId: id, ...fields
    }, event.origin)
    // Dubbing moves its control when YouTube rebuilds the controls during playback.
    const logo = document.querySelector('.youtube-dubbing-embed-logo, .ytp-right-controls .youtube-dubbing-logo')
      || document.querySelector('.custom-play-btn-logo[data-yd-dubbing-state]')
    const dubbing = logo?.querySelector('img.youtube-dubbing-play-btn-img')
    if (req.action === 'ping') return send({ready:true, dubbing:!!dubbing, state:logo?.getAttribute('data-yd-dubbing-state') || 'idle'})
    if (req.action === 'toggle-dubbing') {
      if (!(dubbing instanceof HTMLElement)) return send({error:'missing'})
      dubbing.click()
      return send({clicked:true})
    }
    if (req.action !== 'capture') return
    const v = document.querySelector('video.html5-main-video') || document.querySelector('video')
    if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight || v.seeking ||
        document.querySelector('.ad-showing,.ad-interrupting')) return send({error:'not-ready'})
    try {
      const second = Math.floor(v.currentTime)
      snapshot(v, blob => {
        if (!blob || blob.size > 735000) return send({error:'large'})
        const reader = new FileReader()
        reader.onload = () => send({image: reader.result, second})
        reader.onerror = () => send({error:'restricted'})
        reader.readAsDataURL(blob)
      })
    } catch { send({error:'restricted'}) }
  })
})()
