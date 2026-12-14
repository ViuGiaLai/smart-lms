"use client"

import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import Link from 'next/link'
import { useInfiniteQuery } from '@tanstack/react-query'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import { useAuth } from '@/lib/auth-context'
import api from '@/lib/api'

const labels = { open: 'Chưa nộp', overdue: 'Quá hạn', submitted: 'Chờ chấm', graded: 'Đã có điểm' }
type Item = { id: number; title: string; courseTitle: string; dueAt: string | null; status: keyof typeof labels
  score: number | null; maxScore: number; href: string }

export default function StudentAssignmentsPage() {
  const [filter, setFilter] = useState<Item['status'] | 'all'>('all')
  const { user } = useAuth()
  const assignments = useInfiniteQuery({
    queryKey: ['student-assignments', user?.id], enabled: user?.role === 'student', initialPageParam: 0,
    queryFn: async ({ pageParam }) => (await api.get<{ data: Item[]; nextOffset: number | null }>('/api/v1/student/assignments',
      { params: { offset: pageParam } })).data,
    getNextPageParam: page => page.nextOffset,
  })
  const rows = assignments.data?.pages.flatMap(page => page.data) ?? []
  const visible = filter === 'all' ? rows : rows.filter(row => row.status === filter)
  return <main className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Bài tập" description="Theo dõi hạn nộp, bài đã gửi và kết quả chấm." />
    {user && user.role !== 'student' && <p>Mục này dành cho học viên.</p>}
    {assignments.isLoading && <p role="status">Đang tải bài tập…</p>}
    {assignments.isError && <ErrorState message={apiMessage(assignments.error)} actionLabel="Thử lại" onAction={() => void assignments.refetch()} />}
    {assignments.data && rows.length === 0 && <p>Chưa có bài tập trong các khóa và lớp bạn đang tham gia.</p>}
    {rows.length > 0 && <nav aria-label="Trạng thái bài tập" className="flex flex-wrap gap-2">
      {(['all', 'open', 'overdue', 'submitted', 'graded'] as const).map(key =>
        <button type="button" key={key} onClick={() => setFilter(key)} aria-pressed={filter === key}
          className="rounded-lg border bg-card px-3 py-2 font-medium hover:bg-muted aria-pressed:border-primary aria-pressed:bg-accent aria-pressed:text-accent-foreground">
          {key === 'all' ? 'Tất cả' : labels[key]}
        </button>)}
    </nav>}
    {rows.length > 0 && !visible.length && <p role="status">Chưa có kết quả phù hợp trong các bài đã tải.</p>}
    <ul className="grid gap-4 md:grid-cols-2">
      {visible.map(item => <li key={item.id} className="flex flex-col items-start justify-between gap-4 rounded-xl border bg-card p-5 transition hover:bg-accent/50">
        <div>
          <Link href={item.href} className="text-base font-semibold hover:text-primary">{item.title}</Link>
          <p className="text-sm text-muted-foreground">{item.courseTitle} · {item.dueAt ? new Date(item.dueAt).toLocaleString('vi-VN') : 'Không có hạn nộp'}</p>
        </div>
        <p className="text-sm"><Badge variant={item.status === 'graded' ? 'success' : item.status === 'overdue' ? 'warning' : 'info'}>{labels[item.status]}</Badge>{item.score !== null ? ` · ${item.score}/${item.maxScore}` : ''}</p>
      </li>)}
    </ul>
    {assignments.hasNextPage && <Button variant="outline" disabled={assignments.isFetchingNextPage} onClick={() => void assignments.fetchNextPage()}>Tải thêm</Button>}
  </main>
}
