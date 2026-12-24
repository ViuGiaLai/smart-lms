// Read only the current cue in this lesson's YouTube iframe. No network or storage.
(() => {
  if (window === window.top || window.parent !== window.top) return
  const allowed = new Set(['http://localhost:3000', 'http://127.0.0.1:3000'])
  const id = location.pathname.split('/')[2]
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return
  // Both LMS packages may be installed. One shared DOM marker owns the CC
  // change. Restore only a change we made, never a later learner choice.
  const marker = 'smarttutor-lesson-cc'
  let lease, expiry
  const ccButton = () => document.querySelector('.ytp-subtitles-button')
  function release(restore = true) {
    clearTimeout(expiry)
    if (lease?.isConnected) {
      const button = ccButton()
      if (restore && lease.dataset.mode === 'hidden' && button?.getAttribute('aria-pressed') === 'true') button.click()
      lease.remove()
    }
    lease = null
  }
  function heartbeat() {
    clearTimeout(expiry)
    expiry = setTimeout(release, 8000)
  }
  function manual(event) {
    if (!event.isTrusted || !lease?.isConnected) return
    if (event.type === 'click' ? !event.target.closest?.('.ytp-subtitles-button') :
        event.key?.toLowerCase() !== 'c' || event.ctrlKey || event.altKey || event.metaKey) return
    lease.dataset.mode = 'manual'
    lease.textContent = ''
  }
  document.addEventListener('click', manual, true)
  document.addEventListener('keydown', manual, true)
  window.addEventListener('pagehide', () => release())
  function requestNative(video, tracks, hasText) {
    if (lease?.isConnected) { heartbeat(); return }
    if (document.getElementById(marker) || hasText ||
        tracks.some(t => t.mode !== 'disabled' && t.cues?.length && ['subtitles','captions'].includes(t.kind))) return
    const button = ccButton()
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true' ||
        button.getAttribute('aria-pressed') !== 'false' || !video.readyState) return
    lease = document.createElement('style')
    lease.id = marker
    lease.dataset.mode = 'hidden'
    lease.textContent = '.ytp-caption-window-container,.ytp-caption-segment{opacity:0!important}'
    document.head.appendChild(lease)
    heartbeat()
    button.click()
    // The player can still be initializing, or a video can have no CC.
    const owned = lease
    setTimeout(() => {
      if (owned === lease && owned.dataset.mode === 'hidden' && ccButton()?.getAttribute('aria-pressed') === 'false')
        release(false)
    }, 3500)
  }
  window.addEventListener('message', event => {
    const req = event.data
    if (event.source !== window.parent || !allowed.has(event.origin) ||
        req?.type !== 'smarttutor.frame.request' || req.videoId !== id ||
        !['lesson-cc', 'release-cc', 'read-track', 'start-captions', 'read-captions'].includes(req.action) ||
        typeof req.token !== 'string' || req.token.length > 80) return
    const send = fields => window.parent.postMessage({
      type: 'smarttutor.frame.response', token: req.token, videoId: id, ...fields
    }, event.origin)
    if (req.action === 'release-cc') { release(); return send({ready:true}) }
    const video = document.querySelector('video.html5-main-video')
    if (!video || video.seeking || document.querySelector('.ad-showing,.ad-interrupting'))
      return send({error:'not-ready'})
    const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden'
    const text = selector => Array.from(document.querySelectorAll(selector))
      .filter(visible).map(node => node.innerText).join(' ').replace(/\s+/g,' ').trim().slice(0, 500)
    // Dubbing 4.8.1 keeps its VTTCues on a hidden HTML track when its
    // overlay is off. Do not start Dubbing or change its display mode.
    const tracks = Array.from(video.textTracks).reverse()
    function current(match) {
      for (const track of tracks) {
        if (!match(track) || track.mode === 'disabled') continue
        const lines = []
        for (const cue of Array.from(track.activeCues || [])) {
          if (cue.startTime <= video.currentTime && video.currentTime < cue.endTime) {
            const line = cue.getCueAsHTML?.().textContent || cue.text
            if (line) lines.push(line)
          }
        }
        const result = lines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 500)
        if (result) return result
      }
      return ''
    }
    const translated = current(t => t.label === 'youtube-dubbing') ||
      text('[data-yd-subtitle-overlay-wrapper]')
    const original = translated ? '' : current(t => t.label.startsWith('youtube-dubbing-origin-')) ||
      current(t => t.kind === 'captions' || t.kind === 'subtitles') || text('.ytp-caption-segment')
    if (req.action === 'lesson-cc') requestNative(video, tracks, translated || original)
    send({second: Math.floor(video.currentTime), caption: translated || original,
      provider: translated ? 'Dubbing' : 'CC', ready: true})
  })
})()
