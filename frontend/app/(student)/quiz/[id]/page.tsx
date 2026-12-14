'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import { ArrowLeft, Award, Sparkles, BookOpen, AlertCircle, RefreshCw } from 'lucide-react';
import { ActionFeedback, showResults } from '@/components/ui/workspace-action'
import { confirmAction } from '@/components/ui/action-dialog'
import { ErrorState } from '@/components/ui/empty-state';
import { trackLearningEvent } from '@/lib/analytics';

interface QuestionOption {
  key: string;
  text: string;
}

interface QuestionItem {
  id: number;
  question_number: number;
  question_text: string;
  options: QuestionOption[];
  correct?: string;
  explanation: string;
}

interface ActiveQuizData {
  id: number;
  title: string;
  description?: string;
  pass_score: number;
  lesson_id?: number | null;
  questions: QuestionItem[];
}

export default function StudentQuizPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const quizIdParam = (params?.id as string) || '';
  const courseId = searchParams?.get('courseId') || '';

  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [calculatedScore, setCalculatedScore] = useState(0);
  const [isPassed, setIsPassed] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [correctAnswers, setCorrectAnswers] = useState<Record<number, string>>({});
  const [explanations, setExplanations] = useState<Record<number, string>>({});
  const [startedAt, setStartedAt] = useState<number>(0);
  const [attempt, setAttempt] = useState<{ token: string; deadline: number | null } | null>(null);
  const [clock, setClock] = useState(0);
  const [starting, setStarting] = useState(false);
  const [draftVersion, setDraftVersion] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [attemptError, setAttemptError] = useState('');

  const [resolvedCourseId, setResolvedCourseId] = useState<string>(courseId);

  // Nạp dữ liệu bộ đề từ PostgreSQL qua RESTful API
  useEffect(() => {
    let isMounted = true;
    const fetchQuizData = async () => {
      setLoading(true);
      setErrorMessage(null);
      setAttempt(null);
      setAttemptError('');
      setIsSubmitted(false);
      setAnswers({});
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

        // 1. Thử lấy trực tiếp theo /api/v1/quizzes/{id}
        let matched: any = null;
        let accessError: string | null = null;
        try {
          const directRes = await fetch(`${apiUrl}/api/v1/quizzes/${quizIdParam}`, {
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
          });
          if (directRes.ok) {
            matched = await directRes.json();
            if (matched?.course_id) {
              setResolvedCourseId(String(matched.course_id));
            }
          } else if (directRes.status === 401 || directRes.status === 403) {
            // Giữ nguyên lý do thật (chưa đăng nhập / chưa ghi danh khóa học)
            // thay vì báo chung chung "không tìm thấy đề".
            const body = await directRes.json().catch(() => null);
            accessError =
              typeof body?.detail === 'string'
                ? body.detail
                : 'Bạn không có quyền làm bài kiểm tra này.';
          }
        } catch {}

        // 2. Nếu chưa tìm thấy, tra cứu theo danh sách quiz của khóa học
        if (!matched && !accessError && courseId) {
          const res = await fetch(`${apiUrl}/api/v1/courses/${courseId}/quizzes`, {
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
          });
          if (res.ok) {
            const list: any[] = await res.json();
            // Chỉ nhận ĐÚNG đề được yêu cầu: trước đây fallback `|| list[0]`
            // khiến học viên có thể làm nhầm đề khác trong cùng khóa.
            matched = Array.isArray(list)
              ? list.find((q) => String(q.id) === String(quizIdParam)) ?? null
              : null;
          }
        }

        if (matched && isMounted) {
          if (matched.opens_at && Date.parse(matched.opens_at) > Date.now()) {
            setErrorMessage('Bài kiểm tra chưa mở. Xem thời điểm mở đề trong lịch học.');
            return;
          }
          if (matched.closes_at && Date.parse(matched.closes_at) <= Date.now()) {
            setErrorMessage('Bài kiểm tra đã đóng.');
            return;
          }
          const mappedQuestions: QuestionItem[] = (matched.questions || []).map((q: any, idx: number) => ({
            id: q.id || idx + 1,
            question_number: idx + 1,
            question_text: q.question_text || `Câu hỏi ${idx + 1}`,
            options: (q.options || []).map((opt: any, optIdx: number) => ({
              key: typeof opt === 'object' ? (opt.key || String.fromCharCode(65 + optIdx)) : String.fromCharCode(65 + optIdx),
              text: typeof opt === 'object' ? (opt.text || String(opt)) : String(opt),
            })),
            correct: undefined,
            explanation: q.explanation || 'Chưa có giải thích cho câu hỏi này.',
          }));

          setActiveQuiz({
            id: matched.id,
            title: matched.title || `Đề kiểm tra trắc nghiệm #${quizIdParam}`,
            description: matched.description,
            pass_score: matched.pass_score ?? 0.6,
            lesson_id: matched.lesson_id ?? null,
            questions: mappedQuestions,
          });
        } else if (isMounted) {
          setErrorMessage(
            accessError || 'Không tìm thấy bài trắc nghiệm trong cơ sở dữ liệu.',
          );
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorMessage(err.message || 'Lỗi kết nối đến máy chủ cơ sở dữ liệu.');
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchQuizData();
    return () => {
      isMounted = false;
    };
  }, [courseId, quizIdParam]);

  const questions = activeQuiz?.questions || [];

  const remaining = attempt?.deadline == null ? null : Math.max(0, Math.ceil((attempt.deadline - clock) / 1000));

  useEffect(() => {
    if (!attempt?.deadline || isSubmitted) return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [attempt, isSubmitted]);

  const beginAttempt = async () => {
    if (!activeQuiz || starting) return;
    setStarting(true);
    setAttemptError('');
    try {
      const token = localStorage.getItem('accessToken');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await fetch(`${apiUrl}/api/v1/quizzes/${activeQuiz.id}/attempt`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Không thể bắt đầu lượt làm bài.');
      const now = Date.now();
      let restored = data.answers || {};
      try {
        const local = JSON.parse(sessionStorage.getItem('quiz-draft-' + data.attempt_token) || 'null');
        if (local?.version === data.version || (local && local.version === undefined && data.version === 0)) {
          const draft = local.answers ?? local;
          restored = Object.fromEntries(questions.filter(q => q.options.some(opt => opt.key === draft?.[q.id]))
            .map(q => [q.id, draft[q.id]]));
        }
      } catch { /* The server copy is available even when storage is disabled. */ }
      setAnswers(restored);
      setDraftVersion(data.version);
      setClock(now);
      setStartedAt(Date.parse(data.started_at));
      setAttempt({ token: data.attempt_token, deadline: data.deadline ? Date.parse(data.deadline) : null });
    } catch (error) {
      setAttemptError(error instanceof Error ? error.message : 'Không thể bắt đầu lượt làm bài.');
    } finally {
      setStarting(false);
    }
  };

  // Ghi nhận lượt bắt đầu làm đề (mỗi đề một lần trong phiên mở trang).
  const trackedQuizStartRef = useRef<string>('');
  useEffect(() => {
    const course = resolvedCourseId || courseId;
    if (!activeQuiz?.id || !course || !attempt) return;
    const key = attempt.token;
    if (trackedQuizStartRef.current === key) return;
    trackedQuizStartRef.current = key;
    trackLearningEvent({
      event_type: 'quiz_start',
      course_id: course,
      lesson_id: activeQuiz.lesson_id ?? null,
      metadata: { quiz_id: activeQuiz.id },
    });
  }, [activeQuiz?.id, activeQuiz?.lesson_id, resolvedCourseId, courseId, attempt]);

  const handleSelect = async (questionId: number, optKey: string) => {
    if (!attempt || !activeQuiz || syncing || isSubmitted || submitting || remaining === 0) return;
    const updated = { ...answers, [questionId]: optKey };
    setAnswers(updated);
    try {
      sessionStorage.setItem('quiz-draft-' + attempt.token, JSON.stringify({version: draftVersion, answers: updated}));
    } catch { /* Server saving works independently of browser storage. */ }
    setSyncing(true);
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/v1/quizzes/${activeQuiz.id}/attempt/draft`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem('accessToken') },
        body: JSON.stringify({ answers: updated, attempt_token: attempt.token, version: draftVersion }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Không thể đồng bộ đáp án.');
      setDraftVersion(data.version);
      setAttemptError('');
    } catch (err) {
      setAttemptError(err instanceof Error ? err.message : 'Chưa đồng bộ được đáp án.');
    } finally { setSyncing(false); }
  };

  const handleSubmit = async () => {
    if (!activeQuiz || !attempt || submitting || remaining === 0 || questions.length === 0) return;
    if (!await confirmAction('Nộp bài kiểm tra? Bạn sẽ không thể sửa đáp án của lượt này.')) return;
    setSubmitting(true);
    setAttemptError('');

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const timeSpent = startedAt ? Math.max(1, Math.round((Date.now() - startedAt) / 1000)) : 0;

      // Nộp bài trực tiếp vào PostgreSQL để backend chấm điểm và lưu QuizSubmission
      const res = await fetch(`${apiUrl}/api/v1/quizzes/${activeQuiz.id}/submit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          answers,
          draft_version: draftVersion,
          attempt_token: attempt.token,
        }),
      });

      if (res.ok) {
        const subData = await res.json();
        // Backend trả score theo thang 0–1 kèm correct_count/total_questions.
        // Ưu tiên số câu đúng backend đã chấm (tránh sai số do làm tròn).
        const totalQuestions = Number(subData.total_questions) || questions.length;
        const scoreVal = Number.isFinite(Number(subData.correct_count))
          ? Number(subData.correct_count)
          : Math.round((Number(subData.score) || 0) * totalQuestions);
        const answerMap = (subData.results || []).reduce((acc: Record<number, string>, result: any) => {
          if (result.question_id && result.correct_answer) {
            acc[result.question_id] = result.correct_answer;
          }
          return acc;
        }, {});
        const explainMap = (subData.results || []).reduce((acc: Record<number, string>, result: any) => {
          if (result.question_id && result.explanation) {
            acc[result.question_id] = result.explanation;
          }
          return acc;
        }, {});
        setCorrectAnswers(answerMap);
        setExplanations(explainMap);
        setCalculatedScore(scoreVal);
        setIsPassed(Boolean(subData.passed));
        setIsSubmitted(true);
        requestAnimationFrame(() => showResults('quiz-result'));
        try { sessionStorage.removeItem('quiz-draft-' + attempt.token); } catch { /* Storage unavailable. */ }

        const targetCourseId = resolvedCourseId || courseId;
        if (targetCourseId) {
          trackLearningEvent({
            event_type: 'quiz_submit',
            course_id: targetCourseId,
            lesson_id: activeQuiz.lesson_id ?? null,
            duration_seconds: timeSpent,
            metadata: {
              quiz_id: activeQuiz.id,
              correct_count: scoreVal,
              total_questions: totalQuestions,
              passed: Boolean(subData.passed),
            },
          });
        }

      } else {
        const body = await res.json().catch(() => null);
        throw new Error(typeof body?.detail === 'string' ? body.detail : 'Không thể nộp bài. Vui lòng thử lại.');
      }
    } catch (err: any) {
      setAttemptError(err.message || 'Không thể nộp bài. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoBack = () => {
    // Nút hứa "quay lại bài giảng" nên phải mở đúng bài của đề, không dùng history
    // (history có thể là danh sách đề hoặc trang khác).
    const backCourseId = resolvedCourseId || courseId;
    if (backCourseId) {
      const backLessonId = activeQuiz?.lesson_id;
      router.push(
        `/courses/${backCourseId}/learn${backLessonId ? `?lessonId=${backLessonId}` : ''}`
      );
      return;
    }
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back();
    } else {
      router.push('/courses');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background font-sans flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center p-6 gap-3">
          <div className="w-8 h-8 border-3 border-brand-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-secondary-foreground">Đang tải bài kiểm tra…</p>
        </div>
      </div>
    );
  }

  if (errorMessage || !activeQuiz || questions.length === 0) {
    return (
      <div className="min-h-screen bg-background font-sans flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto space-y-4">
          <div className="w-12 h-12 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-foreground">Không tìm thấy bài trắc nghiệm</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {errorMessage || 'Chưa có bộ câu hỏi ôn tập cho bài học này trong hệ thống.'}
          </p>
          <div className="pt-2 flex items-center gap-3">
            <button
              onClick={handleGoBack}
              className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition"
            >
              Quay lại khóa học
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background pb-28 md:pb-12 font-sans">
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        {/* Navigation */}
        <div className="flex items-center justify-between">
          <button
            onClick={handleGoBack}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-brand-600 dark:text-brand-300 hover:text-brand-800 dark:hover:text-brand-300 bg-card hover:bg-brand-50 dark:hover:bg-brand-950/60 border border-border px-3.5 py-2 rounded-lg shadow-2xs transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại bài giảng</span>
          </button>

          <Link
            href={resolvedCourseId || courseId ? `/courses/${resolvedCourseId || courseId}` : '/courses'}
            className="text-xs text-muted-foreground hover:text-foreground font-medium transition"
          >
            Về tổng quan khóa học
          </Link>
        </div>

        {/* Header Quiz Banner */}
        <div className="relative space-y-2 overflow-hidden rounded-lg border border-brand-900 bg-brand-950 p-6 text-brand-50">
          <div className="flex items-center gap-2 text-brand-300 text-xs font-bold uppercase tracking-wider">
            <Sparkles className="w-4 h-4 text-amber-300" />
            Bài kiểm tra
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">
            {activeQuiz.title}
          </h1>
          <p className="text-xs text-brand-200/80 max-w-xl">
            {activeQuiz.description}
          </p>
        </div>

        {/* Questions List */}
        {attemptError && <ActionFeedback error message={attemptError} />}
        {!isSubmitted && (!attempt || remaining === 0) ? (
          <div className="rounded-xl border border-border bg-card p-5">
            <p className="mb-4 text-sm text-muted-foreground">
              {!questions.length ? 'Đề chưa có câu hỏi. Vui lòng liên hệ giảng viên.' : remaining === 0 ? 'Lượt làm bài đã hết thời gian.' : `${questions.length} câu hỏi. Thời gian bắt đầu khi bạn mở lượt làm bài.`}
            </p>
            <button type="button" onClick={() => void beginAttempt()} disabled={starting || !questions.length} className="rounded-lg bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-60">
              {starting ? 'Đang mở bài…' : remaining === 0 ? 'Bắt đầu lượt mới' : 'Bắt đầu làm bài'}
            </button>
          </div>
        ) : !isSubmitted ? (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_260px]">
            <aside className="sticky top-16 z-10 space-y-3 rounded-xl border bg-card p-4 shadow-sm xl:order-last xl:top-20">
            {remaining !== null && <p className="text-accent-foreground text-sm font-semibold tabular-nums" role="timer">Thời gian còn lại {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}</p>}
              <p className="text-xs font-semibold text-muted-foreground">Đã trả lời {Object.keys(answers).length} / {questions.length} câu</p>
              <nav aria-label="Chuyển đến câu hỏi" className="flex max-h-48 gap-1.5 overflow-auto xl:flex-wrap">
                {questions.map(q => <a href={'#question-'+q.id} key={q.id} aria-label={'Câu '+q.question_number}
                  className={'grid h-9 w-9 shrink-0 place-items-center rounded-lg font-semibold '+(answers[q.id] ? 'bg-primary text-primary-foreground' : 'bg-muted hover:bg-accent')}>{q.question_number}</a>)}
              </nav>
            </aside>
            <div className="min-w-0 space-y-4">
            {questions.map((q) => (
              <div
                key={q.id}
                id={'question-'+q.id}
                className="scroll-mt-64 xl:scroll-mt-24 bg-card rounded-xl p-5 border border-border shadow-2xs space-y-3"
              >
                <div className="flex items-start gap-3">
                  <span className="w-6 h-6 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                    {q.question_number}
                  </span>
                  <p className="text-xs sm:text-sm font-bold text-foreground leading-snug">
                    {q.question_text}
                  </p>
                </div>

                <div className="space-y-2 pl-9">
                  {q.options.map((opt) => {
                    const isSelected = answers[q.id] === opt.key;
                    return (
                      <button
                        key={opt.key}
                        onClick={() => handleSelect(q.id, opt.key)}
                        disabled={syncing || submitting}
                        aria-pressed={isSelected}
                        className={`w-full text-left p-3 rounded-lg border text-xs transition flex items-center gap-3 ${
                          isSelected
                            ? 'bg-brand-50/80 dark:bg-brand-950/60 border-brand-600 text-brand-900 dark:text-brand-300 font-bold ring-2 ring-brand-500/20'
                            : 'bg-card border-border hover:border-border text-secondary-foreground'
                        }`}
                      >
                        <span
                          className={`w-5 h-5 rounded-full border text-xs font-bold flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-brand-600 border-brand-600 text-white'
                              : 'border-border text-muted-foreground'
                          }`}
                        >
                          {opt.key}
                        </span>
                        <span className="flex-1">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            <div className="pt-2 flex flex-wrap items-center justify-end gap-2">
              {Object.keys(answers).length < questions.length && <a className="text-sm text-primary underline" href={'#question-' + questions.find(q => !answers[q.id])?.id}>Đến câu chưa trả lời</a>}
              <button
                onClick={handleSubmit}
                disabled={syncing || submitting || Object.keys(answers).length < questions.length}
                className="rounded-md bg-primary px-8 py-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
              >
                {submitting ? 'Đang chấm điểm trên máy chủ...' : `Nộp bài & Chấm điểm (${Object.keys(answers).length}/${questions.length} câu)`}
              </button>
            </div>
          </div>
            </div>
        ) : (
          /* Results View with AI Explanations */
          <div tabIndex={-1} id="quiz-result" className="space-y-6">
            <div className="bg-card rounded-lg p-6 border border-border shadow-md text-center space-y-3">
              <div className="w-14 h-14 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-300 mx-auto flex items-center justify-center shadow-inner">
                <Award className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold text-foreground">Kết quả Kiểm tra của bạn</h2>
              <div className="text-3xl font-bold text-brand-600 dark:text-brand-300">
                {calculatedScore} / {questions.length}
              </div>
              <p className="text-xs text-muted-foreground">
                {isPassed
                  ? 'Bạn đã đạt yêu cầu. Hệ thống đã lưu kết quả.'
                  : 'Bạn chưa đạt yêu cầu. Hãy xem lại các câu cần ôn tập.'}
              </p>
              <div className="pt-2 flex justify-center gap-3">
                <button
                  onClick={() => {
                    setIsSubmitted(false);
                    setAttempt(null);
                    setAttemptError('');
                    setDraftVersion(0);
                    setAnswers({});
                    setCorrectAnswers({});
                    setExplanations({});
                    window.scrollTo({ top: 0 });
                  }}
                  className="px-5 py-2 rounded-lg border border-border text-xs font-bold text-secondary-foreground hover:bg-background"
                >
                  Làm lại bài thi
                </button>
                <button
                  onClick={handleGoBack}
                  className="px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md shadow-brand-100"
                >
                  Quay lại bài học
                </button>
              </div>
            </div>

            {/* Explanations */}
            <div className="space-y-4">
              <h3 className="text-xs font-bold text-secondary-foreground uppercase tracking-wider">
                Giải thích đáp án chi tiết từ AI Tutor
              </h3>
              {questions.map((q) => {
                const isCorrect = answers[q.id] === correctAnswers[q.id];
                return (
                  <div
                    key={q.id}
                    className={`bg-card rounded-lg p-5 border shadow-2xs space-y-3 ${
                      isCorrect ? 'border-emerald-200 dark:border-emerald-800' : 'border-red-200 dark:border-red-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-xs sm:text-sm font-bold text-foreground">
                        Câu {q.question_number}: {q.question_text}
                      </p>
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-md shrink-0 ${
                          isCorrect
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                        }`}
                      >
                        {isCorrect ? 'Đúng' : 'Chưa đúng'}
                      </span>
                    </div>

                    <div className="text-xs space-y-1 text-secondary-foreground pl-4 border-l-2 border-border">
                      <p>
                        Đáp án của bạn:{' '}
                        <span className="font-bold">{answers[q.id] || 'Chưa chọn'}</span>
                      </p>
                      <p>
                        Đáp án chính xác:{' '}
                        <span className="font-bold text-emerald-600 dark:text-emerald-300">{correctAnswers[q.id] || '—'}</span>
                      </p>
                    </div>

                    <div className="p-3.5 rounded-lg bg-background border border-border text-xs text-secondary-foreground space-y-1">
                      <p className="font-bold text-brand-700 dark:text-brand-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Giải thích sư phạm:
                      </p>
                      <p className="leading-relaxed text-secondary-foreground">{explanations[q.id] || q.explanation}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
