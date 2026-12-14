'use client'

import { ClassMeetings } from '@/components/course/ClassMeetings'
import { ClassGradebook } from '@/components/course/ClassGradebook'
import { AssignmentsPanel } from '@/components/course/AssignmentsPanel'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/lib/auth-context'
import api from '@/lib/api'
import { apiMessage } from '@/components/account/AcademicSelect'
import { PageHeader } from '@/components/ui/page-header'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'

type ClassDetail = {
  id: number; name: string; code: string; course_id: number; course_title: string
  semester_name: string; instructor_name: string; starts_on: string; ends_on: string
  is_open: boolean; member_count: number; course_published: boolean; phase: 'upcoming' | 'active' | 'ended'
}

export default function ClassDetailPage({ params }: { params: { id: string } }) {
  const { user } = useAuth()
  const query = useQuery({
    queryKey: ['class-detail', user?.id, params.id], enabled: Boolean(user),
    queryFn: async () => (await api.get<{ data: ClassDetail }>(`/api/v1/classes/${params.id}`)).data.data,
  })
  const item = query.data
  const teaching = user?.role === 'admin' || user?.role === 'instructor'
  return <main className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <Link href="/classes" className="text-sm text-primary underline">Danh sách lớp</Link>
    {query.isPending && <p role="status">Đang tải lớp học…</p>}
    {query.isError && <ErrorState message={apiMessage(query.error)} onAction={() => void query.refetch()} actionLabel="Tải lại" />}
    {item && <>
      <PageHeader title={item.name} description={item.course_title + ' · ' + item.semester_name} />
      <div className="grid items-start gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
      <aside className="space-y-4 xl:sticky xl:top-20">
      <dl className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2 xl:grid-cols-1">
        {Object.entries({
          'Mã lớp': item.code, 'Giảng viên': item.instructor_name, 'Sĩ số': item.member_count,
          'Thời gian': [item.starts_on, item.ends_on].map(day => day.split('-').reverse().join('/')).join(' – '),
          'Trạng thái lớp': { upcoming: 'Sắp bắt đầu', active: 'Đang học', ended: 'Đã kết thúc' }[item.phase],
          'Ghi danh': item.is_open && item.course_published && item.phase !== 'ended' ? 'Đang mở' : 'Đã đóng',
        }).map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        {teaching || item.course_published ? <Button asChild><Link href={`/courses/${item.course_id}/${teaching ? 'manage' : 'learn'}`}>{teaching ? 'Quản lý khóa học' : 'Vào học'}</Link></Button> : <p>Khóa học chưa mở nội dung.</p>}
        <Button asChild variant="outline"><Link href="/calendar">Xem lịch đào tạo</Link></Button>
      </div>
      </aside>
      <div className="min-w-0 space-y-5">
      {user && <ClassMeetings id={item.id} userId={user.id} teaching={teaching} />}
      {(teaching || item.course_published) && <AssignmentsPanel key={item.id} courseId={String(item.course_id)} classId={item.id} teaching={teaching} />}
      {user && <ClassGradebook id={item.id} teaching={teaching} userId={user.id} />}
      </div>
      </div>
    </>}
  </main>
}
