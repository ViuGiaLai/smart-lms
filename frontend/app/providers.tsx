'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import dynamic from 'next/dynamic'
import { Suspense, useEffect, useState } from 'react'
import { AuthProvider, useAuth } from '@/lib/auth-context'
import { StudyPlayerProvider } from '@/components/course/StudyPlayer'
import { AuthModal } from '@/components/auth/AuthModal'

// Devtools chỉ tải khi thực sự cần (môi trường dev) để không làm nặng bundle.
const ReactQueryDevtools = dynamic(
  () =>
    import('@tanstack/react-query-devtools').then((mod) => mod.ReactQueryDevtools),
  { ssr: false }
)

export function Providers({ children }: { children: React.ReactNode }) {
  return <AuthProvider><SessionBoundary>{children}</SessionBoundary></AuthProvider>
}

function SessionBoundary({children}: {children: React.ReactNode}) {
  const {user} = useAuth()
  return <SessionQueries key={user ? user.id + ':' + user.role : 'guest'}>{children}</SessionQueries>
}

function SessionQueries({children}: {children: React.ReactNode}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            retry: 1,
            refetchOnWindowFocus: false,
          },
        },
      })
  )

  return (
    <QueryClientProvider client={queryClient}>
        <ConnectionStatus />
        <StudyPlayerProvider>{children}</StudyPlayerProvider>
        <Suspense fallback={null}><AuthModal /></Suspense>
        {process.env.NODE_ENV === 'development' && process.env.NEXT_PUBLIC_QUERY_DEVTOOLS === 'true' && (
          <ReactQueryDevtools initialIsOpen={false} />
        )}
    </QueryClientProvider>
  )
}

function ConnectionStatus() {
  const [offline, setOffline] = useState(false)
  useEffect(() => {
    const check = () => setOffline(!navigator.onLine)
    check()
    window.addEventListener('online', check)
    window.addEventListener('offline', check)
    return () => {
      window.removeEventListener('online', check)
      window.removeEventListener('offline', check)
    }
  }, [])
  return offline ? <div role="status" className="pointer-events-none fixed inset-x-3 bottom-3 z-[100] mx-auto w-fit max-w-md rounded-lg bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-950 shadow">
    Mất kết nối. Giữ trang này mở và kiểm tra lại trạng thái lưu khi có mạng.
  </div> : null
}
