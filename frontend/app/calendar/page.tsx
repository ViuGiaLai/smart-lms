'use client'

import Link from 'next/link'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const labels = { class_meeting: 'Buổi học', assignment_due: 'Hạn nộp bài', quiz_open: 'Mở đề kiểm tra', quiz_close: 'Đóng đề kiểm tra',
  class_start: 'Bắt đầu lớp', class_end: 'Kết thúc lớp' }
type Event = { id: string; kind: keyof typeof labels; title: string; course: string; href: string; at: string }
const dayKey = (date: Date) => date.toISOString().slice(0, 10)
const localToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)

export default function CalendarPage() {
  const { user } = useAuth()
  const [today] = useState(localToday)
  const [month, setMonth] = useState(() => today.slice(0, 7) + '-01')
  const [selected, setSelected] = useState(today)
  const first = new Date(month)
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1))
  const events = useQuery({
    queryKey: ['calendar', user?.id, month],
    enabled: Boolean(user),
    queryFn: async () => (await api.get<{ data: Event[] }>('/api/v1/calendar', { params: { start: month, end: dayKey(next) } })).data.data,
  })
  const active = events.data?.filter((event) => event.at.slice(0, 10) === selected) ?? []
  const leading = (first.getUTCDay() + 6) % 7
  const days = Math.round((next.getTime() - first.getTime()) / 86_400_000)
  function navigate(delta: number) {
    const target = dayKey(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + delta, 1)))
    setMonth(target)
    setSelected(target)
  }
  return <DashboardLayout><div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title={user?.role === 'instructor' ? 'Lịch giảng dạy' : 'Lịch học'} description="Các mốc lớp học, hạn nộp bài và lịch kiểm tra. Giờ Việt Nam (UTC+7)." />
    <div className="grid items-start gap-5 xl:grid-cols-[1.7fr_1fr]">
    <section className="space-y-4 rounded-xl border border-border bg-card p-3 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Tháng {first.getUTCMonth() + 1}/{first.getUTCFullYear()}</h2>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={() => navigate(-1)} aria-label="Tháng trước">←</Button>
          <Button size="sm" variant="outline" onClick={() => { setMonth(today.slice(0, 7) + '-01'); setSelected(today) }}>Hôm nay</Button>
          <Button size="sm" variant="outline" onClick={() => navigate(1)} aria-label="Tháng sau">→</Button>
        </div>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((day) => <span className="text-xs text-muted-foreground" key={day}>{day}</span>)}
        {Array.from({ length: leading }, (_, index) => <span key={`empty-${index}`} />)}
        {Array.from({ length: days }, (_, index) => {
          const key = month.slice(0, 8) + String(index + 1).padStart(2, '0')
          const count = events.data?.filter((event) => event.at.slice(0, 10) === key).length ?? 0
          return <button type="button" key={key} aria-pressed={key === selected} aria-current={key === today ? 'date' : undefined}
            aria-label={`Ngày ${index + 1}, ${count} hoạt động`}
            className="min-h-11 sm:min-h-16 rounded-lg border border-transparent text-sm font-medium transition hover:bg-accent aria-[current=date]:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => setSelected(key)}>
            {index + 1}{count > 0 && <span className="mx-auto block w-fit rounded-full bg-accent px-1.5 text-xs text-accent-foreground" aria-hidden>{count}</span>}
          </button>
        })}
      </div>
    </section>
    <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <h2 className="font-semibold">Hoạt động ngày {selected.split('-').reverse().join('/')}</h2>
      {events.isPending && <p role="status">Đang tải lịch…</p>}
      {events.isError && <ErrorState message={apiMessage(events.error)} actionLabel="Tải lại" onAction={() => void events.refetch()} />}
      {events.data && !active.length && <p className="text-sm text-muted-foreground">Không có hoạt động trong ngày.</p>}
      <ul className="divide-y divide-border">{active.map((event) => <li key={event.id} className="py-3">
        <p className="text-xs text-muted-foreground">{labels[event.kind]}{event.at.length > 10 ? ` · ${event.at.slice(11, 16)}` : ''}</p>
        <Link className="font-medium underline underline-offset-2" href={event.href}>{event.title}</Link>
        <p className="text-sm text-muted-foreground">{event.course}</p>
      </li>)}</ul>
    </section>
    </div>
  </div></DashboardLayout>
}
