export type VideoFrame = { image: string; second: number; videoId: string }

type Response = { state?: string; ready?: boolean; dubbing?: boolean; clicked?: boolean; error?: string } & Partial<VideoFrame>

export function videoRequest(videoId: string, action: 'ping' | 'capture' | 'toggle-dubbing' | 'status' | 'switch'): Promise<Response> {
  const frame = document.querySelector<HTMLIFrameElement>('.study-player:not(.mini) iframe')
  const target = frame?.contentWindow
  if (!frame || !target || !frame.src) return Promise.resolve({ error: 'not-ready' })
  const url = new URL(frame.src)
  if (
    !['https://www.youtube.com', 'https://www.youtube-nocookie.com'].includes(url.origin) ||
    url.pathname.split('/')[2] !== videoId
  )
    return Promise.resolve({ error: 'not-ready' })
  const channel = action === 'status' || action === 'switch' ? 'smarttutor.dubbing' : 'smarttutor.frame'
  return new Promise((resolve) => {
    const token = crypto.randomUUID()
    function finish(reply: Response) {
      window.removeEventListener('message', receive)
      clearTimeout(timer)
      resolve(reply)
    }
    function receive(event: MessageEvent) {
      const data = event.data
      if (
        event.origin !== url.origin ||
        event.source !== target ||
        data?.type !== channel + '.response' ||
        data.token !== token ||
        data.videoId !== videoId
      )
        return
      if (!frame?.isConnected || frame.contentWindow !== target) return finish({ error: 'not-ready' })
      if (
        action === 'capture' &&
        !data.error &&
        (typeof data.image !== 'string' ||
          data.image.length > 990000 ||
          !data.image.startsWith('data:image/jpeg;base64,') ||
          !Number.isInteger(data.second) ||
          data.second < 0)
      )
        return finish({ error: 'invalid' })
      finish(data)
    }
    const timer = window.setTimeout(() => finish({ error: 'missing' }), action === 'capture' ? 1900 : 700)
    window.addEventListener('message', receive)
    target.postMessage({ type: channel + '.request', videoId, token, action }, url.origin)
  })
}
