'use client'

import { useListPreference } from '@/lib/hooks/useListPreference'
import { showResults } from '@/components/ui/workspace-action'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useRoleGuard } from '@/lib/hooks/useRoleGuard'
import { categoriesApi, educationLevelsApi, instructorApi } from '@/lib/api'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/page-skeleton'
import { ErrorState } from '@/components/ui/empty-state'

const statuses = { draft: 'Bản nháp', in_review: 'Chờ duyệt', published: 'Đã xuất bản', archived: 'Đã lưu trữ' }
const pageSize = 12
type Status = keyof typeof statuses
type Course = {
  id: string
  title: string
  category?: { name: string }
  status: Status
  totalLessons: number
  totalStudents: number
  reviewNote?: string
}
type DashboardStats = {
  totalCourses: number
  totalStudents: number
  publishedCourses: number
  coursesInReview: number
  coursesReturned: number
  appeals: {id: number; name: string; count: number}[]
  pendingGrading: number
  pendingEssays: number
  pendingAdmissions: number
  queues: {id:number; title:string; admissions:number; essays:number}[]
  failedMaterials: number
  gradingCourses: { id: number; title: string; count: number; assignmentId: number; submissionId: number; assignmentTitle: string }[]
}
type CatalogNode = { id: number; name: string; children?: CatalogNode[] }

function flattenCategories(nodes: CatalogNode[], prefix = ''): CatalogNode[] {
  return nodes.flatMap((node) => [{ id: node.id, name: prefix + node.name }, ...flattenCategories(node.children ?? [], `${prefix}— `)])
}

export default function InstructorDashboardPage() {
  const { isAuthorized, user } = useRoleGuard(['instructor', 'admin'])
  if (!isAuthorized || !user) return <PageSkeleton />
  return <InstructorWorkspace key={user.id} owner={user.id} />
}

function InstructorWorkspace({ owner }: { owner: string }) {
  const [view, setView] = useListPreference<'cards' | 'table'>('teaching.view', 'cards')
  const [term, setTerm] = useListPreference<string>('teaching.term', '')
  const [q, setQ] = useState(()=>term.trim())
  const [state, setState] = useListPreference<string>('teaching.state', '')
  const [category, setCategory] = useListPreference<string>('teaching.category', '')
  const [level, setLevel] = useListPreference<string>('teaching.level', '')
  const [order, setOrder] = useListPreference<string>('teaching.order', 'created')
  const [offset, setOffset] = useState(0)
  const stats = useQuery({
    queryKey: ['instructor-dashboard-stats', owner],
    staleTime: 0, refetchInterval: 60000,
    queryFn: async () => (await instructorApi.getDashboardStats()).data.data as DashboardStats,
  })
  useEffect(()=>{
    if (term.trim()===q) return
    const timeout = setTimeout(()=>{ setQ(term.trim()); setOffset(0) }, 350)
    return ()=>clearTimeout(timeout)
  }, [term,q])
  const courses = useQuery({
    placeholderData: keepPreviousData,
    staleTime: 0,
    queryKey: ['instructor-dashboard-courses', owner, q, state, category, level, order, offset],
    queryFn: async () => (await instructorApi.getCourses({
      q, state: state || undefined, category_id: category || undefined, education_level_id: level || undefined,
      order, offset, limit: pageSize,
    })).data as { data: Course[]; nextOffset: number | null },
  })
  const categories = useQuery({
    queryKey: ['instructor-categories'],
    queryFn: async () => flattenCategories((await categoriesApi.getTree()).data.data?.tree ?? []),
  })
  const levels = useQuery({
    queryKey: ['instructor-levels'],
    queryFn: async () => ((await educationLevelsApi.getAll()).data.data ?? []) as CatalogNode[],
  })

  return <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Tổng quan giảng dạy" description="Theo dõi lớp học, duyệt ghi danh và chấm bài." actions={[{label:"Phân tích học tập",href:"/instructor/analytics"},{label:"Xem học viên",href:"/instructor/students"}]} />
    {stats.isPending && <p role="status">Đang tải tổng quan…</p>}
    {stats.isError && <ErrorState message={apiMessage(stats.error)} actionLabel="Tải lại" onAction={() => void stats.refetch()} />}
    {!!stats.data?.appeals?.length && <section className="rounded-xl border bg-card p-4">
      <h2 className="font-semibold">Phúc khảo chờ xử lý</h2>
      <ul className="divide-y">{stats.data.appeals.map(item =>
        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
          <span>{item.name}</span>
          <Button asChild size="sm" variant="outline"><Link href={'/classes/'+item.id+'#appeals'}>Xem yêu cầu ({item.count})</Link></Button>
        </li>)}</ul>
    </section>}
    {!!stats.data?.queues?.length && <section className="studio-panel rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Ghi danh và tự luận</h2>
        <span className="text-sm text-muted-foreground">{stats.data.pendingAdmissions} yêu cầu ghi danh · {stats.data.pendingEssays} bài tự luận</span>
      </div>
      <ul className="mt-2 divide-y">{stats.data.queues.map(row => <li key={row.id} className="flex flex-wrap items-center gap-2 py-2">
          <span className="mr-auto text-sm font-medium">{row.title}</span>
          {row.admissions > 0 && <Button asChild size="sm" variant="outline"><Link href={'/courses/'+row.id+'/manage#rules'}>Duyệt ghi danh ({row.admissions})</Link></Button>}
          {row.essays > 0 && <Button asChild size="sm"><Link href={'/courses/'+row.id+'/manage#essays'}>Chấm tự luận ({row.essays})</Link></Button>}
        </li>)}</ul>
    </section>}
    {stats.data && <div className="grid gap-5 lg:grid-cols-2">
      <section className="studio-panel rounded-xl border bg-card p-4 sm:p-5">
        <h2 className="mb-4 text-base font-semibold">Tình hình giảng dạy</h2>
        <dl className="grid gap-2 sm:grid-cols-3">
          {[
            ['Khóa học phụ trách', stats.data.totalCourses],
            ['Khóa học đã xuất bản', stats.data.publishedCourses],
            ['Học viên đã ghi danh', stats.data.totalStudents],
          ].map(([label, value]) => <div key={label} className="flex flex-row items-center justify-between rounded-lg bg-muted/80 p-3 sm:flex-col-reverse sm:items-start sm:gap-2">
            <dt className="text-xs text-muted-foreground">{label}</dt><dd className="text-2xl font-bold tabular-nums text-accent-foreground">{value}</dd>
          </div>)}
        </dl>
      </section>
      <section className="space-y-3 rounded-xl border border-border bg-card p-4 sm:p-5">
        <h2 className="font-semibold">Công việc cần xử lý</h2>
        <ul className="space-y-2 text-sm">
          <li className="flex flex-wrap items-center justify-between gap-2">
            <span>Bài tập chờ chấm</span><span className="font-semibold tabular-nums">{stats.data.pendingGrading}</span>
          </li>
          {stats.data.gradingCourses.map((course) => <li key={course.assignmentId} className="pl-3 text-sm">
            <Link className="font-medium text-primary hover:underline" href={`/courses/${course.id}/manage?assignment=${course.assignmentId}&submission=${course.submissionId}#assignments`}>{course.assignmentTitle} · {course.title}</Link>
            <span className="ml-1 text-muted-foreground">({course.count})</span>
          </li>)}
          <li className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/instructor/materials" className="font-medium text-primary hover:underline">Học liệu xử lý lỗi</Link>
            <span className="font-semibold tabular-nums">{stats.data.failedMaterials}</span>
          </li>
          <li className="flex flex-wrap items-center justify-between gap-2">
            <Link href="#courses" className="font-medium text-primary hover:underline" onClick={() => {
              setState('in_review'); setTerm(''); setQ(''); setCategory(''); setLevel(''); setOffset(0)
            }}>Khóa học chờ duyệt</Link>
            <span className="font-semibold tabular-nums">{stats.data.coursesInReview}</span>
          </li>
          {stats.data.coursesReturned > 0 && <li className="flex flex-wrap items-center justify-between gap-2">
            <Link href="#courses" className="font-semibold text-primary hover:underline" onClick={() => {
              setState('returned'); setTerm(''); setQ(''); setCategory(''); setLevel(''); setOrder('updated'); setOffset(0)
            }}>Cần chỉnh sửa theo góp ý</Link>
            <span className="font-semibold tabular-nums">{stats.data.coursesReturned}</span>
          </li>}
        </ul>
      </section>
    </div>}
    <section tabIndex={-1} id="courses" className="scroll-mt-20 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Khóa học của tôi</h2>
        <div className="flex flex-wrap gap-2">
          {(term || state || category || level || order!=='created') && <Button size="sm" variant="ghost" onClick={()=>{
            setTerm(''); setQ(''); setState(''); setCategory(''); setLevel(''); setOrder('created'); setOffset(0)
          }}>Xóa bộ lọc</Button>}
          <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Kiểu danh sách khóa học">
            <button type="button" aria-pressed={view === 'cards'} className="rounded-md px-3 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-sm" onClick={() => setView('cards')}>Thẻ</button>
            <button type="button" aria-pressed={view === 'table'} className="rounded-md px-3 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-sm" onClick={() => setView('table')}>Bảng</button>
          </div>
          <Button asChild size="sm"><Link href="/courses/create">Tạo khóa học</Link></Button>
        </div>
      </div>
      <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(205px,1.8fr)_repeat(4,minmax(0,1fr))]" onSubmit={(event) => {
        event.preventDefault(); setQ(term.trim()); setOffset(0)
      }}>
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">Tên khóa học
            <input type="search" placeholder="Tìm theo tên…" className={fieldClass} maxLength={100} value={term} onChange={(event) => {
              setTerm(event.target.value)
              if (!event.target.value) { setQ(''); setOffset(0) }
            }} />
          </label>
          <Button variant="outline">Tìm</Button>
        </div>
        <label className="min-w-0 space-y-1 text-[13px] font-medium">Trạng thái
          <select className={fieldClass} value={state} onChange={(event) => { setState(event.target.value); setOffset(0) }}>
            <option value="">Tất cả</option><option value="returned">Cần chỉnh sửa</option>{Object.entries(statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-[13px] font-medium">Lĩnh vực khóa học
          <select className={fieldClass} value={category} disabled={categories.isPending || categories.isError}
            onChange={(event) => { setCategory(event.target.value); setOffset(0) }}>
            <option value="">Tất cả</option>{categories.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-[13px] font-medium">Cấp đào tạo
          <select className={fieldClass} value={level} disabled={levels.isPending || levels.isError}
            onChange={(event) => { setLevel(event.target.value); setOffset(0) }}>
            <option value="">Tất cả</option>{levels.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="min-w-0 space-y-1 text-[13px] font-medium">Sắp xếp
          <select className={fieldClass} value={order} onChange={(event) => { setOrder(event.target.value); setOffset(0) }}>
            <option value="created">Mới tạo</option><option value="updated">Mới cập nhật</option><option value="students">Nhiều học viên</option>
          </select>
        </label>
      </form>
      {(categories.isError || levels.isError) && <ErrorState message="Không tải được một số bộ lọc." actionLabel="Tải lại"
        onAction={() => { if (categories.isError) void categories.refetch(); if (levels.isError) void levels.refetch() }} />}
      {courses.isPending && <p role="status">Đang tải khóa học…</p>}
      {courses.isError && <ErrorState message={apiMessage(courses.error)} actionLabel="Tải lại" onAction={() => void courses.refetch()} />}
      {!courses.isPlaceholderData && courses.data && !courses.data.data.length && <p className="text-sm text-muted-foreground">Chưa có khóa học phù hợp.</p>}
      {courses.isPlaceholderData && <div role="status" aria-label="Đang cập nhật khóa học" className="h-0.5 overflow-hidden bg-primary/10"><div className="progress-sweep"/></div>}
      {view === 'cards' && <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {courses.data?.data.map(course => <li key={course.id} className="flex min-w-0 flex-col gap-3 rounded-xl border p-4 transition hover:border-primary/50 hover:shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{course.category?.name}</span>
            <Badge variant={course.status === 'published' ? 'success' : 'secondary'}>{course.status === 'draft' && course.reviewNote ? 'Cần chỉnh sửa' : statuses[course.status]}</Badge>
          </div>
          <h3 className="text-base font-semibold"><Link className="hover:text-primary" href={'/courses/'+course.id+'/manage'}>{course.title}</Link></h3>
          {course.reviewNote && <p className="line-clamp-3 break-words text-sm text-muted-foreground">Phản hồi kiểm duyệt · {course.reviewNote}</p>}
          <p className="mt-auto text-sm text-muted-foreground">{course.totalStudents} học viên · {course.totalLessons} bài học</p>
          <div className="flex flex-wrap justify-between gap-2 border-t pt-3">
            <Button asChild size="sm" variant="ghost"><Link href={'/courses/'+course.id+'/learn?preview=true'}>Xem trước</Link></Button>
            <Button asChild size="sm" variant="outline"><Link href={'/courses/'+course.id+'/manage'}>{course.status === 'draft' && course.reviewNote ? 'Xem góp ý' : 'Quản lý'}</Link></Button>
          </div>
        </li>)}
      </ul>}
      {view === 'table' && Boolean(courses.data?.data.length) && <div className="overflow-x-auto">
        <table className="w-full min-w-[39rem] text-left text-sm">
          <thead className="border-b border-border text-muted-foreground"><tr>
            <th scope="col" className="p-2">Khóa học</th><th scope="col" className="p-2">Trạng thái</th>
            <th scope="col" className="p-2">Học viên</th><th scope="col" className="p-2">Bài học</th>
            <th scope="col" className="p-2 text-right">Thao tác</th>
          </tr></thead>
          <tbody className="divide-y divide-border">{courses.data?.data.map((course) => <tr key={course.id}>
            <td className="p-2"><p className="font-medium">{course.title}</p><p className="text-xs text-muted-foreground">{course.category?.name}</p>
              {course.reviewNote && <p className="max-w-md break-words text-xs text-muted-foreground">Phản hồi kiểm duyệt · {course.reviewNote}</p>}
            </td>
            <td className="p-2"><Badge variant={course.status === 'published' ? 'success' : 'secondary'}>{course.status === 'draft' && course.reviewNote ? 'Cần chỉnh sửa' : statuses[course.status]}</Badge></td>
            <td className="p-2 tabular-nums">{course.totalStudents}</td><td className="p-2 tabular-nums">{course.totalLessons}</td>
            <td className="p-2"><div className="flex justify-end gap-1">
              <Button asChild size="sm" variant="ghost"><Link href={`/courses/${course.id}/learn?preview=true`}>Xem trước</Link></Button>
              <Button asChild size="sm" variant="outline"><Link href={`/courses/${course.id}/manage`}>{course.status === 'draft' && course.reviewNote ? 'Xem góp ý' : 'Quản lý'}</Link></Button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {(offset > 0 || courses.data?.nextOffset != null) && <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!offset || courses.isFetching} onClick={() => { showResults('courses'); setOffset(Math.max(0, offset - pageSize)) }}>Trang trước</Button>
        <Button type="button" size="sm" variant="outline" disabled={courses.data?.nextOffset == null || courses.isFetching} onClick={() => {
          if (courses.data?.nextOffset != null) { showResults('courses'); setOffset(courses.data.nextOffset) }
        }}>Trang sau</Button>
      </div>}
    </section>
  </div>
}
