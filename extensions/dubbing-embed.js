// Keep the vendor player in charge of playback, sign-in, audio and captions.
(() => {
  if (window === window.top || window.parent !== window.top) return
  const videoId = location.pathname.split('/')[2]
  const allowed = new Set(['http://localhost:3000', 'http://127.0.0.1:3000'])
  window.addEventListener('message', event => {
    const req = event.data
    if (event.source !== window.parent || !allowed.has(event.origin) ||
        req?.type !== 'smarttutor.dubbing.request' || req.videoId !== videoId ||
        typeof req.token !== 'string' || req.token.length > 80) return
    // Dubbing moves its control when YouTube rebuilds the controls during playback.
    const logo = document.querySelector('.youtube-dubbing-embed-logo, .ytp-right-controls .youtube-dubbing-logo')
      || document.querySelector('.custom-play-btn-logo[data-yd-dubbing-state]')
    const control = logo?.querySelector('img.youtube-dubbing-play-btn-img')
    if (req.action === 'switch') control?.click()
    else if (req.action !== 'status') return
    window.parent.postMessage({
      type: 'smarttutor.dubbing.response', token: req.token, videoId,
      dubbing: !!control, state: logo?.getAttribute('data-yd-dubbing-state'),
      clicked: !!control && req.action === 'switch'
    }, event.origin)
  })
})()
