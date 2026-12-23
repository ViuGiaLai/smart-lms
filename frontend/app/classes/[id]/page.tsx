'use client'

import { useState } from 'react'
import { EditorDialog } from '@/components/ui/workspace-action'
import { confirmAction } from '@/components/ui/action-dialog'
import { useQueryClient } from '@tanstack/react-query'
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
  facilitating?: boolean; facilitator_id?: number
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
      <div className="grid items-start gap-5 min-[1150px]:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="space-y-4 min-[1150px]:sticky min-[1150px]:top-20">
      <dl className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2 min-[1150px]:grid-cols-1">
        {Object.entries({
          'Mã lớp': item.code, 'Giảng viên': item.instructor_name, 'Sĩ số': item.member_count,
          'Thời gian': [item.starts_on, item.ends_on].map(day => day.split('-').reverse().join('/')).join(' – '),
          'Trạng thái lớp': { upcoming: 'Sắp bắt đầu', active: 'Đang học', ended: 'Đã kết thúc' }[item.phase],
          'Ghi danh': item.is_open && item.course_published && item.phase !== 'ended' ? 'Đang mở' : 'Đã đóng',
        }).map(([label, value]) => <div key={label}><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-semibold">{value}</dd></div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        {teaching && !item.facilitating && <AssignFacilitator item={item} refresh={() => query.refetch()} />}
        {item.facilitating ? <p className="text-sm">Bạn phụ trách lịch buổi học và điểm danh của lớp.</p> : teaching || item.course_published ? <Button asChild><Link href={`/courses/${item.course_id}/${teaching ? 'manage' : 'learn'}`}>{teaching ? 'Quản lý khóa học' : 'Vào học'}</Link></Button> : <p>Khóa học chưa mở nội dung.</p>}
        <Button asChild variant="outline"><Link href="/calendar">Xem lịch đào tạo</Link></Button>
      </div>
      </aside>
      <div className="min-w-0 space-y-5">
      {user && <ClassMeetings id={item.id} userId={user.id} teaching={teaching} />}
      {!item.facilitating && (teaching || item.course_published) && <AssignmentsPanel key={item.id} courseId={String(item.course_id)} classId={item.id} teaching={teaching} />}
      {user && !item.facilitating && <ClassGradebook id={item.id} teaching={teaching} userId={user.id} />}
      </div>
      </div>
    </>}
  </main>
}

function AssignFacilitator({item,refresh}: {item: ClassDetail; refresh: () => Promise<unknown>}) {
  const cache = useQueryClient()
  const [open, show] = useState(false)
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  async function save(email: string | null) {
    if (!await confirmAction(email ? 'Giao lịch học và điểm danh lớp này cho giảng viên đã chọn?' : 'Giao lại cho giảng viên sở hữu khóa học?')) return
    lock(true)
    try {
      await api.put(`/api/v1/classes/${item.id}/facilitator`, {email})
      await Promise.all([cache.invalidateQueries({queryKey:['classes']}), refresh()])
      show(false)
    } catch(err) { fail(apiMessage(err)) } finally { lock(false) }
  }
  return <>
    <Button variant="outline" onClick={() => {fail('');show(true)}}>Phân công giảng viên</Button>
    {open && <EditorDialog title="Phân công giảng viên" close={() => show(false)} busy={busy}>
      <p className="text-sm">Giảng viên được xem danh sách lớp, quản lý buổi học và điểm danh. Chủ khóa học tiếp tục quản lý giáo trình và điểm số.</p>
      <form className="space-y-3" onSubmit={e => {e.preventDefault();void save(String(new FormData(e.currentTarget).get('email')).trim())}}>
        <label className="text-sm">Email giảng viên<input type="email" name="email" required className="mt-1 w-full rounded-md border bg-card p-2"/></label>
        {error && <p role="alert" className="text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-2"><Button disabled={busy}>Phân công</Button>
          {item.facilitator_id && <Button type="button" variant="outline" disabled={busy} onClick={() => save(null)}>Gỡ phân công</Button>}</div>
      </form>
    </EditorDialog>}
  </>
}
