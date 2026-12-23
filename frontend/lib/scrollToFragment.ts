// React ref for sections that mount after Next.js has handled the initial URL.
export function scrollToFragment(node: HTMLElement | null) {
  if (!node || window.location.hash !== '#' + node.id) return
  requestAnimationFrame(() => {
    if (node.isConnected && window.location.hash === '#' + node.id && !document.querySelector('[role="dialog"]')) {
      node.scrollIntoView({block:'start'})
    }
  })
}
