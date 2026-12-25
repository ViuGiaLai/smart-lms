// Keep the vendor player in charge of playback, sign-in, audio and captions.
(() => {
  if (window === window.top || window.parent !== window.top) return
  const videoId = location.pathname.split('/')[2]
  const allowed = new Set(['http://localhost:3000', 'http://127.0.0.1:3000'])
  let hidden
  function clearMode() {
    globalThis.smartTutorSubtitleOnly = false
    hidden?.remove()
    hidden = null
  }
  window.addEventListener('message', event => {
    const req = event.data
    if (event.source !== window.parent || !allowed.has(event.origin) ||
        req?.type !== 'smarttutor.dubbing.request' || req.videoId !== videoId ||
        typeof req.token !== 'string' || req.token.length > 80) return
    // Dubbing moves its control when YouTube rebuilds the controls during playback.
    const logo = document.querySelector('.youtube-dubbing-embed-logo, .ytp-right-controls .youtube-dubbing-logo')
      || document.querySelector('.custom-play-btn-logo[data-yd-dubbing-state]')
    const control = logo?.querySelector('img.youtube-dubbing-play-btn-img')
    const state = logo?.getAttribute('data-yd-dubbing-state') || 'idle'
    const active = state === 'on' || state === 'preparing'
    const send = fields => window.parent.postMessage({
      type: 'smarttutor.dubbing.response', token: req.token, videoId, ...fields
    }, event.origin)
    if (req.action === 'subtitle-only') {
      if (!control) return send({ready:false})
      // Reuse an existing playback session without starting or stopping its voice.
      if (active || hidden) return send({ready:true})
      if (!['idle', 'off'].includes(state) || !globalThis.smartTutorSupportsSubtitles) return send({ready:false})
      globalThis.smartTutorSubtitleOnly = true
      hidden = document.createElement('style')
      hidden.textContent = '[data-yd-subtitle-overlay-wrapper]{opacity:0!important}'
      document.head.appendChild(hidden)
      control.click()
      return send({ready:true})
    }
    if (req.action === 'end-subtitles') {
      if (hidden && active) control?.click()
      clearMode()
      return send({ready:true})
    }
    if (req.action === 'switch') {
      if (hidden && active) return send({clicked:false, error:'subtitle-only'})
      clearMode()
      control?.click()
    } else if (req.action !== 'status') return
    // The click may already have changed the player's state.
    send({ dubbing: !!control, state: hidden ? 'subtitle-only' : (logo?.getAttribute('data-yd-dubbing-state') || state),
      clicked: !!control && req.action === 'switch' })
  })
})()
