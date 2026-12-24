'use client'

import { useListPreference } from '@/lib/hooks/useListPreference'
import { showResults } from '@/components/ui/workspace-action'
import Link from 'next/link'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { useRoleGuard } from '@/lib/hooks/useRoleGuard'
import { categoriesApi, educationLevelsApi, instructorApi } from '@/lib/api'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'
import CourseCover from '@/components/course/CourseCover'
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
  thumbnail?: string
  isInternal: boolean
  category?: { name: string }
  status: Status
  totalLessons: number
  totalStudents: number
  reviewNote?: string
}
function statusLabel(course: Course) {
  if (course.status === 'published') return course.isInternal ? 'Nội bộ' : 'Đã xuất bản'
  if (course.status === 'draft' && course.reviewNote) return 'Cần chỉnh sửa'
  return statuses[course.status]
}

type CatalogNode = { id: number; name: string; children?: CatalogNode[] }

function flattenCategories(nodes: CatalogNode[], prefix = ''): CatalogNode[] {
  return nodes.flatMap((node) => [{ id: node.id, name: prefix + node.name }, ...flattenCategories(node.children ?? [], `${prefix}— `)])
}

export default function TeachingCoursesPage() {
  const { isAuthorized, user } = useRoleGuard(['instructor'])
  const params = useSearchParams()
  if (!isAuthorized || !user) return <PageSkeleton />
  const filter = params.get('state') ?? ''
  const initial = filter === 'returned' || Object.prototype.hasOwnProperty.call(statuses, filter) ? filter : ''
  return <TeachingCourses key={user.id} owner={user.id} name={user.fullName || user.name} initial={initial} />
}

function TeachingCourses({ owner, name, initial }: { owner: string; name?: string; initial: string }) {
  const [view, setView] = useListPreference<'cards' | 'table'>('teaching.view', 'cards')
  const [term, setTerm] = useState('')
  const [q, setQ] = useState('')
  const state = initial
  function setState(value: string) {
    const url = new URL(window.location.href)
    if (value) url.searchParams.set('state', value)
    else url.searchParams.delete('state')
    window.history.replaceState(null, '', url)
  }
  const [category, setCategory] = useState('')
  const [level, setLevel] = useState('')
  const [order, setOrder] = useState(initial === 'returned' ? 'updated' : 'created')
  const [offset, setOffset] = useState(0)

  useEffect(()=>{
    if (term.trim()===q) return
    const timeout = setTimeout(()=>{ setQ(term.trim()); setOffset(0) }, 350)
    return ()=>clearTimeout(timeout)
  }, [term,q])
  const courses = useQuery({
    staleTime: 10_000, refetchOnWindowFocus: true, refetchInterval: 60000,
    queryKey: ['instructor-dashboard-courses', owner, q, state, category, level, order, offset],
    queryFn: async () => (await instructorApi.getCourses({
      q, state: state || undefined, category_id: category || undefined, education_level_id: level || undefined,
      order, offset, limit: pageSize,
    })).data as { data: Course[]; total: number; nextOffset: number | null },
  })
  const categories = useQuery({
    queryKey: ['instructor-categories'],
    queryFn: async () => flattenCategories((await categoriesApi.getTree()).data.data?.tree ?? []),
  })
  const levels = useQuery({
    queryKey: ['instructor-levels'],
    queryFn: async () => ((await educationLevelsApi.getAll()).data.data ?? []) as CatalogNode[],
  })

  const result = courses.data
  const filtered = Boolean(term || state || category || level || order !== 'created')
  const pending = courses.isFetching || q !== term.trim()
  useEffect(() => {
    if (result && offset > 0 && offset >= result.total) {
      setOffset(Math.max(0, Math.floor((result.total - 1) / pageSize) * pageSize))
    }
  }, [result, offset])

  return <div className="mx-auto max-w-7xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Khóa học của tôi" description={`${name || 'Giảng viên'} · Mã tài khoản ${owner}`}
      actions={[{ label: 'Tạo khóa học', href: '/courses/create' }]} />
    <section tabIndex={-1} id="courses" className="scroll-mt-20 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="status" className="text-sm font-medium tabular-nums">
          {result && !pending && (result.total
            ? `${offset + 1}–${offset + result.data.length} / ${result.total} khóa học${filtered ? ' phù hợp' : ''}`
            : '0 khóa học')}
          {pending && 'Đang cập nhật danh sách…'}
        </div>
        <div className="flex flex-wrap gap-2">
          {filtered && <Button size="sm" variant="ghost" onClick={()=>{
            setTerm(''); setQ(''); setState(''); setCategory(''); setLevel(''); setOrder('created'); setOffset(0)
          }}>Xóa bộ lọc</Button>}
          <div className="inline-flex rounded-lg bg-muted p-1" role="group" aria-label="Kiểu danh sách khóa học">
            <button type="button" aria-pressed={view === 'cards'} className="rounded-md px-3 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-sm" onClick={() => setView('cards')}>Thẻ</button>
            <button type="button" aria-pressed={view === 'table'} className="rounded-md px-3 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-sm" onClick={() => setView('table')}>Bảng</button>
          </div>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => void courses.refetch()}>Làm mới</Button>
        </div>
      </div>
      <form className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(205px,1.8fr)_repeat(4,minmax(0,1fr))]" onSubmit={(event) => {
        event.preventDefault(); setQ(term.trim()); setOffset(0)
      }}>
        <div className="flex items-end gap-2">
          <label className="min-w-0 flex-1 space-y-1 text-sm font-medium">Tên hoặc mã khóa học
            <input type="search" placeholder="Tên hoặc #mã…" className={fieldClass} maxLength={100} value={term} onChange={(event) => {
              setTerm(event.target.value)
              if (!event.target.value) { setQ(''); setOffset(0) }
            }} />
          </label>
          <Button type="submit" variant="outline">Tìm</Button>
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
      {courses.isError && <ErrorState message={apiMessage(courses.error)} actionLabel="Tải lại" onAction={() => void courses.refetch()} />}
      {!pending && result && !result.data.length && <p className="py-6 text-center text-sm text-muted-foreground">
        {filtered ? 'Không có kết quả. Hãy xóa bộ lọc để xem tất cả khóa học.' : 'Tài khoản này chưa phụ trách khóa học nào.'}
      </p>}
      {view === 'cards' && <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {courses.data?.data.map(course => <li key={course.id} className="flex min-w-0 flex-col gap-3 rounded-xl border p-4 transition hover:border-primary/50 hover:shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-muted-foreground">{course.category?.name} · #{course.id}</span>
            <Badge variant={course.status === 'published' ? 'success' : 'secondary'}>{statusLabel(course)}</Badge>
          </div>
          <div className="flex items-center gap-3">
            <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg bg-muted">
              <CourseCover src={course.thumbnail} alt={course.title} fill sizes="96px" className="object-cover" />
            </div>
            <h3 className="min-w-0 break-words font-semibold"><Link className="hover:text-primary" href={'/courses/'+course.id+'/manage'}>{course.title}</Link></h3>
          </div>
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
            <td className="p-2"><Link className="font-medium hover:underline" href={`/courses/${course.id}/manage`}>{course.title}</Link><p className="text-xs text-muted-foreground">{course.category?.name} · #{course.id}</p>
              {course.reviewNote && <p className="max-w-md break-words text-xs text-muted-foreground">Phản hồi kiểm duyệt · {course.reviewNote}</p>}
            </td>
            <td className="p-2"><Badge variant={course.status === 'published' ? 'success' : 'secondary'}>{statusLabel(course)}</Badge></td>
            <td className="p-2 tabular-nums">{course.totalStudents}</td><td className="p-2 tabular-nums">{course.totalLessons}</td>
            <td className="p-2"><div className="flex justify-end gap-1">
              <Button asChild size="sm" variant="ghost"><Link href={`/courses/${course.id}/learn?preview=true`}>Xem trước</Link></Button>
              <Button asChild size="sm" variant="outline"><Link href={`/courses/${course.id}/manage`}>{course.status === 'draft' && course.reviewNote ? 'Xem góp ý' : 'Quản lý'}</Link></Button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {(offset > 0 || courses.data?.nextOffset != null) && <div className="flex items-center justify-center gap-3">
        <span className="text-sm">Trang {1 + offset / pageSize}{result && ` / ${Math.ceil(result.total / pageSize)}`}</span>
        <Button type="button" size="sm" variant="outline" disabled={!offset || courses.isFetching} onClick={() => { showResults('courses'); setOffset(Math.max(0, offset - pageSize)) }}>Trang trước</Button>
        <Button type="button" size="sm" variant="outline" disabled={courses.data?.nextOffset == null || courses.isFetching} onClick={() => {
          if (courses.data?.nextOffset != null) { showResults('courses'); setOffset(courses.data.nextOffset) }
        }}>Trang sau</Button>
      </div>}
    </section>
  </div>
}
