'use client'

import Link from 'next/link'
import { notFound, useParams, useRouter } from 'next/navigation'
import { useState } from 'react'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { Profile } from '@/components/account/Profile'
import { EmailChangeForm } from '@/components/account/EmailChangeForm'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'

const input = 'mt-1 block w-full rounded-md border border-input bg-background px-3 py-2 text-base'
const sections = { profile: 'Thông tin cá nhân', settings: 'Cài đặt và bảo mật', notifications: 'Thông báo' } as const

function message(error: unknown) {
  const detail = (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === 'string' ? detail : 'Chưa thể thực hiện thao tác. Kiểm tra thông tin và thử lại.'
}

function Security() {
  const { logout } = useAuth()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return (
    <form className="space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5" onSubmit={async (event) => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      setError('')
      if (data.get('newPassword') !== data.get('confirm')) { setError('Mật khẩu xác nhận không khớp.'); return }
      setBusy(true)
      try {
        await api.post('/api/v1/auth/change-password', { currentPassword: data.get('current'), newPassword: data.get('newPassword') })
        await logout()
        router.replace('/?auth=login&passwordChanged=1')
      } catch (error) {
        setError(message(error))
      } finally {
        setBusy(false)
      }
    }}>
      <h2 className="text-lg font-semibold">Đổi mật khẩu</h2>
      <p className="text-sm text-muted-foreground">Sau khi đổi mật khẩu, bạn cần đăng nhập lại trên các thiết bị.</p>
      {error && <ErrorState message={error} />}
      <label className="block text-sm">Mật khẩu hiện tại<input name="current" type="password" className={input} required maxLength={128} autoComplete="current-password" /></label>
      <label className="block text-sm">Mật khẩu mới<input name="newPassword" type="password" className={input} required minLength={8} maxLength={72} autoComplete="new-password" /></label>
      <label className="block text-sm">Xác nhận mật khẩu mới<input name="confirm" type="password" className={input} required autoComplete="new-password" /></label>
      <Button disabled={busy}>{busy ? 'Đang lưu…' : 'Đổi mật khẩu'}</Button>
      <Link href="/privacy" className="block text-sm underline">Chính sách quyền riêng tư</Link>
    </form>
  )
}

interface Notice { id: number; title: string; href: string; read: boolean; createdAt: string }

function Inbox() {
  const { user } = useAuth()
  const [unread, setUnread] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cache = useQueryClient()
  const router = useRouter()
  const inbox = useInfiniteQuery({
    queryKey: ['notifications', user?.id, 'inbox', unread],
    enabled: !!user, staleTime: 0, refetchOnWindowFocus: true,
    initialPageParam: null as number | null,
    queryFn: async ({pageParam, signal}) => (await api.get<{data: Notice[]; nextBefore: number | null}>(
      '/api/v1/notifications', {params: {before: pageParam, unread}, signal})).data,
    getNextPageParam: page => page.nextBefore,
  })
  const items = inbox.data?.pages.flatMap(page => page.data) ?? []
  async function change(item?: Notice, open = false) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      if (!item) await api.post('/api/v1/notifications/read-all')
      else if (!open || !item.read) await api.patch('/api/v1/notifications/' + item.id + (item.read ? '/unread' : '/read'))
      const refresh = cache.invalidateQueries({queryKey: ['notifications', user?.id]})
      if (open && item) router.push(item.href)
      else await refresh
    } catch (reason) { setError(message(reason)) } finally { setBusy(false) }
  }
  return (
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        {[false, true].map(value => <Button key={String(value)} size="sm" aria-pressed={value === unread}
          variant={value === unread ? 'default' : 'outline'} disabled={busy}
          onClick={() => {setError('');setUnread(value)}}>{value ? 'Chưa đọc' : 'Tất cả'}</Button>)}
        <Button size="sm" variant="ghost" className="sm:ml-auto" disabled={busy || !items.length}
          onClick={() => void change()}>Đánh dấu tất cả đã đọc</Button>
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
      {inbox.isError && <ErrorState message={message(inbox.error)} actionLabel="Tải lại" onAction={() => void inbox.refetch()} />}
      {inbox.isLoading && <p role="status">Đang tải thông báo…</p>}
      {inbox.isSuccess && !items.length && <p role="status">{unread ? 'Bạn đã đọc hết thông báo.' : 'Chưa có thông báo.'}</p>}
      <ul className="divide-y divide-border">
        {items.map(item => <li key={item.id} className="flex flex-wrap items-center gap-2 py-3">
          <button type="button" disabled={busy} className="min-w-0 flex-1 basis-56 break-words text-left hover:underline"
            onClick={() => void change(item, true)}>
            <span className={item.read ? 'text-foreground' : 'font-semibold text-primary'}>
              {!item.read && <span aria-label="Chưa đọc">● </span>}{item.title}
            </span>
            <time className="mt-1 block text-xs text-muted-foreground" dateTime={item.createdAt}>
              {new Date(item.createdAt).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'})}
            </time>
          </button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void change(item)}>
            {item.read ? 'Đánh dấu chưa đọc' : 'Đánh dấu đã đọc'}
          </Button>
        </li>)}
      </ul>
      {inbox.hasNextPage && <Button variant="outline" disabled={busy || inbox.isFetching} onClick={() => void inbox.fetchNextPage()}>Tải thêm</Button>}
    </section>
  )
}

export default function AccountPage() {
  const { section } = useParams<{ section: string }>()
  if (section !== 'profile' && section !== 'settings' && section !== 'notifications') notFound()
  return <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title={sections[section]} />
    <div className="min-w-0 space-y-4">
    <nav aria-label="Tài khoản" className="flex flex-wrap gap-2 rounded-xl border bg-card p-2">
      {Object.entries(sections).map(([page, label]) => <Button key={page} asChild variant={page === section ? 'default' : 'outline'}>
        <Link href={`/account/${page}`} aria-current={page === section ? 'page' : undefined}>{label}</Link>
      </Button>)}
    </nav>
      <div className="min-w-0 space-y-5">
    {section === 'profile' ? <Profile /> : section === 'settings' ? <><EmailChangeForm /><Security /></> : <Inbox />}
      </div>
    </div>
  </div>
}
