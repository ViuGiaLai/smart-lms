'use client';

import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import { useEffect, useState } from 'react';
import { useInfiniteQuery, useQuery, keepPreviousData } from '@tanstack/react-query';
import { CompletionChecklist, type Completion } from '@/components/course/CompletionChecklist';
import { EditorDialog } from '@/components/ui/workspace-action';
import { apiMessage } from '@/components/account/AcademicSelect';
import Link from 'next/link';
import {
  Users,
  UserCheck,
  RefreshCw,
  Search,
  BookOpen,
  GraduationCap,
} from 'lucide-react';
import { instructorApi } from '@/lib/api';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { ProgressBar } from '@/components/course/ProgressBar';
import { PageSkeleton } from '@/components/ui/page-skeleton';

interface StudentRow {
  studentId: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  courseId: string;
  courseTitle: string;
  progress: number;
  completedLessons: number;
  totalLessons: number;
  enrolledAt: string | null;
  startedAt: string | null;
  lastActivityAt: string | null;
}

interface StudentsData {
  students: StudentRow[];
  nextOffset: number | null;
  courses: { id: string; title: string }[];
  summary: { totalEnrollments: number; uniqueStudents: number; coursesWithStudents: number; totalCourses: number };
}

const formatDate = (value: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString('vi-VN', { timeZone:'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric' });
};

export default function InstructorStudentsPage() {
  const { isAuthorized } = useRoleGuard(['instructor', 'admin']);

  const [selected, select] = useState<StudentRow>()
  const [searchQuery, setSearchQuery] = useState('')
  const [q, search] = useState('')
  const [courseFilter, setCourseFilter] = useState(() => {
    const id = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('courseId')
    return id && /^[1-9]\d{0,8}$/.test(id) ? id : 'all'
  })
  const [state, filter] = useState('all')
  const [order, sort] = useState('recent')
  useEffect(() => {
    const timer = setTimeout(() => search(searchQuery.trim()), 250)
    return () => clearTimeout(timer)
  }, [searchQuery])
  const params = {q, state, order, course_id: courseFilter === 'all' ? undefined : courseFilter}
  const list = useInfiniteQuery({
    queryKey: ['instructor-students', params], enabled:isAuthorized, initialPageParam:0,
    staleTime:0, refetchOnWindowFocus:true, placeholderData:keepPreviousData,
    queryFn: async ({pageParam, signal}) => (await instructorApi.getStudents({...params, offset:pageParam}, signal)).data.data as StudentsData,
    getNextPageParam: last => last.nextOffset,
  })
  const data = list.data?.pages[0]
  const students = list.data?.pages.flatMap(page=>page.students) || []
  const loading = list.isFetching
  const updating = list.isPlaceholderData || q !== searchQuery.trim()
  const loadStudents = () => list.refetch()
  if (!isAuthorized) {
    return <PageSkeleton />;
  }

  return (
    <div className="mx-auto max-w-7xl space-y-4 px-4 py-6 pb-16 font-sans sm:px-6 lg:px-6">
      {/* ── HEADER ── */}
      <PageHeader
        title="Học viên của tôi"
        description="Mỗi dòng là một lượt ghi danh. Xem chi tiết để kiểm tra bài còn thiếu và điểm tổng kết."
        actions={[
          {
            label: 'Làm mới',
            icon: (
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-primary' : ''}`} />
            ),
            onClick: () => void loadStudents(),
            disabled: loading,
          },
        ]}
      />

      {/* ── THỐNG KÊ NHANH ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard icon={Users} label="Học viên duy nhất" value={data?.summary.uniqueStudents ?? '—'} accent="primary" />
        <StatCard icon={UserCheck} label="Lượt ghi danh" value={data?.summary.totalEnrollments ?? '—'} accent="emerald" />
        <StatCard icon={BookOpen} label="Khóa học có học viên" value={data?.summary.coursesWithStudents ?? '—'} accent="violet" />
      </div>

      {/* ── TOOLBAR ── */}
      <FilterWorkspace title="Tìm kiếm và lọc" filters={<>
        <Input value={searchQuery} onChange={e=>setSearchQuery(e.target.value)} maxLength={100}
          placeholder="Tên hoặc email học viên" aria-label="Tên hoặc email học viên" type="search" />
        <select className="h-10 rounded-lg border bg-background px-2 text-sm" aria-label="Khóa học"
          value={courseFilter} onChange={e => setCourseFilter(e.target.value)}>
          <option value="all">Tất cả khóa học</option>
          {data?.courses.map(c => <option key={c.id} value={c.id}>{c.title}</option>)}
        </select>
        <select className="h-10 rounded-lg border bg-background px-2 text-sm" aria-label="Tiến độ bài học"
          value={state} onChange={e => filter(e.target.value)}>
          <option value="all">Tất cả tiến độ</option><option value="new">Chưa bắt đầu</option>
          <option value="studying">Đang học</option><option value="lessons_done">Đã học đủ bài bắt buộc</option>
        </select>
        <select className="h-10 rounded-lg border bg-background px-2 text-sm" aria-label="Sắp xếp"
          value={order} onChange={e => sort(e.target.value)}>
          <option value="recent">Hoạt động gần nhất</option><option value="enrolled">Ghi danh mới nhất</option>
          <option value="name">Họ tên A–Z</option>
        </select>
      </>}>
        {list.isLoading || updating ? <div role="status" aria-label="Đang tìm học viên" className="space-y-2">
          {[1,2,3].map(i=><Skeleton key={i} className="h-20 w-full"/>)}
        </div> : list.isError && !students.length ?
          <ErrorState message={apiMessage(list.error)} actionLabel="Thử lại" onAction={() => void loadStudents()}/> :
          !data?.summary.totalEnrollments ? <EmptyState icon={<GraduationCap/>} title="Chưa có lượt ghi danh"
            description="Danh sách sẽ xuất hiện khi học viên tham gia khóa học."/> :
          !students.length ? <EmptyState icon={<Search/>} title="Không tìm thấy học viên phù hợp" description="Thử đổi từ khóa hoặc bỏ bộ lọc.">
            <Button size="sm" variant="outline" onClick={()=>{setSearchQuery(''); setCourseFilter('all'); filter('all')}}>Xóa bộ lọc</Button>
          </EmptyState> :
          <Card><CardContent className="px-4 py-1">
            <ul className="divide-y">{students.map(row => <li key={row.courseId+'-'+row.studentId}
              className="grid min-w-0 items-center gap-3 py-4 text-sm sm:grid-cols-2 xl:grid-cols-[1.1fr_1fr_.85fr_auto]">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar className="h-9 w-9"><AvatarImage src={row.avatarUrl || undefined} referrerPolicy="no-referrer" alt="" className="object-cover"/>
                  <AvatarFallback>{row.name.trim().slice(0,1).toUpperCase()}</AvatarFallback></Avatar>
                <div className="min-w-0"><p className="break-words font-semibold">{row.name}</p>
                  <p className="break-all text-xs text-muted-foreground">{row.email}</p></div>
              </div>
              <div className="min-w-0"><Link href={'/courses/'+row.courseId+'/manage'} className="break-words font-medium hover:underline">{row.courseTitle}</Link>
                <p className="text-xs text-muted-foreground">Ghi danh {formatDate(row.enrolledAt)}</p>
              </div>
              <div className="min-w-0 space-y-1">
                {row.totalLessons ? <ProgressBar size="sm" progress={row.progress} label={row.completedLessons+'/'+row.totalLessons+' bài bắt buộc'}/> : <span>Chưa có bài bắt buộc</span>}
                <p className="text-xs text-muted-foreground">{row.lastActivityAt ? 'Học gần nhất '+formatDate(row.lastActivityAt) : 'Chưa bắt đầu học'}</p>
              </div>
              <Button size="sm" variant="outline" className="sm:justify-self-end" onClick={()=>select(row)}>Xem tiến độ</Button>
            </li>)}</ul>
          </CardContent></Card>}
        {list.isError && !!students.length && <ErrorState message={apiMessage(list.error)} actionLabel="Thử lại" onAction={()=>void loadStudents()}/>}
        {list.hasNextPage && !updating && <Button disabled={loading} variant="outline" onClick={()=>void list.fetchNextPage()}>{loading?'Đang tải…':'Tải thêm'}</Button>}
      </FilterWorkspace>
      {selected && <StudentProgress row={selected} close={()=>select(undefined)}/>}
    </div>
  )
}

function StudentProgress({row,close}:{row:StudentRow;close:()=>void}) {
  const result = useQuery({
    queryKey:['student-outcome',row.studentId,row.courseId], staleTime:0, retry: false,
    queryFn: async ({signal}) => (await instructorApi.getStudentOutcome(row.studentId,row.courseId,signal)).data as Completion,
  })
  return <EditorDialog close={close} title={'Tiến độ · '+row.name}>
    <p className="break-words text-sm font-medium">{row.courseTitle}</p>
    {result.isError ? <ErrorState message={apiMessage(result.error)} actionLabel="Tải lại" onAction={()=>void result.refetch()}/> :
      result.isPending ? <p role="status">Đang kiểm tra tiến độ…</p> : <>
        <p className="text-sm font-semibold text-primary">{result.data.isComplete ? 'Đã hoàn thành khóa học' : 'Chưa hoàn thành khóa học'}</p>
        <CompletionChecklist courseId={row.courseId} data={result.data} teaching/>
      </>}
  </EditorDialog>
}
