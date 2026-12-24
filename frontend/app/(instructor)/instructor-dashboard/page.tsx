'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useRoleGuard } from '@/lib/hooks/useRoleGuard'
import { instructorApi } from '@/lib/api'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/page-skeleton'
import { ErrorState } from '@/components/ui/empty-state'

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

export default function InstructorDashboardPage() {
  const { isAuthorized, user } = useRoleGuard(['instructor'])
  if (!isAuthorized || !user) return <PageSkeleton />
  return <InstructorWorkspace key={user.id} owner={user.id} />
}

function InstructorWorkspace({ owner }: { owner: string }) {
  const stats = useQuery({
    queryKey: ['instructor-dashboard-stats', owner],
    staleTime: 10_000, refetchOnWindowFocus: true, refetchInterval: 60000,
    queryFn: async () => (await instructorApi.getDashboardStats()).data.data as DashboardStats,
  })
  const router = useRouter()
  useEffect(() => {
    if (window.location.hash === '#courses') router.replace('/instructor/courses')
  }, [router])
  const latest = useQuery({
    queryKey: ['instructor-dashboard-courses', owner, 'latest'],
    staleTime: 10_000, refetchOnWindowFocus: true, refetchInterval: 60000,
    queryFn: async () => (await instructorApi.getCourses({order:'created', limit:4})).data as {
      data: {id:string; title:string; totalLessons:number}[]; total:number
    },
  })
  return <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Tổng quan giảng dạy" description="Theo dõi lớp học, duyệt ghi danh và chấm bài." actions={[{label:"Khóa học của tôi",href:"/instructor/courses"},{label:"Phân tích học tập",href:"/instructor/analytics"},{label:"Xem học viên",href:"/instructor/students"}]} />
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
        <dl className="study-stats grid gap-2 sm:grid-cols-3">
          {([
            ['Khóa học phụ trách', stats.data.totalCourses, '/instructor/courses'],
            ['Khóa học đã xuất bản', stats.data.publishedCourses, '/instructor/courses?state=published'],
            ['Học viên đã ghi danh', stats.data.totalStudents, '/instructor/students'],
          ] as const).map(([label, value, href]) => <div key={label} className="relative hover:bg-muted flex flex-row items-center justify-between rounded-lg bg-muted/80 p-3 sm:flex-col-reverse sm:items-start sm:gap-2">
            <dt className="text-xs text-muted-foreground"><Link className="after:absolute after:inset-0 hover:underline" href={href}>{label}</Link></dt><dd className="text-2xl font-bold tabular-nums text-accent-foreground">{value}</dd>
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
            <Link href="/instructor/courses?state=in_review" className="font-medium text-primary hover:underline">Khóa học chờ duyệt</Link>
            <span className="font-semibold tabular-nums">{stats.data.coursesInReview}</span>
          </li>
          {stats.data.coursesReturned > 0 && <li className="flex flex-wrap items-center justify-between gap-2">
            <Link href="/instructor/courses?state=returned" className="font-semibold text-primary hover:underline">Cần chỉnh sửa theo góp ý</Link>
            <span className="font-semibold tabular-nums">{stats.data.coursesReturned}</span>
          </li>}
        </ul>
      </section>
    </div>}
    <section className="space-y-3 rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Khóa học mới tạo</h2>
        <Button asChild size="sm" variant="outline"><Link href="/instructor/courses">Xem tất cả{latest.data && ` (${latest.data.total})`}</Link></Button>
        <Button asChild size="sm"><Link href="/courses/create">Tạo khóa học</Link></Button>
      </div>
      {latest.isPending && <p role="status">Đang tải khóa học…</p>}
      {latest.isError && <ErrorState message={apiMessage(latest.error)} actionLabel="Tải lại" onAction={() => void latest.refetch()} />}
      {latest.data?.total === 0 && <p className="text-sm text-muted-foreground">Bạn chưa phụ trách khóa học nào.</p>}
      <ul className="divide-y">{latest.data?.data.map(course => <li key={course.id}>
        <Link href={`/courses/${course.id}/manage`} className="flex items-center gap-3 py-3 text-sm hover:text-primary">
          <span className="shrink-0 text-muted-foreground">#{course.id}</span>
          <span className="mr-auto min-w-0 break-words font-medium">{course.title}</span>
          <span className="shrink-0 text-muted-foreground">{course.totalLessons} bài học</span>
        </Link>
      </li>)}</ul>
    </section>
  </div>
}
