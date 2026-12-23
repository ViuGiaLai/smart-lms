import axios from 'axios'
import { clearAuthCookie, setAuthCookie } from './auth-cookie'

export const API_BASE_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/$/, '')

export function sessionKey() {
  if (typeof window === 'undefined') return ''
  try {
    const user = JSON.parse(localStorage.getItem('currentUser') || 'null')
    return user ? user.id + ':' + user.role + ':' + (localStorage.getItem('loginId') || '') : ''
  } catch { return '' }
}

function expire(): never {
  for (const name of ['accessToken','refreshToken','currentUser','loginId']) localStorage.removeItem(name)
  clearAuthCookie()
  window.dispatchEvent(new Event('auth-change'))
  const { pathname, search, hash } = window.location
  if (!new URLSearchParams(search).has('auth')) {
    window.location.replace('/?auth=login&next='+encodeURIComponent(pathname+search+hash))
  }
  throw new Error('Vui lòng đăng nhập lại.')
}

let refresh: {key: string; promise: Promise<string>} | undefined

export async function renewSession(key: string, previous: string) {
  if (!key || key !== sessionKey()) throw new Error('Phiên đăng nhập đã thay đổi.')
  const token = localStorage.getItem('accessToken')
  if (token && previous && previous !== token) return token
  if (refresh?.key === key) return refresh.promise
  const secret = localStorage.getItem('refreshToken')
  if (!secret) return expire()
  const promise = (async () => {
    try {
      const res = await axios.post(API_BASE_URL+'/api/v1/auth/refresh', {refreshToken: secret}, {timeout: 12000})
      if (key !== sessionKey()) throw new Error('Phiên đăng nhập đã thay đổi.')
      const data = res.data.data ?? res.data
      const access = data.accessToken || data.access_token
      if (!access) throw new Error('Không nhận được phiên đăng nhập.')
      localStorage.setItem('accessToken', access)
      const next = data.refreshToken || data.refresh_token
      if (next) localStorage.setItem('refreshToken', next)
      setAuthCookie(access)
      return access as string
    } catch (err) {
      if (key === sessionKey() && localStorage.getItem('refreshToken') === secret &&
          axios.isAxiosError(err) && [400,401,403].includes(err.response?.status ?? 0)) return expire()
      throw err
    }
  })()
  refresh = {key,promise}
  try { return await promise } finally { if (refresh?.promise === promise) refresh = undefined }
}

// Preserve streaming responses and FormData while sharing the Axios renewal flight.
export async function lmsFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (new URL(url, location.href).origin !== new URL(API_BASE_URL, location.href).origin)
    throw new Error('Địa chỉ API không hợp lệ.')
  const key = sessionKey()
  const token = localStorage.getItem('accessToken')
  const send = async (access: string | null) => {
    if (key !== sessionKey()) throw new Error('Phiên đăng nhập đã thay đổi.')
    const headers = new Headers(init.headers)
    if (access) headers.set('Authorization', 'Bearer '+access)
    else headers.delete('Authorization')
    const response = await fetch(url, {...init,headers})
    if (key !== sessionKey()) throw new Error('Phiên đăng nhập đã thay đổi.')
    return response
  }
  const response = await send(token)
  if (!key || response.status !== 401 || init.signal?.aborted) return response
  return send(await renewSession(key, token || ''))
}
