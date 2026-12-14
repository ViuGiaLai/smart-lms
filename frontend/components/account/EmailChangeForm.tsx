'use client'

import { useState } from 'react'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { apiMessage, fieldClass } from './AcademicSelect'

export function EmailChangeForm() {
  const { user } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  return <form id="email" className="scroll-mt-20 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5" onSubmit={async (event) => {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await api.post('/api/v1/auth/email-change', { email: data.get('email'), currentPassword: data.get('password') })
      form.reset()
      setNotice('Đã gửi liên kết xác minh đến địa chỉ mới. Liên kết có hiệu lực trong 30 phút.')
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }}>
    <h2 className="text-lg font-semibold">Đổi địa chỉ email</h2>
    {user?.email && <p className="break-all text-sm text-muted-foreground">Email hiện tại · {user.email}</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm font-medium">Email mới<input name="email" type="email" className={fieldClass} required maxLength={255} autoComplete="email" /></label>
      <label className="space-y-1 text-sm font-medium">Mật khẩu hiện tại<input name="password" type="password" className={fieldClass} required maxLength={128} autoComplete="current-password" /></label>
    </div>
    {error && <ErrorState message={error} />}
    {notice && <p role="status" className="text-sm">{notice}</p>}
    <Button disabled={busy}>{busy ? 'Đang gửi…' : 'Gửi thư xác minh'}</Button>
  </form>
}
