"use client"
import { ActionFeedback } from '@/components/ui/workspace-action'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useAuth } from '@/lib/auth-context'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'

type Ticket = { id: number; name: string; subject: string; message: string; response: string | null; created_at: string }
type Page = { data: Ticket[]; nextBefore: number | null }

export function SupportPanel() {
  const {user} = useAuth()
  const [state, setState] = useState('open')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  useEffect(() => { if (new URLSearchParams(location.search).get('state') === 'resolved') setState('resolved') }, [])
  const tickets = useInfiniteQuery({queryKey: ['support', user?.id, state], enabled: !!user,
    initialPageParam: null as number | null,
    queryFn: async ({pageParam}) => (await api.get<Page>('/api/v1/support', {params:{state, before:pageParam}})).data,
    getNextPageParam: page => page.nextBefore})
  async function submit(event: FormEvent<HTMLFormElement>, ticket?: Ticket) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const input = Object.fromEntries(new FormData(form))
    setBusy(true); setError(''); setNotice('')
    try {
      if (ticket) await api.put(`/api/v1/support/${ticket.id}/resolve`, input)
      else await api.post('/api/v1/support', input)
      form.reset()
      setNotice(ticket ? 'Đã gửi phản hồi đến người yêu cầu.' : 'Đã gửi yêu cầu hỗ trợ.')
      if (!ticket) setState('open')
      await tickets.refetch()
    } catch (err) { setError(apiMessage(err)) }
    finally { setBusy(false) }
  }
  const admin = user?.role === 'admin'
  return <section id="support" className="scroll-mt-20 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
    <h2 className="text-lg font-semibold">{admin ? 'Xử lý yêu cầu hỗ trợ' : 'Yêu cầu hỗ trợ'}</h2>
    {!user ? <Link href="/?auth=login&next=%2Fhelp" className="text-primary underline">Đăng nhập để gửi và theo dõi yêu cầu</Link> : <>
      {!admin && <form className="space-y-3" onSubmit={event => void submit(event)}>
        <label className="block text-sm">Chủ đề<input name="subject" className={fieldClass} required minLength={3} maxLength={160}/></label>
        <label className="block text-sm">Nội dung<textarea name="message" className={fieldClass} required minLength={5} maxLength={5000}/></label>
        <Button disabled={busy}>Gửi yêu cầu</Button>
      </form>}
      <label className="block text-sm">Trạng thái<select className={fieldClass} value={state} onChange={e => setState(e.target.value)}>
        <option value="open">Đang mở</option><option value="resolved">Đã phản hồi</option></select></label>
      {notice && <ActionFeedback message={notice} />}
      {error && <ActionFeedback message={error} error />}
      {tickets.isLoading && <p role="status">Đang tải yêu cầu…</p>}
      {tickets.isError && <Button variant="outline" onClick={() => void tickets.refetch()}>Tải lại yêu cầu</Button>}
      {tickets.data && !tickets.data.pages[0].data.length && <p>Chưa có yêu cầu ở trạng thái này.</p>}
      {tickets.data?.pages.flatMap(page => page.data).map(ticket => <details className="rounded-lg border p-3" key={ticket.id}>
        <summary className="cursor-pointer break-words font-medium">{ticket.subject}</summary>
        <p className="text-sm text-muted-foreground">{ticket.name} · {new Date(ticket.created_at).toLocaleString('vi-VN')}</p>
        <p className="my-2 whitespace-pre-wrap break-words">{ticket.message}</p>
        {ticket.response && <p className="whitespace-pre-wrap break-words"><strong>Phản hồi quản trị viên</strong><br/>{ticket.response}</p>}
        {admin && !ticket.response && <form className="space-y-2" onSubmit={event => void submit(event, ticket)}>
          <label>Phản hồi<textarea className={fieldClass} name="message" required minLength={5} maxLength={5000}/></label>
          <Button disabled={busy}>Gửi phản hồi và đóng yêu cầu</Button>
        </form>}
      </details>)}
      {tickets.hasNextPage && <Button variant="outline" disabled={tickets.isFetchingNextPage} onClick={() => void tickets.fetchNextPage()}>Tải thêm</Button>}
    </>}
  </section>
}
