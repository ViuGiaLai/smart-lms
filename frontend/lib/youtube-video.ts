/**
 * Trích xuất YouTube Video ID từ link bất kỳ
 */
export function getYouTubeVideoId(url?: string): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url)
    if (!['https:', 'http:'].includes(parsed.protocol)) return null
    const host = parsed.hostname.replace(/^(www\.|m\.|music\.)/, '')
    const [, action, key] = parsed.pathname.split('/')
    const id = host === 'youtu.be' ? action
      : ['youtube.com','youtube-nocookie.com'].includes(host)
        ? ['embed','shorts','v','live'].includes(action) ? key : parsed.searchParams.get('v')
        : null
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
  } catch { return null }
}
