// Read cues in this lesson's YouTube iframe. No network or storage.
(() => {
  if (window === window.top || window.parent !== window.top) return
  const allowed = new Set(['http://localhost:3000', 'http://127.0.0.1:3000'])
  const id = location.pathname.split('/')[2]
  if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return
  // Both LMS packages may be installed. One shared DOM marker owns the CC
  // change. Restore only a change we made, never a later learner choice.
  const marker = 'smarttutor-lesson-cc'
  let lease, expiry, lastReveal = 0
  function reveal() {
    document.querySelector('#movie_player')?.dispatchEvent(new MouseEvent('mousemove', {bubbles:true, clientX:20, clientY:20}))
  }
  const selector = '.ytmClosedCaptioningButtonButton, .ytp-subtitles-button, button[class*="ClosedCaptioningButton"][aria-pressed]'
  const ccButton = () => Array.from(document.querySelectorAll(selector)).find(b => !b.disabled && b.getAttribute('aria-disabled') !== 'true')
  function release(restore = true) {
    clearTimeout(expiry)
    if (lease?.isConnected) {
      if (!ccButton()) reveal()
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
    if (event.type === 'click' ? !event.target.closest?.(selector) :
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
    if (!ccButton() && Date.now() - lastReveal > 3000) {
      lastReveal = Date.now()
      reveal()
    }
    const button = ccButton()
    if (!button || button.disabled || button.getAttribute('aria-disabled') === 'true' ||
        (button.getAttribute('aria-pressed') ?? (button.matches('.ytmClosedCaptioningButtonButton') ? 'false' : 'unknown')) !== 'false' || !video.readyState) return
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
        !['native-cc', 'lesson-cc', 'release-cc', 'read-track', 'start-captions', 'read-captions'].includes(req.action) ||
        typeof req.token !== 'string' || req.token.length > 80) return
    const send = fields => window.parent.postMessage({
      type: 'smarttutor.frame.response', token: req.token, videoId: id, ...fields
    }, event.origin)
    if (req.action === 'release-cc') { release(); return send({ready:true}) }
    const videos = Array.from(document.querySelectorAll('video.html5-main-video'))
    const video = videos.find(v => v.readyState && !v.paused) || videos.find(v => v.readyState) || videos[0]
    if (!video || video.seeking || document.querySelector('.ad-showing,.ad-interrupting'))
      return send({error:'not-ready'})
    const visible = element => element.getClientRects().length && getComputedStyle(element).visibility !== 'hidden'
    const text = selector => Array.from(document.querySelectorAll(selector))
      .filter(visible).map(node => node.innerText).join(' ').replace(/\s+/g,' ').trim().slice(0, 500)
    // Dubbing 4.8.1 keeps all VTTCues on a hidden HTML TextTrack when its overlay is off.
    const tracks = Array.from(video.textTracks).reverse()
    function cueText(cue) {
      return (cue.getCueAsHTML?.().textContent || cue.text || '').replace(/\s+/g, ' ').trim().slice(0, 500)
    }
    function extractTrackCues(match) {
      for (const track of tracks) {
        if (!match(track) || track.mode === 'disabled') continue
        const list = track.cues
        if (!list || !list.length) continue
        const items = []
        for (let i = 0; i < list.length && items.length < 12000; i++) {
          const cue = list[i]
          const start = Math.floor(Number(cue.startTime))
          const end = Math.ceil(Number(cue.endTime))
          if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start) continue
          const line = cueText(cue)
          if (line) items.push({start, end: Math.max(start + 1, end), text: line})
        }
        if (items.length) return items
      }
      return null
    }
    function current(match) {
      for (const track of tracks) {
        if (!match(track) || track.mode === 'disabled') continue
        const lines = []
        for (const cue of Array.from(track.activeCues || [])) {
          if (cue.startTime <= video.currentTime && video.currentTime < cue.endTime) {
            const line = cueText(cue)
            if (line) lines.push(line)
          }
        }
        const result = lines.join(' ').replace(/\s+/g, ' ').trim().slice(0, 500)
        if (result) return result
      }
      return ''
    }
    const translatedCues = req.action === 'native-cc' ? null : extractTrackCues(t => t.label === 'youtube-dubbing')
    const translated = req.action === 'native-cc' ? '' : current(t => t.label === 'youtube-dubbing') ||
      text('[data-yd-subtitle-overlay-wrapper]') || (translatedCues?.[0]?.text || '')
    const hasTranslated = Boolean(translated || translatedCues?.length)
    const originalCues = hasTranslated ? null :
      extractTrackCues(t => t.label.startsWith('youtube-dubbing-origin-')) ||
      extractTrackCues(t => t.label !== 'youtube-dubbing' && (t.kind === 'captions' || t.kind === 'subtitles'))
    const original = hasTranslated ? '' : current(t => t.label.startsWith('youtube-dubbing-origin-')) ||
      current(t => t.label !== 'youtube-dubbing' && (t.kind === 'captions' || t.kind === 'subtitles')) ||
      text('.ytp-caption-segment') || (originalCues?.[0]?.text || '')
    const fullCues = hasTranslated ? translatedCues : originalCues
    if (req.action === 'lesson-cc' || req.action === 'native-cc') requestNative(video, tracks.filter(t => t.label !== 'youtube-dubbing'), translated || original)
    const state = document.querySelector(selector)?.getAttribute('aria-disabled') === 'true'
      ? 'unavailable' : video.paused ? 'paused' : 'playing'
    send({
      state,
      second: Math.floor(video.currentTime),
      caption: translated || original,
      ...(fullCues?.length ? {cues: fullCues} : {}),
      provider: hasTranslated ? 'Dubbing' : 'CC',
      ready: true,
    })
  })
})()
