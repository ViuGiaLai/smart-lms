export type VideoFrame = { image: string; second: number; videoId: string }

export type BridgeCue = { start: number; end: number; text: string }

type Response = { caption?: string; cues?: BridgeCue[]; provider?: string; state?: string; ready?: boolean; dubbing?: boolean; clicked?: boolean; error?: string } & Partial<VideoFrame>

export function videoRequest(videoId: string, action: 'subtitle-only' | 'end-subtitles' | 'native-cc' | 'lesson-cc' | 'release-cc' | 'read-track' | 'read-captions' | 'ping' | 'capture' | 'toggle-dubbing' | 'status' | 'switch'): Promise<Response> {
  const frame = document.querySelector<HTMLIFrameElement>('.study-player:not(.mini) iframe')
  const target = frame?.contentWindow
  if (!frame || !target || !frame.src) return Promise.resolve({ error: 'not-ready' })
  const url = new URL(frame.src)
  if (
    !['https://www.youtube.com', 'https://www.youtube-nocookie.com'].includes(url.origin) ||
    url.pathname.split('/')[2] !== videoId
  )
    return Promise.resolve({ error: 'not-ready' })
  const channel = ['status','switch','subtitle-only','end-subtitles'].includes(action) ? 'smarttutor.dubbing' : 'smarttutor.frame'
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

export async function controls(videoId: string) {
  const [direct, frame] = await Promise.all([videoRequest(videoId, 'status'), videoRequest(videoId, 'ping')])
  if (direct.dubbing) return { action: 'switch' as const, state: direct.state || 'idle' }
  if (frame.dubbing) return { action: 'toggle-dubbing' as const, state: frame.state || 'legacy' }
  return { action: null, state: direct.state || frame.state || (direct.error ? 'missing' : 'waiting') }
}
