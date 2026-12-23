"use client"

import { useListPreference } from '@/lib/hooks/useListPreference'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'
import { useStudentFeed } from '@/lib/hooks/useStudentFeed'
import { Input } from '@/components/ui/input'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { useAuth } from '@/lib/auth-context'

const labels = { open: 'Chưa nộp', late: 'Còn hạn nộp muộn', overdue: 'Đã hết hạn', submitted: 'Chờ chấm', graded: 'Đã có điểm' }
type Item = { id: number; title: string; courseTitle: string; dueAt: string | null; lateUntil?: string; status: keyof typeof labels
  attempts: number; maxAttempts: number; canSubmit: boolean; score: number | null; maxScore: number; href: string }

export default function StudentAssignmentsPage() {
  const [filter, setFilter] = useListPreference<Item['status'] | 'all'>('tasks.filter', 'all')
  const { user } = useAuth()
  const [search, setSearch] = useListPreference<string>('tasks.search', '')
  const assignments = useStudentFeed<Item>('assignments', {state: filter, search})
  const rows = assignments.updating ? [] : assignments.rows
  return <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Bài tập" description="Theo dõi hạn nộp, bài đã gửi và kết quả chấm." />
    {user && user.role !== 'student' && <p>Mục này dành cho học viên.</p>}
    {assignments.isLoading && <p role="status">Đang tải bài tập…</p>}
    {assignments.isError && <ErrorState message={apiMessage(assignments.error)} actionLabel="Thử lại" onAction={() => void assignments.refetch()} />}
    <Input type="search" placeholder="Tìm bài tập hoặc khóa học" aria-label="Tìm bài tập" maxLength={90}
      className="max-w-md" value={search} onChange={e => setSearch(e.target.value)} />
    <nav aria-label="Trạng thái bài tập" className="flex flex-wrap gap-2">
      {(['all', 'open', 'late', 'overdue', 'submitted', 'graded'] as const).map(key =>
        <button type="button" key={key} onClick={() => setFilter(key)} aria-pressed={filter === key}
          className="rounded-lg border bg-card px-3 py-2 font-medium hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground">
          {key === 'all' ? 'Tất cả' : labels[key]}
        </button>)}
      {(filter!=='all' || search) && <Button size="sm" variant="ghost" onClick={()=>{setFilter('all');setSearch('')}}>Xóa bộ lọc</Button>}
    </nav>
    {assignments.updating && <p role="status">Đang lọc bài tập…</p>}
    {!assignments.updating && assignments.data && !rows.length && <p role="status">{filter === 'all' && !search.trim()
      ? 'Chưa có bài tập trong các khóa và lớp bạn đang tham gia.' : 'Không tìm thấy bài tập phù hợp.'}</p>}
    <ul className="grid gap-4 md:grid-cols-2">
      {rows.map(item => <li key={item.id} className="flex flex-col items-start justify-between gap-4 rounded-xl border bg-card p-5 transition hover:bg-accent/50">
        <div>
          <Link href={item.href} className="text-base font-semibold hover:text-primary">{item.title}</Link>
          <p className="text-sm text-muted-foreground">{item.courseTitle} · {item.dueAt ? new Date(item.dueAt).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'}) : 'Không có hạn nộp'}{item.lateUntil && ' · Hạn muộn ' + new Date(item.lateUntil).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh',dateStyle:'short',timeStyle:'short'})}</p>
        </div>
        <p className="text-sm"><Badge variant={item.status === 'graded' ? 'success' : item.status === 'overdue' ? 'warning' : 'info'}>{labels[item.status]}</Badge>{item.score !== null ? ` · ${item.score}/${item.maxScore}` : ''}</p>
        <div className="flex w-full items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Đã nộp {item.attempts}/{item.maxAttempts} lượt</span>
          <Button size="sm" variant={item.canSubmit && !item.attempts ? 'default' : 'outline'} asChild>
            <Link href={item.href}>{item.canSubmit ? item.attempts ? 'Xem và nộp lại' : 'Làm bài' : item.status === 'graded' ? 'Xem nhận xét' : 'Chi tiết'}</Link>
          </Button>
        </div>
      </li>)}
    </ul>
    {assignments.hasNextPage && <Button variant="outline" disabled={assignments.isFetching || assignments.updating} onClick={() => void assignments.fetchNextPage()}>Tải thêm</Button>}
  </main>
}
