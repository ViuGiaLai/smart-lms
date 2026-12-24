'use client';

import { useQueryClient } from '@tanstack/react-query'
import { readMenu } from '@/lib/menu-data'

import { EditorDialog } from '@/components/ui/workspace-action'
import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import { confirmAction, showNotice } from '@/components/ui/action-dialog'
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Layers,
  Sparkles,
  BookOpen,
  Clock,
  Award,
  CheckCircle2,
  Trash2,
  Eye,
  Search,
  RefreshCw,
  FileCheck,
} from 'lucide-react';
import api, { instructorApi } from '@/lib/api';
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { PageHeader } from '@/components/ui/page-header';
import { StatCard } from '@/components/ui/stat-card';
import { EmptyState, ErrorState } from '@/components/ui/empty-state';
import { PageSkeleton } from '@/components/ui/page-skeleton';

interface QuestionItem {
  kind?: string;
  id: number;
  questionNumber: number;
  questionText: string;
  options: any[];
  correctAnswer: any;
  explanation: string;
}

interface QuizBankItem {
  id: number;
  courseId: string;
  courseTitle: string;
  title: string;
  description: string;
  timeLimit: number | null;
  opensAt?: string | null;
  closesAt?: string | null;
  passScore: number;
  totalQuestions: number;
  isAiGenerated: boolean;
  createdAt: string;
  questions: QuestionItem[];
}

function localInputValue(value?: string | null) {
  return value ? new Date(Date.parse(value) + 7 * 3600_000).toISOString().slice(0, 16) : '';
}

export default function QuizBankPage() {
  const menuClient = useQueryClient()
  const { isAuthorized, user } = useRoleGuard(['instructor', 'admin']);
  const isAdmin = user?.role === 'admin';

  const [quizzes, setQuizzes] = useState<QuizBankItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCourseFilter, setSelectedCourseFilter] = useState('all');
  const [trial, setTrial] = useState<QuizBankItem | null>(null);
  const [selectedQuizPreview, setSelectedQuizPreview] = useState<QuizBankItem | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [schedule, setSchedule] = useState<QuizBankItem>();
  const [scheduleError, setScheduleError] = useState('');
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [loadError, setLoadError] = useState('');

  const fetchQuizzes = React.useCallback(async (refresh = true) => {
    setLoading(true);
    setLoadError('');
    try {
      const res = { data: await readMenu(menuClient, 'bank', refresh) };
      const list = Array.isArray(res.data?.data) ? res.data.data : (Array.isArray(res.data) ? res.data : []);
      setQuizzes(list);
      const url = new URL(window.location.href)
      const mode = url.searchParams.has('try') ? 'try' : 'preview'
      if (url.searchParams.has(mode)) {
        const requested = list.find((quiz: QuizBankItem) => String(quiz.id) === url.searchParams.get(mode))
        if (!requested) setLoadError('Không tìm thấy đề hoặc bạn không có quyền xem đề này.')
        else if (mode === 'try') setTrial(requested)
        else setSelectedQuizPreview(requested)
        url.searchParams.delete(mode)
        window.history.replaceState(window.history.state, '', url.pathname + url.search)
      }
    } catch (err) {
      setLoadError(apiMessage(err));
    } finally {
      setLoading(false);
    }
  }, [menuClient]);

  useEffect(() => {
    if (isAuthorized) void fetchQuizzes(false);
  }, [isAuthorized, fetchQuizzes]);

  const handleDeleteQuiz = async (courseId: string, quizId: number) => {
    if (!await confirmAction('Bạn có chắc chắn muốn xóa bộ đề thi này khỏi ngân hàng đề?')) return;
    setDeletingId(quizId);
    try {
      await instructorApi.deleteQuiz(courseId, quizId);
      menuClient.removeQueries({ queryKey: ['menu', 'bank'] });
      setQuizzes((prev) => prev.filter((q) => q.id !== quizId));
      if (selectedQuizPreview?.id === quizId) {
        setSelectedQuizPreview(null);
      }
    } catch (err: any) {
      await showNotice('Lỗi khi xóa bộ đề: ' + (err.response?.data?.detail || err.message));
    } finally {
      setDeletingId(null);
    }
  };

  // Lấy danh sách các khóa học duy nhất để làm bộ lọc
  const uniqueCourses = Array.from(
    new Map(quizzes.map((q) => [q.courseId, { id: q.courseId, title: q.courseTitle }])).values()
  );

  // Lọc danh sách đề thi theo tìm kiếm và khóa học
  const filteredQuizzes = quizzes.filter((q) => {
    const matchesSearch =
      q.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      q.courseTitle.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (q.description && q.description.toLowerCase().includes(searchQuery.toLowerCase()));
    const matchesCourse = selectedCourseFilter === 'all' || q.courseId === selectedCourseFilter;
    return matchesSearch && matchesCourse;
  });

  const totalQuestionsSum = quizzes.reduce((acc, curr) => acc + (curr.totalQuestions || 0), 0);

  if (!isAuthorized) {
    return <PageSkeleton />;
  }

  return (
    <div className="space-y-6 pb-16 font-sans">
      {trial && <QuizTrial quiz={trial} close={() => setTrial(null)} />}
      {loadError && <ErrorState message={loadError} actionLabel="Tải lại" onAction={() => void fetchQuizzes()} />}
      {/* ── HEADER ── */}
      <PageHeader
        badges={[
          { label: 'Khảo thí & Ngân hàng đề thi', variant: 'info' },

        ]}
        title="Ngân hàng đề kiểm tra"
        description={
          isAdmin
            ? 'Quản lý tập trung toàn bộ bộ đề kiểm tra trắc nghiệm của hệ thống. Học viên chỉ làm bài từ trang khóa học của mình.'
            : 'Quản lý các bộ đề kiểm tra trắc nghiệm thuộc khóa học bạn phụ trách. Học viên chỉ làm bài từ trang khóa học của mình.'
        }
        actions={[
          {
            label: 'Làm mới',
            icon: (
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-primary' : ''}`} />
            ),
            onClick: () => void fetchQuizzes(),
            disabled: loading,
          },
          {
            label: 'Sinh đề thi mới bằng AI',
            icon: <Sparkles className="h-4 w-4" />,
            href: '/quiz/generate',
          },
        ]}
      />

      {/* ── THỐNG KÊ NHANH ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard icon={Layers} label="Tổng số bộ đề thi đã lưu" value={quizzes.length} accent="primary" loading={loading} />
        <StatCard icon={FileCheck} label="Tổng số câu hỏi trắc nghiệm" value={totalQuestionsSum} accent="emerald" loading={loading} />
        <StatCard icon={BookOpen} label="Khóa học đã thiết lập đề thi" value={uniqueCourses.length} accent="purple" loading={loading} />
      </div>

      {/* ── THANH CÔNG CỤ TÌM KIẾM & BỘ LỌC ── */}
      <FilterWorkspace filters={<>
          <div className="relative max-w-md flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="text"
              placeholder="Tìm theo tên đề thi, nội dung hoặc khóa học..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-10 pl-9 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="text-sm font-medium">
              Lọc theo khóa:
            </label>
            <select
              value={selectedCourseFilter}
              onChange={(e) => setSelectedCourseFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-background px-3 text-xs font-medium text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="all">Tất cả khóa học ({quizzes.length})</option>
              {uniqueCourses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          </div>
      </>}>

      {/* ── DANH SÁCH BỘ ĐỀ THI TRẮC NGHIỆM ── */}
      {loading ? (
        <div className="space-y-3.5">
          {[...Array(3)].map((_, i) => (
            <Card key={i} className="p-5">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2">
                  <Skeleton className="h-5 w-16 rounded-md" />
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-5 w-20 rounded-md" />
                </div>
                <Skeleton className="h-4 w-72" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            </Card>
          ))}
        </div>
      ) : filteredQuizzes.length === 0 ? (
        <EmptyState
          icon={<Layers className="h-6 w-6" />}
          title="Chưa có đề thi nào trong ngân hàng"
          description={
            searchQuery || selectedCourseFilter !== 'all'
              ? 'Không tìm thấy bộ đề phù hợp với bộ lọc tìm kiếm hiện tại.'
              : 'Chưa có đề cho khóa học này. Bạn có thể tự soạn câu hỏi hoặc tạo đề từ học liệu.'
          }
        >
          <Button asChild variant="default" size="sm">
            <Link href="/quiz/generate">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Tạo đề thi đầu tiên với AI</span>
            </Link>
          </Button>
        </EmptyState>
      ) : (
        <div className="grid grid-cols-1 gap-3.5">
          {filteredQuizzes.map((quiz) => (
            <Card
              key={quiz.id}
              className="group transition-colors hover:border-ring/40 hover:shadow-md"
            >
              <CardContent className="flex flex-col justify-between gap-4 p-5 xl:flex-row xl:items-center">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="info" className="rounded-md text-xs font-bold">
                      Đề #{quiz.id}
                    </Badge>
                    <span className="flex max-w-xs items-center gap-1 truncate text-xs font-bold text-foreground/80">
                      <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                      <span>{quiz.courseTitle}</span>
                    </span>
                    {quiz.isAiGenerated && (
                      <Badge variant="purple" className="rounded-md text-xs font-semibold">
                        <Sparkles className="h-3 w-3 text-ai-500" />
                        Đề do AI tạo
                      </Badge>
                    )}
                  </div>

                  <h3 className="truncate text-sm font-bold text-foreground transition-colors group-hover:text-primary">
                    {quiz.title}
                  </h3>

                  <p className="line-clamp-1 text-xs text-muted-foreground">
                    {quiz.description || 'Không có mô tả chi tiết'}
                  </p>

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <FileCheck className="h-3.5 w-3.5 text-emerald-500" />
                      <strong className="font-semibold text-foreground/80">{quiz.totalQuestions}</strong> câu hỏi
                    </span>
                    <span className="flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-amber-500" />
                      <strong className="font-semibold text-foreground/80">{quiz.timeLimit ? `${Math.round(quiz.timeLimit / 60)} phút` : 'Không giới hạn'}</strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <Award className="h-3.5 w-3.5 text-ai-500" />
                      Điểm đạt: <strong className="font-semibold text-foreground/80">{Math.round(quiz.passScore * 100)}%</strong>
                    </span>
                    {quiz.createdAt && (
                      <span className="hidden text-xs text-muted-foreground/60 sm:inline-block">
                        Tạo lúc: {quiz.createdAt}
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3 xl:shrink-0 xl:border-t-0 xl:pt-0">
                  <Button variant="outline" size="sm" disabled={!quiz.questions?.length} onClick={() => setTrial(quiz)}>Làm thử</Button>
                  <Button variant="outline" size="sm" onClick={() => { setScheduleError(''); setSchedule(quiz) }}>Lịch mở đề</Button>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setSelectedQuizPreview(quiz)}
                    title="Xem các câu hỏi và đáp án chi tiết"
                  >
                    <Eye className="text-muted-foreground group-hover:text-primary" />
                    <span>Xem câu hỏi</span>
                  </Button>

                  <Button
                    variant="outline"
                    size="icon-sm"
                    onClick={() => handleDeleteQuiz(quiz.courseId, quiz.id)}
                    disabled={deletingId === quiz.id}
                    title="Xóa đề thi khỏi ngân hàng"
                  >
                    <Trash2 className="text-muted-foreground transition-colors hover:text-destructive" />
                  </Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      </FilterWorkspace>

      {/* ── MODAL XEM CHI TIẾT CÂU HỎI & ĐÁP ÁN (shadcn Dialog) ── */}
      <Dialog open={Boolean(schedule)} onOpenChange={(open) => { if (!open && !scheduleBusy) setSchedule(undefined) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Lịch mở và đóng đề</DialogTitle>
            <DialogDescription>Giờ Việt Nam (UTC+7). Để trống nếu không giới hạn.</DialogDescription></DialogHeader>
          {schedule && <form className="space-y-3" onSubmit={async (event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            const asDate = (key: string, original?: string | null) => form.get(key) === localInputValue(original) ? original ?? null :
              form.get(key) ? `${form.get(key)}:00+07:00` : null;
            setScheduleBusy(true);
              menuClient.removeQueries({ queryKey: ['menu', 'bank'] }); setScheduleError('');
            try {
              const { data } = await api.put(`/api/v1/courses/${schedule.courseId}/quizzes/${schedule.id}`, {
                opens_at: asDate('opens', schedule.opensAt), closes_at: asDate('closes', schedule.closesAt),
              });
              setQuizzes((previous) => previous.map((item) => item.id === schedule.id ? {
                ...item, opensAt: data.opens_at, closesAt: data.closes_at,
              } : item));
              setSchedule(undefined);
            } catch (error) { setScheduleError(apiMessage(error)); } finally { setScheduleBusy(false); }
          }}>
            <p className="text-sm font-medium">{schedule.title}</p>
            <label className="block space-y-1 text-sm">Mở đề<input className={fieldClass} name="opens" type="datetime-local" defaultValue={localInputValue(schedule.opensAt)} /></label>
            <label className="block space-y-1 text-sm">Đóng đề<input className={fieldClass} name="closes" type="datetime-local" defaultValue={localInputValue(schedule.closesAt)} /></label>
            {scheduleError && <ErrorState message={scheduleError} />}
            <Button disabled={scheduleBusy}>Lưu lịch</Button>
          </form>}
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(selectedQuizPreview)} onOpenChange={(open) => !open && setSelectedQuizPreview(null)}>
        <DialogContent
          className="flex max-h-[85vh] max-w-2xl flex-col p-0 sm:p-0"
          aria-describedby={undefined}
        >
          {selectedQuizPreview && (
            <>
              <DialogHeader className="border-b border-border bg-muted/50 text-left p-4">
                <div className="flex items-center gap-2 pr-8">
                  <Badge variant="info" className="rounded text-xs font-bold">
                    Đề #{selectedQuizPreview.id}
                  </Badge>
                  <span className="text-xs font-semibold text-foreground/80">
                    {selectedQuizPreview.courseTitle}
                  </span>
                </div>
                <DialogTitle className="pt-1">{selectedQuizPreview.title}</DialogTitle>
                <DialogDescription className="sr-only">
                  Chi tiết câu hỏi và đáp án của đề thi #{selectedQuizPreview.id}
                </DialogDescription>
              </DialogHeader>

              {/* Modal Questions List */}
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {selectedQuizPreview.questions && selectedQuizPreview.questions.length > 0 ? (
                  selectedQuizPreview.questions.map((q, idx) => (
                    <div key={q.id || idx} className="space-y-3 rounded-lg border border-border bg-muted/50 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-xs font-bold text-primary">Câu {idx + 1}:</span>
                        <span className="text-xs font-medium text-muted-foreground">1 điểm</span>
                      </div>
                      <p className="text-xs font-semibold leading-relaxed text-foreground">
                        {q.questionText}
                      </p>

                      {/* Options list */}
                      <div className="space-y-1.5 pt-1">
                        {(q.options || []).map((opt: any, optIdx: number) => {
                          const optKey = typeof opt === 'object' ? opt.key || String.fromCharCode(65 + optIdx) : String.fromCharCode(65 + optIdx);
                          const optText = typeof opt === 'object' ? opt.text || String(opt) : String(opt);
                          const isCorrect =
                            String(q.correctAnswer).toUpperCase().split(',').includes(String(optKey).toUpperCase()) ||
                            optIdx === q.correctAnswer;

                          return (
                            <div
                              key={optIdx}
                              className={`flex items-center justify-between rounded-lg border p-2.5 text-xs ${
                                isCorrect
                                  ? 'border-emerald-500/40 bg-emerald-500/10 font-semibold text-emerald-900 dark:text-emerald-300'
                                  : 'border-border bg-card text-muted-foreground'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`flex h-5 w-5 items-center justify-center rounded-md text-xs font-bold ${
                                    isCorrect ? 'bg-emerald-600 text-white' : 'bg-muted text-foreground/70'
                                  }`}
                                >
                                  {optKey}
                                </span>
                                <span>{optText}</span>
                              </div>
                              {isCorrect && (
                                <span className="flex items-center gap-1 text-xs font-bold uppercase text-emerald-700 dark:text-emerald-300">
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" /> Đáp án đúng
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Explanation */}
                      {q.explanation && (
                        <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-900 dark:text-amber-300">
                          <span className="font-bold">Giải thích: </span>
                          {q.explanation}
                        </div>
                      )}
                    </div>
                  ))
                ) : (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    Bộ đề này chưa có danh sách câu hỏi chi tiết trong hệ thống.
                  </div>
                )}
              </div>

              {/* Modal Footer */}
              <DialogFooter className="border-t border-border bg-muted/50 p-4">
                <span className="mr-auto text-xs font-medium text-muted-foreground">
                  Tổng cộng: {selectedQuizPreview.questions?.length || 0} câu hỏi
                </span>
                <Button variant="outline" size="sm" onClick={() => setSelectedQuizPreview(null)}>
                  Đóng
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function QuizTrial({ quiz, close }: { quiz: QuizBankItem; close: () => void }) {
  const [answers, setAnswers] = useState<Record<number, string>>({})
  const [checked, setChecked] = useState(false)
  const count = quiz.questions.length
  const normalize = (s: string) => String(s || '').trim().toUpperCase().replace(/\s+/g,' ')
  const autoCount = quiz.questions.filter(q => q.kind !== 'essay').length
  const correct = quiz.questions.filter(q => q.kind !== 'essay' && normalize(answers[q.id]) === normalize(q.correctAnswer)).length
  return <EditorDialog title={'Làm thử · ' + quiz.title} close={close}>
    <p className="text-sm text-muted-foreground">Bản xem trước dành cho người quản lý đề. Không ghi điểm hoặc tạo lượt thi.</p>
    {quiz.questions.map((question, i) => <fieldset key={question.id} className="min-w-0 space-y-2">
      <legend className="mb-2 break-words font-semibold">{i+1}. {question.questionText}</legend>
      {!question.options.length && <textarea className="w-full rounded border bg-card p-2" placeholder="Nhập câu trả lời thử" disabled={checked}
        value={answers[question.id] || ''} onChange={e => setAnswers({...answers,[question.id]: e.target.value})}/>}
      {question.options.map((option, j) => {
        const key = option.key ?? String.fromCharCode(65 + j)
        return <label key={key} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2 hover:bg-muted">
          <input type={question.kind === 'multiple' ? 'checkbox' : 'radio'} className="mt-1" name={'trial-' + question.id} disabled={checked}
            checked={answers[question.id]?.split(',').includes(key) || false}
            onChange={e => {
              const keys = new Set(answers[question.id]?.split(',').filter(Boolean))
              if (e.target.checked) keys.add(key); else keys.delete(key)
              setAnswers({...answers,[question.id]: question.kind === 'multiple' ? Array.from(keys).sort().join(',') : key})
            }}/>
          <span className="min-w-0 break-words">{key}. {option.text ?? option}</span>
        </label>
      })}
      {checked && <p className="text-sm text-muted-foreground">{question.kind === 'essay' ? 'Giảng viên chấm.' : 'Đáp án ' + question.correctAnswer + '.'} {question.explanation}</p>}
    </fieldset>)}
    <div className="sticky -bottom-4 flex flex-wrap items-center justify-between gap-2 border-t bg-card py-3 sm:-bottom-6">
      <p role="status">{checked ? 'Đúng ' + correct + '/' + autoCount + ' câu tự động' : 'Đã chọn ' + Object.keys(answers).length + '/' + count}</p>
      <Button type="button" disabled={!count || quiz.questions.some(q => !answers[q.id]?.trim())} onClick={() => {
        if (checked) setAnswers({})
        setChecked(!checked)
      }}>{checked ? 'Làm lại' : 'Kiểm tra đáp án'}</Button>
    </div>
  </EditorDialog>
}
