'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { PublicShell } from '@/components/layout/PublicShell'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { apiMessage } from '@/components/account/AcademicSelect'
import { useAuth } from '@/lib/auth-context'
import api from '@/lib/api'

export default function VerifyEmailPage() {
  const { user, logout } = useAuth()
  const [token, setToken] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [complete, setComplete] = useState(false)
  useEffect(() => { setToken(window.location.hash.slice(1)) }, [])
  return <PublicShell>
    <section className="mx-auto my-16 w-[calc(100%-2rem)] max-w-lg space-y-4 rounded-xl border border-border hero-surface p-8 text-center shadow-sm">
      <div aria-hidden className="mx-auto h-12 w-12 bg-[url(/smarttutor-mark.svg)] bg-cover" />
      <h1 className="text-xl font-semibold">Xác minh địa chỉ email mới</h1>
      {complete ? <>
        <p role="status" className="text-sm">Đã xác minh email mới. Hãy dùng địa chỉ này để đăng nhập.</p>
        <Button asChild><Link href="/?auth=login">Đăng nhập</Link></Button>
      </> : <>
        {error && <ErrorState message={error} />}
        {token === '' && <p className="text-sm text-muted-foreground">Mở liên kết trong thư xác minh để tiếp tục.</p>}
        {token && <Button disabled={busy} onClick={async () => {
          setBusy(true)
          setError('')
          try {
            await api.post('/api/v1/auth/email-change/confirm', { token })
            window.history.replaceState(window.history.state, '', window.location.pathname)
            setComplete(true)
            if (user) await logout({ localOnly: true })
          } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
        }}>{busy ? 'Đang xác minh…' : 'Xác nhận email mới'}</Button>}
      </>}
    </section>
  </PublicShell>
}
