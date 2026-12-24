'use client';

import { useListPreference } from '@/lib/hooks/useListPreference'
import { AdmissionRequests } from '@/components/course/AdmissionRequests'
import { useActiveVideo } from '@/components/course/StudyPlayer'
import CourseCover from '@/components/course/CourseCover'
import { studyAction, videoTime, lessonPath, lastStudy } from '@/lib/study-action'
import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import { useQueryClient } from '@tanstack/react-query'
import { prepareCourse } from '@/lib/course-load'
import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  GraduationCap,
  Play,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { coursesApi } from '@/lib/api';
import { Enrollment } from '@/types';
import { useAuth } from '@/lib/auth-context';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { ProgressBar } from '@/components/course/ProgressBar';
import { PageSkeleton } from '@/components/ui/page-skeleton';

export default function MyCoursesPage() {
  const { isAuthorized } = useRoleGuard(['student']);
  const { user, isLoading: authLoading } = useAuth();
  const active = useActiveVideo()
  const courseCache = useQueryClient()
  const [status,setStatus] = useState('')
  const [search, setSearch] = useListPreference<string>('my-courses.search', '');

  const { data, isLoading: loading, isError, refetch: loadCourses } = useQuery<{data:Enrollment[]}>({
    queryKey: ['student', user?.id, 'enrolled-dashboard'],
    queryFn: async () => (await coursesApi.getEnrolled()).data,
    enabled: isAuthorized && !authLoading,
    staleTime: 10_000,
  })
  const items = useMemo(() => data?.data ?? [], [data])
  const error = isError ? 'Không thể tải danh sách khóa học đã đăng ký.' : ''

  const sortedItems = useMemo(() => {
    const rank = (e: Enrollment) => String(e.courseId) === active?.courseId ? 0
      : e.learningStatus === 'completed' ? 3 : e.learningStatus === 'not_started' ? 2 : 1
    const date = (e: Enrollment) => Date.parse(e.lastAccessedAt || e.enrolledAt || '') || 0
    return [...items].sort((a,b) => rank(a)-rank(b) || date(b)-date(a))
  }, [items,active?.courseId])
  const recent = sortedItems.find(e => String(e.courseId) === active?.courseId ||
    (e.learningStatus === 'in_progress' && e.resumeLesson && !e.resumeLesson.completed))
  const live = active && active.courseId === String(recent?.courseId) ? active : null
  const recentLabel = recent?.resumeLesson?.accessedAt
    ? 'Học gần nhất · ' + lastStudy(recent.resumeLesson.accessedAt)
    : 'Bài tiếp theo · Lần học cuối ' + lastStudy(recent?.lastAccessedAt)
  const visibleItems = useMemo(() => {
    const normalize = (text:string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d')
    const keyword = normalize(search.trim())
    return sortedItems.filter(item => (!status || status === item.learningStatus) &&
      normalize([item.course?.title,item.course?.category?.name,item.course?.instructor?.fullName,
        item.resumeLesson?.section,item.resumeLesson?.title].join(' ')).includes(keyword))
  }, [sortedItems,search,status])

  const summary = useMemo(() => {
    const completed = items.filter((item) => item.learningStatus === 'completed').length;
    const inProgress = items.filter(
      (item) => item.learningStatus === 'in_progress',
    ).length;
    const average =
      items.length > 0
        ? Math.round(items.reduce((acc, item) => acc + (item.progress || 0), 0) / items.length)
        : 0;
    return { completed, inProgress, average };
  }, [items]);

  if (!isAuthorized || authLoading) {
    return <PageSkeleton />;
  }

  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px] space-y-4">
        <PageHeader
          title="Khóa học của tôi"
          description="Các khóa học bạn đã ghi danh, tiến độ thực tế và chứng chỉ hoàn thành khóa học."
          actions={[
            { label: 'Khám phá khóa học', icon: <Search className="h-3.5 w-3.5" />, href: '/courses' },
            {
              label: 'Làm mới',
              icon: <RefreshCw className="h-3.5 w-3.5" />,
              onClick: () => void loadCourses(),
            },
          ]}
        />

        <AdmissionRequests />
        {loading && (
          <div className="grid gap-4 md:grid-cols-2">
            {[...Array(4)].map((_, i) => (
              <Card key={i} className="p-5">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="mt-3 h-3 w-1/2" />
                <Skeleton className="mt-3 h-2 w-full rounded-full" />
                <Skeleton className="mt-4 h-8 w-28" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <ErrorState message={error} actionLabel="Thử lại" onAction={() => void loadCourses()} />
        )}

        {!loading && !error && items.length === 0 && (
          <EmptyState
            icon={<BookOpen className="h-6 w-6" />}
            title="Bạn chưa có khóa học nào"
            description="Ghi danh một khóa học để bắt đầu xem bài giảng, hỏi đáp cùng Trợ lý AI và làm bài kiểm tra."
          >
            <Button asChild size="sm" className="mt-1">
              <Link href="/courses">Khám phá khóa học</Link>
            </Button>
          </EmptyState>
        )}

        {!loading && !error && items.length > 0 && (
          <>
            <div className="study-stats grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
              <StatCard icon={BookOpen} label="Đã ghi danh" value={`${items.length} khóa`} accent="primary" />
              <StatCard icon={TrendingUp} label="Đang học" value={`${summary.inProgress} khóa`} accent="violet" />
              <StatCard icon={CheckCircle2} label="Đã hoàn thành" value={`${summary.completed} khóa`} accent="emerald" />
              <StatCard icon={GraduationCap} label="Tiến độ bài học" value={`${summary.average}%`} accent="amber" />
            </div>

            {recent && (live || recent.resumeLesson) && <section className="launch flex flex-wrap items-center gap-4 rounded-2xl p-4 text-white sm:p-5">
              <div className="relative hidden aspect-video w-40 overflow-hidden rounded-xl border border-white/20 sm:block">
                <CourseCover src={recent.course?.thumbnail} alt="" fill sizes="160px" className="object-cover"/>
              </div>
              <div className="min-w-0 flex-1 basis-60 space-y-1">
                <p className="text-xs font-semibold text-cyan-200">{live ? (live.playing ? 'Đang phát' : 'Đã tạm dừng') : recentLabel}</p>
                <h2 className="text-lg font-bold">{recent.course?.title}</h2>
                <p className="text-sm text-indigo-50">{live && live.lessonId !== recent.resumeLesson?.id ? live.title : recent.resumeLesson && lessonPath(recent.resumeLesson)}</p>
              </div>
              <Button asChild className="bg-white text-indigo-800 hover:bg-indigo-50">
                <Link onPointerDown={() => { if (!live) prepareCourse(courseCache, String(recent.courseId), true) }} href={`/courses/${recent.courseId}/learn?lessonId=${live?.lessonId || recent.resumeLesson?.id}`}>
                  <Play size={16}/>{live ? 'Về bài học' : 'Học tiếp'}{Boolean(live || recent.resumeLesson?.position) && ' · '+videoTime(live?.position ?? recent.resumeLesson?.position ?? 0)}
                </Link>
              </Button>
            </section>}
      <FilterWorkspace filters={<>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Tìm khóa học, chương, bài hoặc giảng viên…"
                className="h-10 pl-9 text-sm"
                aria-label="Tìm khóa học của tôi"
              />
            </div>
            <select aria-label="Trạng thái học tập" className="h-10 border border-input px-3" value={status} onChange={e=>setStatus(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="in_progress">Đang học</option>
              <option value="not_started">Chưa bắt đầu</option>
              <option value="completed">Đã hoàn thành</option>
            </select>
      </>}>

            {visibleItems.length === 0 ? (
              <EmptyState
                icon={<Search className="h-6 w-6" />}
                title="Không tìm thấy khóa học phù hợp"
                description="Thử một từ khóa khác trong danh sách khóa học của bạn."
              >
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-1"
                  onClick={() => {setSearch('');setStatus('')}}
                >
                  Xóa bộ lọc
                </Button>
              </EmptyState>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {visibleItems.map((item) => {
                  const progress = Math.min(100, item.progress || 0);
                  const point = item.resumeLesson
                  const now = active?.courseId === String(item.courseId) ? active : null
                  const ongoing = item.learningStatus === 'in_progress' || !!now
                  const next = studyAction(item);
                  const isCompleted = item.learningStatus === 'completed';
                  const totalLessons = item.totalLessons || 0;
                  const completedLessons = item.completedLessons || 0;
                  return (
                    <Card key={item.id} className="flex flex-col">
                      <CardContent className="flex flex-1 flex-col p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="relative hidden aspect-video w-24 shrink-0 overflow-hidden rounded-lg sm:block">
                            <CourseCover src={item.course?.thumbnail} alt="" fill sizes="96px" className="object-cover"/>
                          </div>
                          <div className="min-w-0 flex-1">
                            <h2 className="line-clamp-2 font-bold text-foreground">
                              {item.course?.title || `Khóa học #${item.courseId}`}
                            </h2>
                            {item.course?.category?.name && (
                              <p className="mt-1 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                                {item.course.category.name}
                              </p>
                            )}
                          </div>
                          <Badge variant={isCompleted ? 'success' : ongoing ? 'info' : 'secondary'} className="shrink-0">
                            {isCompleted ? (
                              <>
                                <CheckCircle2 className="h-3 w-3" />
                                Hoàn thành
                              </>
                            ) : ongoing ? (
                              progress >= 100 ? 'Xong bài học' : 'Đang học'
                            ) : (
                              'Chưa bắt đầu'
                            )}
                          </Badge>
                        </div>

                        <div className="mt-3 space-y-1 rounded-xl bg-muted/70 px-3 py-2 text-[13px]">
                          {point && <p className="font-medium text-accent-foreground">
                            {now && now.lessonId !== point.id ? now.title : lessonPath(point)}
                          </p>}
                          <p className="text-xs text-muted-foreground">
                            {now ? (now.playing ? 'Đang phát' : 'Tạm dừng') : item.lastAccessedAt ? 'Lần học cuối · '+lastStudy(item.lastAccessedAt) : 'Chưa bắt đầu'}
                            {(now || (point && point.position > 0 && !point.completed)) && <b className="ml-2 text-primary">
                              {videoTime(now?.position ?? point?.position ?? 0)}
                              {point && point.duration > 0 && (!now || now.lessonId===point.id) && ' / '+videoTime(point.duration)}
                            </b>}
                          </p>
                        </div>
                        <p className="mt-3 text-xs text-muted-foreground">
                          {completedLessons}/{totalLessons} bài bắt buộc đã hoàn thành
                        </p>
                        {next.hint && !isCompleted && (!point || next.hint !== lessonPath(point)) && (
                          <p className="mt-1 text-xs text-muted-foreground">{next.hint}</p>
                        )}

                        <div className="mt-2 flex items-center gap-3">
                          <ProgressBar value={progress} size="sm" className="flex-1" />
                          <span className="w-10 shrink-0 text-right text-xs font-bold text-primary">
                            {progress}%
                          </span>
                        </div>

                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-4">
                          <Button asChild variant="outline" size="sm" className="text-primary hover:bg-primary/10">
                            <Link onPointerDown={() => { if (!now && next.href.includes('/learn')) prepareCourse(courseCache, String(item.courseId), true) }} href={now && next.href.includes('/learn') ? `/courses/${now.courseId}/learn?lessonId=${now.lessonId}` : next.href}>
                              <Play className="h-3.5 w-3.5" />
                              {now && next.href.includes('/learn') ? 'Về bài đang xem' : next.label}
                            </Link>
                          </Button>

                          {progress >= 100 || isCompleted ? (
                            <Button asChild variant="default" size="sm">
                              <Link href={next.href.startsWith('/certificates/') ? `/courses/${item.courseId}/learn` : `/certificates/${item.courseId}`}>
                                <Award className="h-3.5 w-3.5" />
                                {next.href.startsWith('/certificates/') ? 'Ôn lại' : 'Điều kiện'}
                              </Link>
                            </Button>
                          ) : (
                            <Link
                              href={`/courses/${item.courseId}`}
                              onPointerDown={() => prepareCourse(courseCache, String(item.courseId))}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground transition hover:text-primary"
                            >
                              Chi tiết khóa học
                              <ArrowRight className="h-3 w-3" />
                            </Link>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
      </FilterWorkspace>
          </>
        )}
      </div>
    </main>
  );
}
