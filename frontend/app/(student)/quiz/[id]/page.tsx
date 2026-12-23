'use client';

import { elapsedTime } from '@/lib/course-duration';
import { useQueryClient } from '@tanstack/react-query';
import { lmsFetch } from '@/lib/session-request'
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
  kind: string;
  id: number;
  question_number: number;
  question_text: string;
  options: QuestionOption[];
  correct?: string;
  explanation: string;
}

function shuffled<T>(values: T[], token: string) {
  const items = [...values]
  let state = parseInt(token.slice(0, 8), 16) || 1
  for (let i = items.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    const j = state % (i + 1)
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function mapQuestions(items: QuestionItem[]): QuestionItem[] {
  return items.map((question, idx) => ({
    id: question.id,
    kind: question.kind || 'single',
    question_number: idx + 1,
    question_text: question.question_text,
    options: question.options || [],
    explanation: '',
  }));
}

type AttemptStatus = {
  availability: 'open' | 'resume' | 'upcoming' | 'closed' | 'pending' | 'exhausted' | 'finalizing' | 'unavailable';
  server_time: string;
  action_at: string | null;
  used: number;
}

const beforeAttempt = {
  open: 'Đồng hồ bắt đầu khi bạn mở lượt làm bài.',
  resume: 'Bạn đang có một lượt làm dở. Tiếp tục để mở bản nháp đã lưu.',
  upcoming: 'Đề chưa mở.',
  closed: 'Đã đóng đề.',
  pending: 'Bài tự luận đang chờ giảng viên chấm.',
  exhausted: 'Bạn đã dùng hết lượt làm bài.',
  finalizing: 'Đã hết giờ. Máy chủ đang ghi nhận bản nháp đã lưu.',
  unavailable: 'Đề chưa có câu hỏi. Vui lòng liên hệ giảng viên.',
}

interface ActiveQuizData {
  status: AttemptStatus;
  timeLimit?: number;
  questionCount: number;
  shuffle: boolean;
  limit?: number;
  id: number;
  title: string;
  description?: string;
  isRequired: boolean;
  pass_score: number;
  lesson_id?: number | null;
  questions: QuestionItem[];
}

export default function StudentQuizPage() {
  const router = useRouter();
  const cache = useQueryClient();
  function refreshStudyStatus() {
    for (const key of ['student', 'courses']) void cache.invalidateQueries({queryKey: [key]});
  }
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
  const [pendingReview, setPendingReview] = useState(false);
  const [attemptNo, setAttemptNo] = useState(0);
  const [correctness, setCorrectness] = useState<Record<number,boolean>>({});
  const [isPassed, setIsPassed] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [correctAnswers, setCorrectAnswers] = useState<Record<number, string>>({});
  const [explanations, setExplanations] = useState<Record<number, string>>({});
  const [startedAt, setStartedAt] = useState<number>(0);
  const [attempt, setAttempt] = useState<{ token: string; deadline: number | null } | null>(null);
  const [clock, setClock] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [conflict, setConflict] = useState(false);
  const [expiredNotice, setExpiredNotice] = useState('');
  const requestEpoch = useRef(0);
  const [starting, setStarting] = useState(false);
  const [draftVersion, setDraftVersion] = useState(0);
  const [retryCount, setRetryCount] = useState(0);
  const [draftFailed, setDraftFailed] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [attemptError, setAttemptError] = useState('');

  const [resolvedCourseId, setResolvedCourseId] = useState<string>(courseId);

  useEffect(() => { setExpiredNotice(''); }, [quizIdParam]);
  // Nạp dữ liệu bộ đề từ PostgreSQL qua RESTful API
  useEffect(() => {
    let isMounted = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    const epoch = ++requestEpoch.current;
    setConflict(false);
    setSyncing(false);
    setStarting(false);
    setSubmitting(false);
    const fetchQuizData = async () => {
      setLoading(true);
      setActiveQuiz(null);
      setErrorMessage(null);
      setAttempt(null);
      setDraftFailed(false);
      setRetryCount(0);
      setDirty(false);
      setAttemptError('');
      setIsSubmitted(false);
      setAnswers({});
      try {
        const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
        const response = await lmsFetch(`${apiUrl}/api/v1/quizzes/${quizIdParam}`, {signal: controller.signal});
        const matched = await response.json();
        if (!response.ok) throw new Error(typeof matched.detail === 'string' ? matched.detail : 'Không thể mở đề.');
        if (matched && isMounted) {
          if (!matched.attempt_status) throw new Error('Chỉ học viên đã ghi danh mới có thể làm bài kiểm tra.');
          if (courseId && courseId !== String(matched.course_id)) throw new Error('Đề không thuộc khóa học đang mở.');
          setResolvedCourseId(String(matched.course_id));
          setActiveQuiz({
            status: matched.attempt_status,
            timeLimit: matched.time_limit,
            id: matched.id,
            title: matched.title || `Đề kiểm tra trắc nghiệm #${quizIdParam}`,
            description: matched.description,
            shuffle: matched.shuffle, limit: matched.max_attempts,
            isRequired: matched.is_required !== false,
            pass_score: matched.pass_score ?? 0.6,
            lesson_id: matched.lesson_id ?? null,
            questionCount: matched.question_count ?? matched.questions?.length ?? 0,
            questions: [],
          });
        } else if (isMounted) {
          setErrorMessage(
            'Chưa thể mở bài kiểm tra.',
          );
        }
      } catch (err: any) {
        if (isMounted) {
          setErrorMessage(err.name === 'AbortError' || err instanceof TypeError ? 'Mất kết nối với máy chủ. Hãy thử lại.' : err.message || 'Chưa thể tải đề.');
        }
      } finally {
        window.clearTimeout(timeout);
        if (isMounted) setLoading(false);
      }
    };

    fetchQuizData();
    return () => {
      isMounted = false;
      window.clearTimeout(timeout);
      controller.abort();
      requestEpoch.current = epoch + 1;
    };
  }, [courseId, quizIdParam, refresh]);

  const original = activeQuiz?.questions || [];
  const questions = activeQuiz?.shuffle && attempt ? shuffled(original, attempt.token).map((q, index) => ({
    ...q, question_number: index + 1, options: shuffled(q.options, (q.id + parseInt(attempt.token.slice(8,16),16)).toString(16)),
  })) : original;

  const remaining = attempt?.deadline == null ? null : Math.max(0, Math.ceil((attempt.deadline - clock) / 1000));

  useEffect(() => {
    if (!attempt?.deadline || isSubmitted) return;
    const tick = () => setClock(Date.now());
    const timer = window.setInterval(tick, 500);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [attempt, isSubmitted]);

  const beginAttempt = async () => {
    if (!activeQuiz || starting || !['open', 'resume'].includes(activeQuiz.status.availability)) return;
    const epoch = requestEpoch.current;
    const resume = activeQuiz.status.availability === 'resume';
    setStarting(true);
    setAttemptError('');
    try {
      const token = localStorage.getItem('accessToken');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await lmsFetch(`${apiUrl}/api/v1/quizzes/${activeQuiz.id}/attempt${resume ? '?resume_only=true' : ''}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const data = await response.json();
      if (requestEpoch.current !== epoch) return;
      if (response.status === 409) setConflict(true);
      if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Không thể bắt đầu lượt làm bài.');
      const received = mapQuestions(data.questions ?? []);
      if (!received.length) throw new Error('Chưa tải được câu hỏi. Hãy mở lại lượt làm bài.');
      setActiveQuiz({ ...activeQuiz, questions: received });
      const now = Date.now();
      let restored = data.answers || {};
      try {
        const local = JSON.parse(sessionStorage.getItem('quiz-draft-' + data.attempt_token) || 'null');
        if (local?.version === data.version || (local && local.version === undefined && data.version === 0)) {
          const draft = local.answers ?? local;
          restored = Object.fromEntries(received.filter(q => typeof draft?.[q.id] === 'string' && draft[q.id].trim())
            .map(q => [q.id, draft[q.id]]));
        }
      } catch { /* The server copy is available even when storage is disabled. */ }
      setAttemptNo(data.attempt);
      setPendingReview(false);
      setDirty(JSON.stringify(restored) !== JSON.stringify(data.answers || {}));
      setAnswers(restored);
      setDraftVersion(data.version);
      // Translate server timestamps to the browser's clock for display only.
      const offset = now - Date.parse(data.server_time);
      setClock(now);
      setExpiredNotice('');
      setStartedAt(Date.parse(data.started_at) + offset);
      refreshStudyStatus();
      setAttempt({ token: data.attempt_token, deadline: data.deadline ? Date.parse(data.deadline) + offset : null });
    } catch (error) {
      if (requestEpoch.current !== epoch) return;
      setAttemptError(error instanceof Error ? error.message : 'Không thể bắt đầu lượt làm bài.');
    } finally {
      if (requestEpoch.current === epoch) setStarting(false);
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

  const [dirty, setDirty] = useState(false);
  const handleSelect = (questionId: number, value: string) => {
    if (!attempt || !activeQuiz || isSubmitted || submitting || conflict || remaining === 0) return;
    const updated = { ...answers, [questionId]: value };
    if (!value) delete updated[questionId];
    setAnswers(updated);
    setRetryCount(0);
    setDirty(true);
    try {
      sessionStorage.setItem('quiz-draft-' + attempt.token, JSON.stringify({version: draftVersion, answers: updated}));
    } catch { /* Server copy remains available. */ }
  };
  const expired = remaining === 0;
  const unsaved = dirty || syncing || draftFailed;
  const status = activeQuiz?.status;
  useEffect(() => {
    if (isSubmitted || submitting || loading || errorMessage || !status || starting) return;
    if (attempt && !expired) return;
    if (expired && attempt) {
      void cache.invalidateQueries({queryKey: ['student']});
      setExpiredNotice(unsaved
        ? 'Đã hết giờ. Kết quả chỉ tính đáp án đã đồng bộ trước hạn.'
        : 'Đã hết giờ. Máy chủ sử dụng bản nháp đã lưu trước hạn.');
      setRefresh(n => n + 1);
      return;
    }
    const wait = status.availability === 'finalizing' ? 5000 :
      status.action_at ? Date.parse(status.action_at) - Date.parse(status.server_time) + 500 : null;
    if (wait === null || wait <= 0 || wait > 2147483000) return;
    const timer = window.setTimeout(() => setRefresh(n => n + 1), wait);
    return () => window.clearTimeout(timer);
  }, [status, expired, attempt, isSubmitted, submitting, loading, errorMessage, starting, unsaved, cache]);
  useEffect(() => {
    if (!unsaved || !attempt || expired || isSubmitted) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    const reconnect = () => {
      if (retryCount > 0) { setRetryCount(0); setDirty(true); }
    };
    window.addEventListener('beforeunload', warn);
    window.addEventListener('online', reconnect);
    return () => {
      window.removeEventListener('beforeunload', warn);
      window.removeEventListener('online', reconnect);
    };
  }, [unsaved, attempt, expired, isSubmitted, retryCount]);
  useEffect(() => {
    if (conflict || !dirty || !attempt || !activeQuiz || syncing || expired || isSubmitted || submitting) return;
    const timer = window.setTimeout(async () => {
      const epoch = requestEpoch.current;
      setSyncing(true);
      setDirty(false);
      let transient = true;
      try {
        const res = await lmsFetch(`${process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000'}/api/v1/quizzes/${activeQuiz.id}/attempt/draft`, {
          method: 'PUT', signal: AbortSignal.timeout(12000), headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + localStorage.getItem('accessToken') },
          body: JSON.stringify({ answers, attempt_token: attempt.token, version: draftVersion }),
        });
        transient = res.status >= 500 || [408, 429].includes(res.status);
        const data = await res.json();
        if (requestEpoch.current !== epoch) return;
        if (res.status === 409) setConflict(true);
        if (!res.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Không thể đồng bộ đáp án.');
        setDraftVersion(data.version);
        try {
          const key = 'quiz-draft-' + attempt.token;
          const local = JSON.parse(sessionStorage.getItem(key) || 'null');
          if (local?.version === draftVersion) {
            // Keep newer keystrokes made while this request was being saved.
            sessionStorage.setItem(key, JSON.stringify({ ...local, version: data.version }));
          }
        } catch { /* The server copy is already saved. */ }
        setAttemptError('');
        setDraftFailed(false);
        setRetryCount(0);
      } catch (err) {
        if (requestEpoch.current !== epoch) return;
        setDraftFailed(true);
        if (transient && retryCount < 4) {
          setRetryCount(retryCount + 1);
          setDirty(true);
          setAttemptError('Chưa lưu được đáp án. Hệ thống sẽ tự thử lại.');
        } else {
          setAttemptError(transient ? 'Không kết nối được máy chủ. Hãy thử lưu lại.' :
            err instanceof Error ? err.message : 'Chưa đồng bộ được đáp án.');
        }
      } finally { if (requestEpoch.current === epoch) setSyncing(false); }
    }, [300, 1000, 2500, 5000, 8000][retryCount]);
    return () => clearTimeout(timer)
  }, [conflict, retryCount, dirty, attempt, activeQuiz, draftVersion, syncing, expired, isSubmitted, submitting, answers]);

  const handleSubmit = async () => {
    if (conflict || unsaved || !activeQuiz || !attempt || submitting || remaining === 0 || questions.length === 0) return;
    const missing = questions.filter(q => !answers[q.id]?.trim()).length;
    const message = missing
      ? `Còn ${missing} câu chưa trả lời. Nộp bài ngay và không tính điểm những câu này?`
      : 'Nộp bài kiểm tra? Bạn sẽ không thể sửa đáp án của lượt này.';
    const epoch = requestEpoch.current;
    if (!await confirmAction(message) || requestEpoch.current !== epoch || (attempt.deadline && Date.now() >= attempt.deadline)) return;
    setSubmitting(true);
    setAttemptError('');

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const timeSpent = startedAt ? Math.max(1, Math.round((Date.now() - startedAt) / 1000)) : 0;

      // Nộp bài trực tiếp vào PostgreSQL để backend chấm điểm và lưu QuizSubmission
      const res = await lmsFetch(`${apiUrl}/api/v1/quizzes/${activeQuiz.id}/submit`, {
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

      if (requestEpoch.current !== epoch) return;
      if (res.ok) {
        const subData = await res.json();
        if (requestEpoch.current !== epoch) return;
        refreshStudyStatus();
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
        setCorrectness(Object.fromEntries((subData.results || []).map((r: any) => [r.question_id, r.is_correct])));
        setPendingReview(Boolean(subData.pending_review));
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
        if (res.status === 409) setConflict(true);
        throw new Error(typeof body?.detail === 'string' ? body.detail : 'Không thể nộp bài. Vui lòng thử lại.');
      }
    } catch (err: any) {
      if (requestEpoch.current !== epoch) return;
      setAttemptError(err.message || 'Không thể nộp bài. Vui lòng thử lại.');
    } finally {
      if (requestEpoch.current === epoch) setSubmitting(false);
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

  if (errorMessage || !activeQuiz) {
    return (
      <div className="min-h-screen bg-background font-sans flex flex-col">
        <div className="flex-1 flex flex-col items-center justify-center p-6 text-center max-w-md mx-auto space-y-4">
          <div className="w-12 h-12 rounded-lg bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-300 flex items-center justify-center">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold text-foreground">Chưa thể mở bài kiểm tra</h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {errorMessage || 'Chưa có bộ câu hỏi ôn tập cho bài học này trong hệ thống.'}
          </p>
          <div className="pt-2 flex items-center gap-3">
            <button className="text-sm font-medium text-primary" onClick={() => setRefresh(n => n+1)}>Thử lại</button>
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
        <div className="relative space-y-2 overflow-hidden rounded-2xl border border-brand-900 launch p-5 text-brand-50 sm:p-6">
          <div className="flex items-center gap-2 text-[#a6f5d5] text-xs font-semibold uppercase tracking-wider">
            <Sparkles className="w-4 h-4 text-amber-300" />
            Bài kiểm tra
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-white">
            {activeQuiz.title}
          </h1>
          <p className="text-sm text-emerald-50/90 max-w-xl">
            {activeQuiz.description}
          </p>
        </div>

        {/* Questions List */}
        {expiredNotice && <p role="status" className="text-sm font-medium">{expiredNotice}</p>}
        {conflict && <button className="rounded-lg border px-3 py-2 text-sm font-semibold" onClick={async () => {
          if (!unsaved || await confirmAction('Tải lại trạng thái từ máy chủ? Thay đổi chưa đồng bộ trong thẻ này có thể bị mất.')) setRefresh(n => n + 1)
        }}>Tải lại trạng thái</button>}
        {attemptError && <ActionFeedback error message={attemptError} />}
        {!conflict && draftFailed && attempt && !expired && !isSubmitted && !syncing && !dirty && (
          <button type="button" className="text-sm font-medium text-primary underline"
            onClick={() => { setRetryCount(0); setDirty(true); }}>Thử lưu lại bản nháp</button>
        )}
        {!isSubmitted && (!attempt || expired) ? (
          <section className="space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm font-semibold">
              <span>{activeQuiz.questionCount} câu hỏi</span>
              <span>{activeQuiz.isRequired ? 'Đề bắt buộc' : 'Tự luyện · Không tính điểm tổng kết'}</span>
              <span>Đạt từ {Math.round(activeQuiz.pass_score*100)}%</span>
              {!!activeQuiz.timeLimit && <span>{elapsedTime(activeQuiz.timeLimit)}</span>}
              <span>Đã nộp {activeQuiz.status.used}{activeQuiz.limit ? '/'+activeQuiz.limit : ''} lượt</span>
            </div>
            <p role="status" className="text-sm text-muted-foreground">
              {expired ? 'Đã hết giờ. Đang kiểm tra bài đã nộp…' : beforeAttempt[activeQuiz.status.availability]}
              {!expired && activeQuiz.status.action_at && <span className="mt-1 block font-medium text-foreground">
                {activeQuiz.status.availability === 'upcoming' ? 'Mở đề' : 'Hạn làm bài'} · {new Date(activeQuiz.status.action_at).toLocaleString('vi-VN')}
              </span>}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-sm font-semibold">
              {!expired && !conflict && ['open','resume'].includes(activeQuiz.status.availability) &&
                <button type="button" onClick={() => void beginAttempt()} disabled={starting} className="rounded-lg bg-primary px-4 py-3 text-primary-foreground disabled:opacity-60">
                  {starting ? 'Đang mở bài…' : activeQuiz.status.availability === 'resume' ? 'Tiếp tục làm bài' : activeQuiz.status.used ? 'Bắt đầu lượt mới' : 'Bắt đầu làm bài'}
                </button>}
              {activeQuiz.status.used > 0 && <Link className="rounded-lg border px-4 py-3 text-primary" href={'/results?quiz='+activeQuiz.id}>Xem kết quả</Link>}
              <Link href="/quizzes" className="text-primary hover:underline">Tất cả bài kiểm tra</Link>
            </div>
          </section>
        ) : !isSubmitted ? (
          <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_260px]">
            <aside className="sticky top-16 z-10 space-y-3 rounded-xl border bg-card p-4 shadow-sm xl:order-last xl:top-20">
            <p className="text-sm">Lượt {attemptNo}{activeQuiz.limit ? `/${activeQuiz.limit}` : ''} · {syncing || dirty ? 'Đang lưu…' : draftFailed ? 'Chưa đồng bộ' : 'Đã đồng bộ'}</p>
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
                  {q.kind === 'multiple' && <p className="text-xs text-muted-foreground">Chọn tất cả đáp án đúng.</p>}
                  {['essay', 'fill', 'short'].includes(q.kind) && <textarea className="w-full rounded-lg border bg-background p-3 text-sm"
                    aria-label={'Trả lời câu ' + q.question_number} rows={q.kind === 'essay' ? 6 : 2}
                    placeholder={q.kind === 'essay' ? 'Nhập bài tự luận để giảng viên chấm' : 'Nhập câu trả lời'}
                    maxLength={q.kind === 'essay' ? 12000 : 500} value={answers[q.id] ?? ''} disabled={submitting || conflict}
                    onChange={e => handleSelect(q.id, e.target.value)}/>}
                  {q.options.map((opt) => {
                    const selected = answers[q.id]?.split(',') || [];
                    const isSelected = selected.includes(opt.key);
                    return (
                      <button
                        key={opt.key}
                        onClick={() => handleSelect(q.id, q.kind === 'multiple' ? (isSelected ? selected.filter(k => k !== opt.key) : [...selected,opt.key]).sort().join(',') : opt.key)}
                        disabled={submitting || conflict}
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
              {questions.some(q => !answers[q.id]?.trim()) && <a className="text-sm text-primary underline" href={'#question-' + questions.find(q => !answers[q.id]?.trim())?.id}>Đến câu chưa trả lời</a>}
              <button
                onClick={handleSubmit}
                disabled={conflict || unsaved || submitting || remaining === 0}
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
              <h2 className="text-xl font-bold text-foreground">Kết quả bài kiểm tra</h2>
              <div className="text-3xl font-bold text-brand-600 dark:text-brand-300">
                {pendingReview ? 'Chờ chấm tự luận' : `${calculatedScore} / ${questions.length}`}
              </div>
              <p className="text-xs text-muted-foreground">
                {pendingReview ? 'Bài đã được lưu. Bạn sẽ nhận thông báo khi có điểm.' : isPassed
                  ? 'Bạn đã đạt yêu cầu. Hệ thống đã lưu kết quả.'
                  : 'Bạn chưa đạt yêu cầu. Hãy xem lại các câu cần ôn tập.'}
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <Link className="text-sm font-medium text-primary hover:underline" href={'/results?quiz='+activeQuiz.id}>Lịch sử làm bài</Link>
                <button disabled={pendingReview || (!!activeQuiz.limit && attemptNo >= activeQuiz.limit)}
                  onClick={() => {
                    setRefresh(n => n + 1);
                    window.scrollTo({ top: 0 });
                  }}
                  className="px-5 py-2 rounded-lg border border-border text-xs font-bold text-secondary-foreground hover:bg-background"
                >
                  {pendingReview ? 'Đang chờ chấm' : activeQuiz.limit && attemptNo >= activeQuiz.limit ? 'Đã hết lượt' : 'Làm lại bài thi'}
                </button>
                <button
                  onClick={handleGoBack}
                  className="px-5 py-2 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shadow-md shadow-brand-100"
                >
                  Quay lại bài học
                </button>
              </div>
            </div>

            {!pendingReview && <div className="space-y-4">
              <h3 className="text-xs font-bold text-secondary-foreground uppercase tracking-wider">
                Chi tiết câu trả lời đã chấm tự động
              </h3>
              {questions.filter(q => q.kind !== 'essay').map((q) => {
                const isCorrect = correctness[q.id];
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

                    {(explanations[q.id] || q.explanation) && <div className="p-3.5 rounded-lg bg-background border border-border text-xs text-secondary-foreground space-y-1">
                      <p className="font-bold text-brand-700 dark:text-brand-300 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-amber-500" /> Giải thích
                      </p>
                      <p className="leading-relaxed text-secondary-foreground">{explanations[q.id] || q.explanation}</p>
                    </div>}
                  </div>
                );
              })}
            </div>}
          </div>
        )}
      </main>
    </div>
  );
}
