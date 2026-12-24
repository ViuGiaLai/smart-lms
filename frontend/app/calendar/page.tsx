'use client'

import Link from 'next/link'
import { calendarFile } from '@/lib/calendar-file'
import { Download } from 'lucide-react'
import { Suspense, useRef, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { DashboardLayout } from '@/components/layout/DashboardLayout'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const labels = { study_goal: 'Mục tiêu tự học', study_review: 'Luyện nhớ', class_meeting: 'Buổi học', assignment_due: 'Hạn nộp bài', assignment_late: 'Hạn nộp muộn', quiz_open: 'Mở đề kiểm tra', quiz_close: 'Đóng đề kiểm tra',
  class_start: 'Bắt đầu lớp', class_end: 'Kết thúc lớp' }
type Event = { id: string; kind: keyof typeof labels; title: string; course: string; href: string; at: string; endsAt?: string }
const dayKey = (date: Date) => date.toISOString().slice(0, 10)
const localToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10)

export default function CalendarPage() {
  return <Suspense fallback={<p role="status">Đang tải lịch…</p>}><Calendar /></Suspense>
}

function Calendar() {
  const params = useSearchParams()
  const raw = params.get('date') || ''
  const today = localToday()
  const selected = /^(19|20|21)\d\d-\d\d-\d\d$/.test(raw) && Number.isFinite(Date.parse(raw))
    && dayKey(new Date(raw)) === raw ? raw : today
  const month = selected.slice(0, 7) + '-01'
  const [agenda, setAgenda] = useState(false)
  const panel = useRef<HTMLElement>(null)
  const pick = (key: string, showDay = true) => {
    window.history.replaceState(null, '', '/calendar?date=' + key)
    if (showDay) {
      setAgenda(false)
      if (window.innerWidth < 1120) requestAnimationFrame(() => panel.current?.scrollIntoView({block:'start'}))
    }
  }
  const { user } = useAuth()
  const first = new Date(month)
  const next = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 1))
  const events = useQuery({
    queryKey: ['calendar', user?.id, month],
    enabled: Boolean(user), staleTime: 10_000, refetchOnWindowFocus: true,
    queryFn: async () => (await api.get<{ data: Event[] }>('/api/v1/calendar', { params: { start: month, end: dayKey(next) } })).data.data,
  })
  const [kind, setKind] = useState('')
  const visible = (events.data ?? []).filter(event => !kind || event.kind.startsWith(kind))
  function exportMonth() {
    const contents = calendarFile(visible.map(event => ({...event, title: labels[event.kind] + ' · ' + event.title})), window.location.origin)
    const url = URL.createObjectURL(new Blob([contents], {type: 'text/calendar;charset=utf-8'}))
    const link = document.createElement('a')
    link.href = url
    link.download = 'smarttutor-' + month.slice(0,7) + '.ics'
    link.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const grouped = new Map<string,Event[]>()
  for (const event of visible) {
    const date = event.at.slice(0, 10)
    if (!grouped.has(date)) grouped.set(date, [])
    grouped.get(date)!.push(event)
  }
  const active = agenda ? visible : grouped.get(selected) ?? []
  const leading = (first.getUTCDay() + 6) % 7
  const days = Math.round((next.getTime() - first.getTime()) / 86_400_000)
  function navigate(delta: number) {
    const target = dayKey(new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + delta, 1)))
    pick(target, false)
    setAgenda(true)
  }
  return <DashboardLayout><div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title={user?.role === 'instructor' ? 'Lịch giảng dạy' : user?.role === 'admin' ? 'Lịch đào tạo' : 'Lịch học'} description={user?.role === 'student' ? 'Lịch lớp, hạn nộp bài, kiểm tra và kế hoạch tự học riêng của bạn. Giờ Việt Nam (UTC+7).' : 'Các mốc lớp học, hạn nộp bài và lịch kiểm tra. Giờ Việt Nam (UTC+7).'} />
    <div className="grid items-start gap-5 min-[1120px]:grid-cols-[minmax(0,1.6fr)_minmax(290px,1fr)]">
    <section className="space-y-4 rounded-xl border border-border bg-card p-3 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Tháng {first.getUTCMonth() + 1}/{first.getUTCFullYear()}</h2>
        <div className="flex gap-1">
          <Button size="sm" variant="outline" onClick={() => navigate(-1)} aria-label="Tháng trước">←</Button>
          <Button size="sm" variant="outline" onClick={() => pick(today)}>Hôm nay</Button>
          <Button size="sm" variant="outline" onClick={() => navigate(1)} aria-label="Tháng sau">→</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select aria-label="Lọc loại hoạt động" value={kind} onChange={e => {setKind(e.target.value);setAgenda(true)}}
          className="rounded-lg border bg-background px-2 py-2 text-sm">
          <option value="">Tất cả hoạt động</option>
          <option value="class_">Lớp và buổi học</option>
          <option value="assignment_">Bài tập</option>
          <option value="quiz_">Kiểm tra</option>
          {user?.role === 'student' && <option value="study_">Tự học</option>}
        </select>
        <Button size="sm" variant="outline" disabled={!visible.length || events.isFetching || events.isError}
          onClick={exportMonth}><Download size={15}/> Tải lịch tháng (.ics)</Button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center">
        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((day) => <span className="text-xs text-muted-foreground" key={day}>{day}</span>)}
        {Array.from({ length: leading }, (_, index) => <span key={`empty-${index}`} />)}
        {Array.from({ length: days }, (_, index) => {
          const key = month.slice(0, 8) + String(index + 1).padStart(2, '0')
          const count = grouped.get(key)?.length ?? 0
          return <button type="button" key={key} aria-pressed={!agenda && key === selected} aria-current={key === today ? 'date' : undefined}
            aria-label={`Ngày ${index + 1}, ${count} hoạt động`}
            className="min-h-11 sm:min-h-14 rounded-lg border border-border/60 bg-muted/30 text-sm font-medium transition hover:bg-accent aria-[current=date]:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            onClick={() => pick(key)}>
            {index + 1}{count > 0 && <span className="mx-auto block w-fit rounded-full bg-accent px-1.5 text-xs text-accent-foreground" aria-hidden>{count}</span>}
          </button>
        })}
      </div>
      <p className="text-xs text-muted-foreground">Tệp lịch gồm các hoạt động đã lọc trong tháng. Tải lại nếu lịch thay đổi.</p>
    </section>
    <section ref={panel} className="min-w-0 scroll-mt-24 space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{agenda ? 'Lịch cả tháng' : selected.split('-').reverse().join('/')} · {active.length} hoạt động</h2>
        <Button variant="outline" size="sm" onClick={() => setAgenda(!agenda)}>{agenda ? 'Xem theo ngày' : 'Xem cả tháng'}</Button>
      </div>
      {events.isPending && <p role="status">Đang tải lịch…</p>}
      {events.isError && <ErrorState message={apiMessage(events.error)} actionLabel="Tải lại" onAction={() => void events.refetch()} />}
      {events.data && !active.length && <p className="text-sm text-muted-foreground">{agenda ? kind ? 'Không có hoạt động phù hợp trong tháng.' : 'Chưa có lịch tháng này.' : 'Không có hoạt động trong ngày.'}</p>}
      <ul className="divide-y divide-border">{active.map((event) => <li key={event.id} className="break-words py-3">
        <p className="text-xs text-muted-foreground">{agenda && <button className="mr-2 font-semibold text-primary underline" onClick={() => pick(event.at.slice(0,10))}>{event.at.slice(0,10).split('-').reverse().join('/')}</button>}{labels[event.kind]}{event.at.length > 10 ? ` · ${event.kind === 'study_review' ? 'Từ ' : ''}${event.at.slice(11, 16)}` : ''}{event.endsAt && ' – ' + event.endsAt.slice(11,16) + (event.endsAt.slice(0,10) !== event.at.slice(0,10) ? ' (' + event.endsAt.slice(0,10).split('-').reverse().join('/') + ')' : '')}</p>
        <Link className="font-medium underline underline-offset-2" href={event.href}>{event.title}</Link>
        <p className="text-sm text-muted-foreground">{event.course}</p>
      </li>)}</ul>
    </section>
    </div>
  </div></DashboardLayout>
}
