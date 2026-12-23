'use client';

import QuizAttemptReview from '@/components/course/QuizAttemptReview'
import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import Link from 'next/link';
import { ReviewLessonLink } from '@/components/course/ReviewLessonLink';
import { Suspense, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Award,
  CheckCircle2,
  Clock3,
  GraduationCap,
  Percent,
  RefreshCw,
  Target,
  XCircle,
} from 'lucide-react';
import { useStudentFeed } from '@/lib/hooks/useStudentFeed';
import { useAuth } from '@/lib/auth-context';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { StatCard } from '@/components/ui/stat-card';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { PageSkeleton } from '@/components/ui/page-skeleton';
import { cn } from '@/lib/utils';

type ResultItem = {
  id: number | string;
  quizId?: string;
  quizTitle: string;
  isRequired: boolean;
  lessonId?: number | null;
  courseId?: string;
  courseTitle: string;
  score: number | null;
  passed: boolean;
  pendingReview?: boolean;
  feedback?: string;
  submittedAt?: string | null;
  totalQuestions?: number | null;
};

type StatusFilter = 'pending' | 'all' | 'passed' | 'failed';

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'pending', label: 'Chờ chấm' },
  { value: 'passed', label: 'Đạt' },
  { value: 'failed', label: 'Chưa đạt' },
];

/** Điểm trong DB lưu thang 0–1, giao diện hiển thị theo %. */
function toPercent(score: number) {
  return Math.round((Number.isFinite(score) ? score : 0) * 100);
}

export default function ResultsPage() {
  return <Suspense fallback={<PageSkeleton />}><ResultsBody /></Suspense>
}

function ResultsBody() {
  const router = useRouter();
  const target = useSearchParams().get('quiz') || '';
  const quiz = /^[1-9]\d{0,9}$/.test(target) ? target : '';
  const { isAuthorized } = useRoleGuard(['student']);
  const { isLoading: authLoading } = useAuth();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [courseFilter, setCourseFilter] = useState('all');
  const feed = useStudentFeed<ResultItem>('results', {state: status, course: quiz ? undefined : courseFilter, quiz});
  const {rows: visibleResults, problem: error, isLoading: loading, refetch: loadResults} = feed;
  const courses = feed.first?.courses ?? [];
  const summary = feed.first?.summary;
  const total = summary?.total ?? 0;
  const metric = (value?: number | null) => value == null ? '—' : toPercent(value) + '%';

  if (!isAuthorized || authLoading) {
    return <PageSkeleton />;
  }

  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px] space-y-4">
        <PageHeader
          title="Kết quả học tập"
          description={`Thống kê ${quiz ? 'đề đang xem' : courseFilter !== 'all' ? 'khóa học đã chọn' : 'tất cả khóa học'}. Thống kê gồm các lượt đã chấm, kể cả đề tự luyện. Điểm tổng kết khóa học chỉ dùng hoạt động bắt buộc.`}
          actions={[
            {
              label: 'Làm mới',
              icon: <RefreshCw className="h-3.5 w-3.5" />,
              onClick: () => void loadResults(),
            },
          ]}
        />

        {loading && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
              {[...Array(4)].map((_, i) => (
                <Card key={i} className="p-5">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="mt-3 h-7 w-16" />
                </Card>
              ))}
            </div>
            <Card className="divide-y divide-border">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="flex items-center justify-between gap-3 p-5">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-3 w-40 sm:w-64" />
                  </div>
                  <Skeleton className="h-9 w-16" />
                </div>
              ))}
            </Card>
          </>
        )}

        {!loading && error && (
          <ErrorState message={error} actionLabel="Thử lại" onAction={() => void loadResults()} />
        )}

        {!loading && !error && total === 0 && (
          <EmptyState
            icon={<Award className="h-6 w-6" />}
            title={quiz || courseFilter !== 'all' ? "Không có kết quả phù hợp" : "Chưa có kết quả nào"}
            description="Sau khi bạn nộp bài kiểm tra, kết quả sẽ hiện ở đây."
          >
            {quiz || courseFilter !== 'all' ? (
              <Button size="sm" onClick={() => {setStatus('all');setCourseFilter('all');router.replace('/results')}}>Xem tất cả kết quả</Button>
            ) : <Button asChild size="sm"><Link href="/quizzes">Xem bài kiểm tra</Link></Button>}
          </EmptyState>
        )}

        {!loading && !error && total > 0 && (
          <>
            <div className="grid grid-cols-2 gap-2 sm:gap-4 lg:grid-cols-4">
              <StatCard icon={Award} label="Lượt nộp" value={`${total} lượt`} accent="violet" />
              <StatCard icon={Percent} label="Điểm trung bình" value={metric(summary?.average)} accent="primary" />
              <StatCard icon={Target} label="Tỉ lệ đạt" value={metric(summary?.passRate)} accent="emerald" />
              <StatCard icon={CheckCircle2} label="Điểm cao nhất" value={metric(summary?.best)} accent="amber" />
            </div>

      {quiz && <div className="flex flex-wrap items-center gap-3 text-sm">Đang xem lịch sử một đề
        <Button variant="outline" size="sm" onClick={() => {setStatus('all');setCourseFilter('all');router.replace('/results')}}>Xem tất cả kết quả</Button></div>}
      <FilterWorkspace filters={<>
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {STATUS_FILTERS.map((filter) => (
                  <Button
                    key={filter.value}
                    type="button"
                    size="sm"
                    variant={status === filter.value ? 'default' : 'outline'}
                    onClick={() => setStatus(filter.value)}
                    aria-pressed={status === filter.value}
                  >
                    {filter.label}
                  </Button>
                ))}
              </div>

              {!quiz && courses.length > 1 && (
                <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                  <GraduationCap className="h-4 w-4" />
                  <span className="block">Lọc theo khóa học</span>
                  <select
                    value={courseFilter}
                    onChange={(event) => setCourseFilter(event.target.value)}
                    className="w-full cursor-pointer rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-medium text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="all">Tất cả khóa học</option>
                    {courses.map((course) => (
                      <option key={course.id} value={course.id}>
                        {course.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
      </>}>

            {feed.updating ? <p role="status">Đang lọc kết quả…</p> : visibleResults.length === 0 ? (
              <EmptyState
                icon={<Award className="h-6 w-6" />}
                title="Không có bài nào khớp bộ lọc"
                description="Thử chọn trạng thái hoặc khóa học khác để xem kết quả."
              >
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-1"
                  onClick={() => {
                    setStatus('all');
                    if (quiz) router.replace('/results');
                    setCourseFilter('all');
                  }}
                >
                  Xóa bộ lọc
                </Button>
              </EmptyState>
            ) : (
              <Card>
                <CardContent className="divide-y divide-border p-0">
                  {visibleResults.map((result) => {
                    const percent = toPercent(result.score ?? 0);
                    return (
                      <div
                        key={result.id}
                        className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="break-words font-bold text-foreground">{result.quizTitle}</h2>
                            {result.isRequired === false && <span className="text-xs text-muted-foreground">Tự luyện · Không tính vào điểm tổng kết</span>}
                            {result.totalQuestions ? (
                              <Badge variant="secondary" className="shrink-0">
                                {result.totalQuestions} câu
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <GraduationCap className="h-3 w-3" />
                              {result.courseTitle}
                            </span>
                            <span className="inline-flex items-center gap-1">
                              <Clock3 className="h-3 w-3" />
                              {result.submittedAt
                                ? new Date(result.submittedAt).toLocaleString('vi-VN')
                                : 'Không rõ thời điểm nộp'}
                            </span>
                          </p>
                        </div>

                        <div className="flex min-w-0 flex-wrap items-center gap-3 sm:justify-end sm:gap-4">
                          {result.feedback && <p className="max-w-xs whitespace-pre-wrap break-words text-sm">{result.feedback}</p>}
                          {result.pendingReview ? <Badge variant="secondary">Chờ chấm tự luận</Badge> : <div className="text-right">
                            <p
                              className={cn(
                                'text-lg font-bold leading-tight',
                                result.passed ? 'text-emerald-600 dark:text-emerald-300' : 'text-destructive',
                              )}
                            >
                              {percent}%
                            </p>
                            <span
                              className={cn(
                                'mt-0.5 inline-flex items-center gap-1 text-xs font-semibold',
                                result.passed ? 'text-emerald-700 dark:text-emerald-300' : 'text-destructive',
                              )}
                            >
                              {result.passed ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5" />
                              )}
                              {result.passed ? 'Đạt' : 'Chưa đạt'}
                            </span>
                          </div>}

                          {result.lessonId && result.courseId && !result.pendingReview && !result.passed && (
                            <ReviewLessonLink courseId={result.courseId} lessonId={result.lessonId} />
                          )}
                          {result.quizId && <QuizAttemptReview id={result.id} title={result.quizTitle} date={result.submittedAt}/>}
                          {result.quizId && <Link className="text-sm font-medium text-primary hover:underline"
                            href={`/quiz/${result.quizId}?courseId=${result.courseId}`}>Thông tin đề</Link>}
                        </div>
                      </div>
                    );
                  })}
                </CardContent>
              </Card>
            )}

            {feed.hasNextPage && <Button disabled={feed.isFetching || feed.updating} variant="outline" onClick={() => void feed.fetchNextPage()}>Tải thêm kết quả</Button>}
      </FilterWorkspace>
          </>
        )}
      </div>
    </main>
  );
}
