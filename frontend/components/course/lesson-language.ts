// Dubbing 4.8.1 publicly exposes images/* in its manifest. This check is
// independent of SmartTutor's optional content script in the YouTube frame.
const icon = 'chrome-extension://oglffgiaiekgeicdgkdlnlkhliajdlja/images/default_play_btn.png'

export function dubbingPresent(): Promise<boolean> {
  return new Promise(resolve => {
    const image = new Image()
    function finish(found: boolean) {
      clearTimeout(timer)
      image.onload = image.onerror = null
      resolve(found)
    }
    const timer = setTimeout(() => finish(false), 1500)
    image.onload = () => finish(true)
    image.onerror = () => finish(false)
    image.src = icon
  })
}

export function dubbingState(installed: boolean, playerButton: boolean) {
  return playerButton ? 'connected' : installed ? 'installed' : 'unknown'
}

// Dubbing 4.8.1 exposes these two actions in its own open sidebar.
// Query at click time: Chrome may mount it after the video or replace it on navigation.
export function dubbingButton(action: 'open-settings' | 'start-dubbing') {
  const root = document.querySelector('yd-sidebar')?.shadowRoot
  return root?.querySelector<HTMLButtonElement>(
    `button.yd-mobile-quick-menu-item[data-mobile-action="${action}"]`
  ) ?? null
}

export function invokeDubbing(action: 'open-settings' | 'start-dubbing') {
  const button = dubbingButton(action)
  if (!button || button.disabled || !button.isConnected) return false
  button.click()
  return true
}
