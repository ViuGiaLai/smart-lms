'use client'

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  ReactNode,
} from 'react'
import {
  clearAuthCookie,
  setAuthCookie,
  syncAuthCookieFromStorage,
} from './auth-cookie'

export interface AuthUser {
  id: string
  name?: string
  fullName?: string
  email?: string
  role?: 'student' | 'instructor' | 'admin'
  avatarUrl?: string
  isActive?: boolean
}

interface AuthContextType {
  user: AuthUser | null
  isLoading: boolean
  isAuthenticated: boolean
  login: (user: AuthUser, accessToken: string, refreshToken: string) => void
  logout: (options?: { localOnly?: boolean }) => Promise<void>
  refreshUser: (changes?: Partial<AuthUser>) => Promise<void>
}

const AuthContext = createContext<AuthContextType | undefined>(undefined)

const AUTH_CHANGE_EVENT = 'auth-change'

/** Subscribe to every source that can change the stored session. */
function subscribeToAuth(callback: () => void) {
  window.addEventListener(AUTH_CHANGE_EVENT, callback)
  window.addEventListener('storage', callback)
  return () => {
    window.removeEventListener(AUTH_CHANGE_EVENT, callback)
    window.removeEventListener('storage', callback)
  }
}

/**
 * Snapshot is a primitive string so `useSyncExternalStore` can compare it
 * safely and re-render synchronously right after hydration. Reads localStorage
 * directly, which removes the previous "checking permission" flash.
 */
function getAuthSnapshot(): string {
  try {
    const token = localStorage.getItem('accessToken')
    const rawUser = localStorage.getItem('currentUser')
    return `${token ? '1' : '0'}::${rawUser || ''}`
  } catch {
    return '0::'
  }
}

function getServerAuthSnapshot(): string {
  return '0::'
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const snapshot = useSyncExternalStore(
    subscribeToAuth,
    getAuthSnapshot,
    getServerAuthSnapshot
  )

  const user = useMemo<AuthUser | null>(() => {
    const rawUser = snapshot.slice(snapshot.indexOf('::') + 2)
    if (!rawUser) return null
    try {
      return JSON.parse(rawUser) as AuthUser
    } catch {
      return null
    }
  }, [snapshot])

  const login = useCallback(
    (userData: AuthUser, accessToken: string, refreshToken: string) => {
      localStorage.setItem('loginId', crypto.randomUUID?.() ?? String(Date.now()))
      localStorage.setItem('accessToken', accessToken)
      localStorage.setItem('refreshToken', refreshToken)
      localStorage.setItem('currentUser', JSON.stringify(userData))
      // Ghi cookie để Next.js middleware đọc được ở server-side.
      setAuthCookie(accessToken)
      window.dispatchEvent(new Event(AUTH_CHANGE_EVENT))
    },
    []
  )

  // Phiên tạo trước khi có middleware chỉ nằm trong localStorage. Đồng bộ lại
  // cookie ngay sau khi tải trang để người dùng không bị đẩy về /login.
  useEffect(() => {
    syncAuthCookieFromStorage()
  }, [])

  const logout = useCallback(async (options?: { localOnly?: boolean }) => {
    const loginId = localStorage.getItem('loginId')
    // Thu hồi token phía server trước khi xóa phiên cục bộ, để token cũ
    // không còn dùng được đến khi hết hạn. Lỗi mạng không chặn đăng xuất.
    try {
      if (!options?.localOnly) {
        const { authApi } = await import('@/lib/api')
        await authApi.logout()
      }
    } catch {
      /* bỏ qua: vẫn xóa phiên cục bộ bên dưới */
    }
    if (loginId !== localStorage.getItem('loginId')) return
    localStorage.removeItem('loginId')
    localStorage.removeItem('accessToken')
    localStorage.removeItem('refreshToken')
    localStorage.removeItem('currentUser')
    clearAuthCookie()
    window.dispatchEvent(new Event(AUTH_CHANGE_EVENT))
  }, [])

  const refreshUser = useCallback(async (changes?: Partial<AuthUser>) => {
    try {
      const before = localStorage.getItem('currentUser')
      if (!before || !localStorage.getItem('accessToken')) return
      const session = JSON.parse(before) as AuthUser
      const { authApi } = await import('@/lib/api')
      const res = changes ? null : await authApi.getProfile()
      const userData = changes ? { ...session, ...changes } : res?.data?.data || res?.data
      if (userData && localStorage.getItem('currentUser') === before) {
        const { id, name, fullName, email, role, avatarUrl, isActive } = userData as AuthUser
        localStorage.setItem('currentUser', JSON.stringify({ id, name, fullName, email, role, avatarUrl, isActive }))
        window.dispatchEvent(new Event(AUTH_CHANGE_EVENT))
      }
    } catch {
      // Keep the existing user when the refresh request fails.
    }
  }, [])

  const value = useMemo<AuthContextType>(
    () => ({
      user,
      // Session is read synchronously from localStorage, so there is no
      // asynchronous loading phase anymore.
      isLoading: false,
      isAuthenticated: !!user,
      login,
      logout,
      refreshUser,
    }),
    [user, login, logout, refreshUser]
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
