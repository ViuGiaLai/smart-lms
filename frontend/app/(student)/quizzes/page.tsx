'use client';

import { useListPreference } from '@/lib/hooks/useListPreference'
import { elapsedTime } from '@/lib/course-duration';
import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  HelpCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Target,
} from 'lucide-react';
import { useStudentFeed } from '@/lib/hooks/useStudentFeed';
import { useAuth } from '@/lib/auth-context';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/ui/page-header';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { PageSkeleton } from '@/components/ui/page-skeleton';
import { cn } from '@/lib/utils';

type QuizItem = {
  id: string | number;
  title: string;
  description?: string | null;
  questionCount?: number;
  isRequired?: boolean;
  opensAt?: string | null;
  closesAt?: string | null;
  maxAttempts?: number | null;
  timeLimit?: number | null;
  passScore?: number | null;
  isAiGenerated?: boolean;
  courseId: string;
  courseTitle: string;
  attempt?: Attempt | null;
  active: boolean;
  deadline?: string | null;
};

type Attempt = { best: number | null; passed: boolean; count: number; pending: boolean };


export default function QuizzesPage() {
  const { isAuthorized } = useRoleGuard(['student']);
  const { isLoading: authLoading } = useAuth();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(timer);
  }, []);
  const [search, setSearch] = useListPreference<string>('quizzes.search', '');
  const [courseFilter, setCourseFilter] = useListPreference<string>('quizzes.courseFilter', 'all');
  const [state, setState] = useListPreference<string>('quizzes.state', 'all');
  const feed = useStudentFeed<QuizItem>('quizzes', {search, course: courseFilter, state});
  const {isLoading: loading, problem: error, refetch: loadQuizzes, rows: visibleQuizzes} = feed;
  const courses = feed.first?.courses ?? [];
  const total = feed.first?.total ?? 0;
  const completedCount = feed.first?.passed ?? 0;
  const waitingForGrade = visibleQuizzes.some(q => q.active && q.deadline && Date.parse(q.deadline) <= now);
  useEffect(() => {
    if (waitingForGrade && !document.hidden) void loadQuizzes({cancelRefetch:false});
  }, [now, waitingForGrade, loadQuizzes]);

  if (!isAuthorized || authLoading) {
    return <PageSkeleton />;
  }

  return (
    <main className="px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-[1440px] space-y-4">
        <PageHeader
          title="Bài kiểm tra"
          description="Ưu tiên lượt đang làm và đề sắp đến hạn. Thời gian hiển thị theo giờ Việt Nam."
          badges={
            total > 0
              ? [
                  { label: `${total} đề`, variant: 'info' },
                  { label: `${completedCount} đã đạt`, variant: 'success' },
                ]
              : undefined
          }
          actions={[
            {
              label: 'Làm mới',
              icon: <RefreshCw className="h-3.5 w-3.5" />,
              onClick: () => void loadQuizzes(),
            },
          ]}
        />

        {loading && (
          <div className="grid gap-4 md:grid-cols-2">
            {[...Array(4)].map((_, i) => (
              <Card key={i} className="p-5">
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="mt-2 h-4 w-2/3" />
                <Skeleton className="mt-4 h-8 w-24" />
              </Card>
            ))}
          </div>
        )}

        {!loading && error && (
          <ErrorState message={error} actionLabel="Thử lại" onAction={() => void loadQuizzes()} />
        )}

        {!loading && !error && total === 0 && (
          <EmptyState
            icon={<ClipboardCheck className="h-6 w-6" />}
            title="Chưa có bài kiểm tra"
            description="Đề kiểm tra sẽ xuất hiện sau khi bạn ghi danh khóa học có đề do giảng viên tạo hoặc AI sinh tự động."
          >
            <Button asChild size="sm" className="mt-1">
              <Link href="/courses">Khám phá khóa học</Link>
            </Button>
          </EmptyState>
        )}

        {!loading && !error && total > 0 && (
          <>
      <FilterWorkspace filters={<>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative w-full sm:max-w-sm">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search} maxLength={90}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Tìm đề theo tên hoặc khóa học..."
                  className="h-10 pl-9 text-sm"
                  aria-label="Tìm kiếm bài kiểm tra"
                />
              </div>

              <select aria-label="Trạng thái đề" value={state} onChange={event => setState(event.target.value)}
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
                <option value="all">Tất cả đề</option>
                <option value="active">Đang làm</option>
                <option value="available">Có thể bắt đầu</option>
                <option value="upcoming">Sắp mở</option>
                <option value="pending">Chờ chấm</option>
                <option value="passed">Đã đạt</option>
                <option value="closed">Đã đóng hoặc hết lượt</option>
              </select>
              {(courses.length > 1 || courseFilter!=='all') && (
                <label className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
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
              {(search || state!=='all' || courseFilter!=='all') && <Button size="sm" variant="ghost"
                onClick={()=>{setState('all');setSearch('');setCourseFilter('all')}}>Xóa bộ lọc</Button>}
            </div>
      </>}>

            {feed.updating ? <p role="status">Đang tìm đề…</p> : visibleQuizzes.length === 0 ? (
              <EmptyState
                icon={<Search className="h-6 w-6" />}
                title="Không tìm thấy đề phù hợp"
                description="Thử từ khóa khác hoặc bỏ lọc khóa học để xem toàn bộ đề."
              >
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-1"
                  onClick={() => {
                    setSearch('');
                    setState('all');
                    setCourseFilter('all');
                  }}
                >
                  Xóa bộ lọc
                </Button>
              </EmptyState>
            ) : (
              <div className="grid gap-4 md:grid-cols-2">
                {visibleQuizzes.map((quiz) => {
                  const attempt = quiz.attempt;
                  const expired = quiz.active && quiz.deadline && Date.parse(quiz.deadline) <= now;
                  const closed = quiz.closesAt && Date.parse(quiz.closesAt) <= now;
                  const waiting = quiz.opensAt && Date.parse(quiz.opensAt) > now;
                  const exhausted = quiz.maxAttempts && (attempt?.count ?? 0) >= quiz.maxAttempts;
                  const passScore = Math.round((quiz.passScore ?? 0.6) * 100);
                  const timeLimit = quiz.timeLimit ? elapsedTime(quiz.timeLimit) : null;
                  return (
                    <Card key={`${quiz.courseId}-${quiz.id}`} className="flex flex-col">
                      <CardContent className="flex flex-1 flex-col gap-3 p-5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-primary">
                              {quiz.courseTitle}
                            </p>
                            <h2 className="mt-1 line-clamp-2 font-bold text-foreground">
                              {quiz.title}
                            </h2>
                          </div>
                          {quiz.active && !expired && !closed ? <Badge variant="info">Đang làm</Badge> : attempt?.passed ? (
                            <Badge variant="success" className="shrink-0">
                              <CheckCircle2 className="h-3 w-3" />
                              Đã đạt
                            </Badge>
                          ) : attempt ? (
                            <Badge variant="warning" className="shrink-0">
                              {attempt.pending ? "Chờ chấm" : "Chưa đạt"}
                            </Badge>
                          ) : (
                            <Award className="h-5 w-5 shrink-0 text-ai-500" />
                          )}
                        </div>

                        {quiz.description && (
                          <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {quiz.description}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="secondary">
                            <HelpCircle className="h-3 w-3" />
                            {quiz.isRequired === false ? 'Tự luyện · ' : 'Bắt buộc · '}{quiz.questionCount ?? 0} câu
                          </Badge>
                          {timeLimit && (
                            <Badge variant="secondary">
                              <Clock3 className="h-3 w-3" />
                              {timeLimit}
                            </Badge>
                          )}
                          <Badge variant="outline">
                            <Target className="h-3 w-3" />
                            Đạt từ {passScore}%
                          </Badge>
                          {quiz.isAiGenerated && (
                            <Badge variant="info">
                              <Sparkles className="h-3 w-3" />
                              AI tạo đề
                            </Badge>
                          )}
                        </div>

                        <div className="mt-auto flex items-center justify-between gap-3 pt-2">
                          <p
                            className={cn(
                              'text-xs font-semibold',
                              attempt?.passed ? 'text-emerald-600 dark:text-emerald-300' : 'text-muted-foreground',
                            )}
                          >
                            {quiz.active ? expired ? "Đang cập nhật kết quả" : "Lượt đang làm" : attempt
                              ? `${attempt.best == null ? 'Chờ chấm' : 'Điểm cao nhất ' + Math.round(attempt.best * 100) + '%'} · ${attempt.count}${quiz.maxAttempts ? '/' + quiz.maxAttempts : ''} lượt`
                              : quiz.maxAttempts ? `Tối đa ${quiz.maxAttempts} lượt` : 'Bạn chưa làm đề này'}
                            {(quiz.deadline || quiz.closesAt) && !expired && !closed && !waiting && <span className="block font-normal">Hạn {new Date(quiz.deadline || quiz.closesAt!).toLocaleString('vi-VN', {timeZone:'Asia/Ho_Chi_Minh'})}</span>}
                            {attempt && <Link className="mt-1 block text-primary hover:underline" href={`/results?quiz=${quiz.id}`}>Xem kết quả</Link>}
                          </p>
                          {waiting && quiz.opensAt ? <span className="text-xs">Mở lúc {new Date(quiz.opensAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</span>
                          : closed || expired || exhausted || attempt?.pending || !quiz.questionCount ? <div className="text-right text-xs">
                            <span>{closed ? 'Đã đóng' : expired ? 'Hết giờ' : !quiz.questionCount ? 'Chưa có câu hỏi' : attempt?.pending ? 'Chờ chấm' : 'Hết lượt'}</span>
                          </div> : <Button asChild variant={attempt ? 'outline' : 'default'} size="sm">
                            <Link href={`/quiz/${quiz.id}?courseId=${quiz.courseId}`}>
                              {quiz.active ? "Tiếp tục" : attempt ? (
                                <>
                                  <RotateCcw className="h-3.5 w-3.5" />
                                  Làm lại
                                </>
                              ) : (
                                <>
                                  <ClipboardCheck className="h-3.5 w-3.5" />
                                  Làm bài
                                </>
                              )}
                            </Link>
                          </Button>}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            )}
            {feed.hasNextPage && <Button disabled={feed.isFetching || feed.updating} variant="outline" onClick={() => void feed.fetchNextPage()}>Tải thêm đề</Button>}
      </FilterWorkspace>
          </>
        )}
      </div>
    </main>
  );
}
