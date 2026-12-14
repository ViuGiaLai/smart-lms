'use client'

import { showResults } from '@/components/ui/workspace-action'
import { ActionFeedback } from '@/components/ui/workspace-action'
import { confirmAction, requestReason } from '@/components/ui/action-dialog'
import { FormEvent, useState } from 'react'
import Link from 'next/link'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { apiMessage } from '@/components/account/AcademicSelect'
import { useAuth } from '@/lib/auth-context'
import api from '@/lib/api'

type Payment = { id: string; amount: string; method: string; status: string; createdAt: string }
type Order = { id: string; courseId: number; title: string; buyer: string; amount: string; status: string; createdAt: string; earning: string | null; platform: string | null; percent: number | null; payments: Payment[]; refundPending: boolean; refund: { status: string; reason: string; note: string | null } | null }
type Payout = { id: string; name: string; amount: string; status: string; reason: string | null; createdAt: string }
type Finance = { orders: Order[]; totals: { studentCount: number; studentPaid: string; count: number; instructor: string; platform: string; available: string; shortfall: string; pending: string; paid: string }; percent: number; payouts: Payout[]; missingSnapshots: number; courseSummary: {courseId: number; title: string; count: number; instructor: string; platform: string}[]; nextBefore: string | null }
const money = (value: string) => Number(value).toLocaleString('vi-VN') + ' đ'
const date = (value: string) => new Date(value).toLocaleString('vi-VN')
const label: Record<string, string> = { paid: 'Thành công', pending: 'Đang chờ', cancelled: 'Đã hủy', success: 'Thành công', failed: 'Thất bại', approved: 'Đã duyệt', rejected: 'Từ chối', refunded: 'Đã hoàn tiền' }

export default function FinancePage() {
  const { user } = useAuth()
  const cache = useQueryClient()
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [before, setBefore] = useState<string | null>(null)
  const [percent, setPercent] = useState('')
  const role = user?.role
  const query = useQuery({ queryKey: ['finance', user?.id, search, status, before], enabled: !!user,
    queryFn: async () => (await api.get<Finance>('/api/v1/checkout/finance', { params: { search, status, before } })).data })
  const mutation = useMutation({
    mutationFn: async ({ url, body, method }: { url: string; body?: unknown; method?: 'put' }) =>
      method === 'put' ? api.put(url, body) : api.post(url, body),
    onSuccess: () => { void cache.invalidateQueries({ queryKey: ['finance'] }) },
  })
  const data = query.data
  function exportCsv() {
    if (!data) return
    const rows = [['Mã đơn', 'Khóa học', 'Người mua', 'Số tiền Demo', 'Trạng thái', 'Giảng viên', 'Nền tảng'],
      ...data.orders.map(o => [o.id, o.title, o.buyer, o.amount, label[o.status] || o.status, o.earning || '', o.platform || ''])]
    const csv = rows.map(row => row.map(value => '"' + ( /^[=+@\-\t\r]/.test(value) ? "'" + value : value).replaceAll('"', '""') + '"').join(',')).join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = 'giao-dich-demo.csv'; link.click(); URL.revokeObjectURL(url)
  }
  function receipt(order: Order) {
    const payment = order.payments.find(p => p.status === 'success')
    const text = ['BIÊN NHẬN THANH TOÁN DEMO', 'Không phát sinh giao dịch tiền thật',
      'Mã đơn: ' + order.id, 'Khóa học: ' + order.title, 'Số tiền: ' + money(order.amount),
      'Thời gian: ' + (payment ? date(payment.createdAt) : date(order.createdAt)),
      'Phương thức: ' + (payment?.method || 'Không có dữ liệu'), 'Mã giao dịch: ' + (payment?.id || 'Không có dữ liệu')].join('\r\n')
    const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' }))
    const link = document.createElement('a'); link.href = url; link.download = 'bien-nhan-demo-' + order.id + '.txt'; link.click(); URL.revokeObjectURL(url)
  }
  return <DashboardLayout><main className="mx-auto max-w-[1440px] space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title={role === 'student' ? 'Đơn hàng và thanh toán' : role === 'instructor' ? 'Doanh thu giảng viên' : 'Quản lý tài chính'} description="Dữ liệu thanh toán và doanh thu mô phỏng. Không phát sinh tiền thật." />
    {query.isPending && <p>Đang tải dữ liệu…</p>}
    {query.isError && <p role="alert">{apiMessage(query.error)} <button className="underline" onClick={() => query.refetch()}>Thử lại</button></p>}
    {mutation.isError && <ActionFeedback error message={apiMessage(mutation.error)} />}
    {mutation.isSuccess && <ActionFeedback key={mutation.submittedAt} message="Đã lưu thay đổi." />}
    {data && <>
      {role === 'student' && <div className="grid gap-3 sm:grid-cols-2">{[['Đơn hàng thành công', String(data.totals.studentCount)], ['Tổng thanh toán Demo', money(data.totals.studentPaid)]].map(([title, value]) => <div key={title} className="hero-surface rounded-xl border p-5"><p className="text-sm text-muted-foreground">{title}</p><p className="mt-2 text-2xl font-bold tabular-nums">{value}</p></div>)}</div>}
      {role !== 'student' && <div className="grid gap-3 sm:grid-cols-3">
        {[['Giao dịch đã ghi nhận', String(data.totals.count)], ['Doanh thu giảng viên', money(data.totals.instructor)],
          [role === 'admin' ? 'Doanh thu nền tảng' : 'Số dư khả dụng', money(role === 'admin' ? data.totals.platform : data.totals.available)]].map(([title,value]) =>
          <div key={title} className="hero-surface rounded-xl border p-5"><p className="text-sm text-muted-foreground">{title}</p><p className="mt-2 text-2xl font-bold tabular-nums">{value}</p></div>)}
      </div>}
      <div className={role === 'student' ? 'space-y-4' : 'grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]'}>
      <section tabIndex={-1} id="order-results" className="space-y-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-semibold">Đơn hàng và giao dịch</h2><Button variant="outline" onClick={exportCsv}>Xuất CSV trang này</Button></div>
        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"><input aria-label="Tìm mã đơn hoặc khóa học" value={search} onChange={e=>{setSearch(e.target.value);setBefore(null)}} placeholder="Tìm mã đơn hoặc khóa học" className="min-w-0 flex-1 rounded border p-2" />
          <select aria-label="Trạng thái" value={status} onChange={e=>{setStatus(e.target.value);setBefore(null)}} className="rounded-md border bg-card p-2.5"><option value="">Tất cả trạng thái</option><option value="paid">Thành công</option><option value="pending">Đang chờ</option><option value="cancelled">Đã hủy</option><option value="refund_pending">Chờ duyệt hoàn tiền</option><option value="refunded">Đã hoàn tiền</option><option value="failed">Có giao dịch thất bại</option></select></div>
        {!data.orders.length && <p className="text-sm text-muted-foreground">Không có đơn hàng phù hợp.</p>}
        <div className="divide-y">{data.orders.map(o=><article key={o.id} className="space-y-2 py-4">
          <div className="flex flex-wrap justify-between gap-2"><div><p className="text-base font-semibold">{o.title}</p><p className="break-all text-xs text-muted-foreground">Đơn {o.id} · {date(o.createdAt)}{role === 'admin' && ' · ' + o.buyer}</p></div><p className="text-base font-semibold">{money(o.amount)} · {label[o.status]}</p></div>
          {role !== 'student' && ['paid', 'refunded'].includes(o.status) && <p className="text-sm">{o.earning === null ? 'Giao dịch cũ chưa có tỷ lệ chia được ghi nhận.' : (o.status === 'refunded' ? 'Đã điều chỉnh giảng viên −' : 'Giảng viên +') + money(o.earning) + (o.status === 'refunded' ? ' · Nền tảng −' : ' · Nền tảng +') + money(o.platform || '0') + ' · Tỷ lệ ' + o.percent + '%'}</p>}
          <details className="text-sm"><summary className="cursor-pointer">Chi tiết giao dịch ({o.payments.length})</summary>{o.payments.map(p=><p key={p.id} className="break-all py-1">{date(p.createdAt)} · {p.method} · {label[p.status]} · {money(p.amount)} · {p.id}</p>)}</details>
          {o.refund && <p className="text-sm">Yêu cầu hoàn tiền: {label[o.refund.status]} · {o.refund.reason}{o.refund.note && ' · ' + o.refund.note}</p>}
          {role === 'instructor' && o.refundPending && <p className="text-sm text-muted-foreground">Đang chờ admin xử lý yêu cầu hoàn tiền.</p>}
          {role === 'admin' && o.refundPending && <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={mutation.isPending} onClick={async () => {
              if (await confirmAction('Duyệt hoàn tiền toàn bộ và thu hồi quyền học của đơn này?')) mutation.mutate({ url: '/api/v1/checkout/orders/' + o.id + '/refund/decision', body: { decision: 'approved' } })
            }}>Duyệt hoàn tiền</Button>
            <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={async () => {
              const reason = await requestReason('Lý do từ chối hoàn tiền')
              if (reason?.trim()) mutation.mutate({ url: '/api/v1/checkout/orders/' + o.id + '/refund/decision', body: { decision: 'rejected', reason } })
            }}>Từ chối hoàn tiền</Button>
          </div>}
          {role === 'student' && <div className="flex flex-wrap gap-2">{o.status === 'paid' ? <Button size="sm" asChild><Link href={'/courses/'+o.courseId+'/learn'}>Vào học</Link></Button> : o.status !== 'refunded' && <Button size="sm" asChild><Link href={'/checkout/'+o.courseId}>Thanh toán lại</Link></Button>}
          {o.status === 'paid' && <Button size="sm" variant="outline" onClick={()=>receipt(o)}>Tải biên nhận Demo</Button>}
          {o.status === 'paid' && !o.refund && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={async () => {
            const reason = await requestReason('Lý do yêu cầu hoàn tiền Demo. Quyền học sẽ kết thúc nếu admin duyệt.')
            if (reason?.trim()) mutation.mutate({ url: '/api/v1/checkout/orders/' + o.id + '/refund', body: { reason } })
          }}>Yêu cầu hoàn tiền</Button>}
          {o.status === 'pending' && <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={async () => {if(await confirmAction('Hủy đơn hàng Demo này?')) mutation.mutate({url:'/api/v1/checkout/orders/'+o.id+'/cancel'})}}>Hủy đơn</Button>}</div>}
        </article>)}</div>
        <div className="flex gap-2">{before && <Button variant="outline" onClick={()=>{ showResults('order-results'); setBefore(null) }}>Trang đầu</Button>}{data.nextBefore && <Button variant="outline" onClick={()=>{ showResults('order-results'); setBefore(data.nextBefore) }}>Trang tiếp</Button>}</div>
      </section>
      {role !== 'student' && <aside className="min-w-0 space-y-4">
      <section className="rounded-xl border bg-card p-4 space-y-2"><h2 className="text-base font-semibold">Doanh thu theo khóa học</h2>
        {data.missingSnapshots > 0 && <p className="text-sm text-amber-700 dark:text-amber-300">Có {data.missingSnapshots} đơn thành công trước khi triển khai chia doanh thu. Các đơn này chưa có tỷ lệ lịch sử và chưa tính vào doanh thu.</p>}
        {!data.courseSummary.length && <p className="text-sm text-muted-foreground">Chưa có doanh thu được ghi nhận.</p>}
        {data.courseSummary.map(c => <div key={c.courseId} className="border-t py-2"><Link className="font-medium underline" href={'/courses/'+c.courseId}>{c.title}</Link><p className="text-sm text-muted-foreground">{c.count} lượt · Giảng viên {money(c.instructor)} · Nền tảng {money(c.platform)}</p></div>)}</section>
      {role === 'admin' && <form className="flex flex-wrap items-end gap-2 rounded-xl border bg-card p-4" onSubmit={(e: FormEvent) => {e.preventDefault(); mutation.mutate({url:'/api/v1/checkout/finance/config', method:'put', body:{instructor_percent:Number(percent)}})}}>
        <label className="text-sm">Tỷ lệ giảng viên nhận (%)<input type="number" min="0" max="100" required value={percent} placeholder={String(data.percent)} onChange={e=>setPercent(e.target.value)} className="ml-2 w-20 rounded border p-2" /></label>
        <Button disabled={mutation.isPending}>Lưu tỷ lệ</Button><p className="w-full text-sm text-muted-foreground">Tỷ lệ hiện tại {data.percent}%. Áp dụng cho các giao dịch thành công sau khi lưu.</p>
      </form>}
      {role === 'instructor' && <p className="text-sm text-muted-foreground">
        Doanh thu tự động vào số dư Demo khi học viên thanh toán thành công.
        {Number(data.totals.shortfall) > 0 && ' Số tiền cần bù trừ sau hoàn tiền: ' + money(data.totals.shortfall) + '.'}
      </p>}
      <section className="space-y-3 rounded-xl border bg-card p-4"><h2 className="text-base font-semibold">Yêu cầu chi trả Demo</h2>
        {!data.payouts.length && <p className="text-sm text-muted-foreground">Chưa có yêu cầu chi trả.</p>}
        {data.payouts.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between gap-2 border-t py-3"><div><p>{p.name} · {money(p.amount)} · {label[p.status]}</p><p className="text-xs text-muted-foreground">{date(p.createdAt)} {p.reason && '· '+p.reason}</p></div>
          {role === 'admin' && p.status === 'pending' && <div className="flex gap-2"><Button size="sm" disabled={mutation.isPending} onClick={async () => {if(await confirmAction('Duyệt chi trả mô phỏng?')) mutation.mutate({url:'/api/v1/checkout/finance/payouts/'+p.id+'/decision',body:{decision:'approved'}})}}>Duyệt</Button>
          <Button size="sm" variant="outline" disabled={mutation.isPending} onClick={async () => {const reason=await requestReason('Lý do từ chối');if(reason?.trim()) mutation.mutate({url:'/api/v1/checkout/finance/payouts/'+p.id+'/decision',body:{decision:'rejected',reason}})}}>Từ chối</Button></div>}</div>)}
      </section>
      </aside>}
      </div>
    </>}
  </main></DashboardLayout>
}
