// Only the requested, user-initiated action is forwarded. No access to
// account data, preferences, lesson text, tabs or the extension's storage.
(() => {
  if (window !== window.top || !['http://localhost:3000', 'http://127.0.0.1:3000'].includes(location.origin)) return
  document.addEventListener('click', async event => {
    if (!event.isTrusted || !/^\/courses\/[^/]+\/learn\/?$/.test(location.pathname)) return
    const button = event.target.closest?.('button[data-smarttutor-dubbing]')
    if (!button || !chrome.runtime?.id) return
    event.preventDefault()
    try {
      const result = await chrome.runtime.sendMessage({ type: 'openPopupPage', timestamp: Date.now() })
      if (result?.success) return
    } catch {}
    button.dispatchEvent(new Event('smarttutor-open-failed', { bubbles: true }))
  }, true)
})()
