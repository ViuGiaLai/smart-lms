'use client';

import { loadCourse, loadProgress } from '@/lib/course-load'
import { LessonNextStep } from '@/components/course/LessonNextStep';
import { courseDuration } from '@/lib/course-duration'
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useVideoControl } from '@/components/course/StudyPlayer'
import { useLessonPlayback } from '@/lib/hooks/useLessonPlayback';
import { CreateStudyCard } from '@/components/course/StudyCards';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Award,
  CheckCircle,
  FileText,
  HelpCircle,
  Sparkles,
  BookOpen,
  ListOrdered,
  Clock,
  PlayCircle,
  Download,
  Share2,
  ChevronRight,
  ChevronLeft,
  Layers,
  FileCheck,
  PanelRightClose,
  PanelRightOpen,
  X,
  Eye,
  GraduationCap,
  Edit3,
  RefreshCw,
} from 'lucide-react';
import VideoPlayer, {getYouTubeVideoId} from '@/components/course/VideoPlayer';
import YouTubeRoom from '@/components/course/YouTubeRoom';
import { lessonCards, type Checkpoint } from '@/components/course/video-study';
import ProgressBar from '@/components/course/ProgressBar';
import dynamic from 'next/dynamic';
const ChatBox = dynamic(() => import('@/components/ai-tutor/ChatBox'), {
  loading: () => <p role="status" className="p-4 text-sm">Đang mở Gia sư AI…</p>,
});
import { coursesApi, youtubeApi } from '@/lib/api';
import { trackLearningEvent } from '@/lib/analytics';

interface LessonItem {
  required?: boolean;
  section_id?: number | null;
  id: string | number;
  title: string;
  duration?: number | string;
  durationText?: string;
  video_url?: string;
  videoUrl?: string;
  order_index?: number;
  order?: number;
  transcript?: string;
  subtitleStatus?: 'none' | 'ready' | 'ingested' | 'failed' | 'missing' | string;
  subtitleLanguage?: string | null;
  captionSource?: string;
  description?: string;
  resources_url?: string;
}

/** Bản ghi trong bảng lesson_materials (file PDF/DOCX/PPTX/video đã lưu cloud). */
interface LessonMaterialItem {
  id: string | number;
  kind: 'document' | 'video' | string;
  title: string;
  file_url?: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  status?: string;
  error_message?: string | null;
}

function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Nhãn loại tệp thân thiện thay vì hiển thị MIME type thô. */
function materialTypeLabel(material: LessonMaterialItem): string {
  const name = (material.title || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'PDF';
  if (name.endsWith('.docx') || name.endsWith('.doc')) return 'Word';
  if (name.endsWith('.pptx') || name.endsWith('.ppt')) return 'Slide';
  if (material.mime_type?.includes('pdf')) return 'PDF';
  if (material.mime_type?.includes('word')) return 'Word';
  if (material.mime_type?.includes('presentation')) return 'Slide';
  return 'Tài liệu';
}

/** Rút gọn URL nguồn học liệu thành tên miền (giữ URL đầy đủ ở tooltip). */
function sourceLabel(url?: string): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}



export default function LearnPage() {
  const router = useRouter();
  const params = useParams();
  const searchParams = useSearchParams();
  const courseId = (params?.id as string) || '';
  const initialLessonId = searchParams?.get('lessonId') || '';
  // URL can prefill the composer. Only a user gesture submits a question.
  const askedQuestion = (searchParams?.get('ask') || '').trim();
  const wantsAIChat = searchParams?.get('askAI') === 'true' || askedQuestion.length > 0;
  // Mốc tua video khi mở từ trích dẫn timestamp của AI Tutor (?t=<giây>).
  const rawStartParam = Number(searchParams?.get('t') || 0);
  const startSeconds =
    Number.isFinite(rawStartParam) && rawStartParam > 0
      ? Math.min(Math.floor(rawStartParam), 24 * 3600)
      : 0;

  const [resolvedCourseId, setResolvedCourseId] = useState<string>(
    /^\d+$/.test(courseId) ? courseId : '',
  );

  const [lessons, setLessons] = useState<LessonItem[]>([]);
  const [courseTitle, setCourseTitle] = useState('Đang tải khóa học...');
  const [activeLessonId, setActiveLessonId] = useState<string>(initialLessonId);
  const [watched, setWatched] = useState<Record<string, number>>({});
  const cache = useQueryClient();
  const [progressFailed, setProgressFailed] = useState(false);
  const [progressRetry, setProgressRetry] = useState(0);
  const [completedLessonIds, setCompletedLessonIds] = useState<string[]>([]);
  const [activeTab, setActiveTab] = useState<'overview' | 'materials' | 'quiz' | 'summary'>('overview');
  type Review = {
    state: 'missing' | 'ready' | 'queued' | 'processing' | 'empty' | 'failed' | 'quota';
    data: {
      summary: string;
      key_points: string[];
      flashcards: Array<{question:string; answer:string; topic?:string}>;
      keywords: string[];
      checkpoints?: Checkpoint[];
    } | null;
  };
  const [retrying, setRetrying] = useState(false);
  const [flippedCards, setFlippedCards] = useState<Record<number, boolean>>({});
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [mobilePlaylistOpen, setMobilePlaylistOpen] = useState(false);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [excerpt, setExcerpt] = useState('')
  const [draft, setDraft] = useState<{lesson:string; text:string; token:number}>()
  useEffect(() => {
    function collect() {
      const selection = window.getSelection()
      const area = document.querySelector('[data-lesson-reading]')
      if (area && selection?.anchorNode && selection.focusNode &&
          area.contains(selection.anchorNode) && area.contains(selection.focusNode)) {
        setExcerpt(selection.toString().trim().slice(0, 1200))
      }
    }
    document.addEventListener('selectionchange', collect)
    return () => document.removeEventListener('selectionchange', collect)
  }, [])

  const [courseQuizzes, setCourseQuizzes] = useState<any[]>([]);
  const [lessonMaterials, setLessonMaterials] = useState<LessonMaterialItem[]>([]);
  const [materialsLoading, setMaterialsLoading] = useState(false);
  const [materialsError, setMaterialsError] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [completion, setCompletion] = useState<Record<string,'idle'|'saving'|'error'>>({});

  const [currentUser, setCurrentUser] = useState<any>(null);
  const [courseInstructorId, setCourseInstructorId] = useState<number | null>(null);
  // Yêu cầu tua video tại chỗ khi học viên bấm mốc thời gian trong câu trả lời AI.
  const [seekRequest, setSeekRequest] = useState<{ seconds: number; token: number } | null>(null);
  const [savedPositions, setSavedPositions] = useState<Record<string, number>>({});
  const [sectionNames, setSectionNames] = useState<Record<string, string>>({});
  // Transcript bài thật dài 1.500-2.300 ký tự: mặc định thu gọn để trang không bị kéo dài.
  const [showFullTranscript, setShowFullTranscript] = useState(false);
  // 403/401 từ API bài học = chưa ghi danh, khác với khóa học thật sự chưa có bài.
  const [accessError, setAccessError] = useState<'' | 'not-enrolled' | 'unknown'>('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // Phòng học yêu cầu đăng nhập: khách chỉ xem được catalog, không xem bài giảng.
    if (!localStorage.getItem('accessToken')) {
      const current = `${window.location.pathname}${window.location.search}`;
      router.replace(`/?auth=login&next=${encodeURIComponent(current)}`);
      return;
    }
    try {
      const stored = localStorage.getItem('currentUser');
      if (stored) setCurrentUser(JSON.parse(stored));
    } catch {}
  }, [router]);

  useEffect(() => {
    const tab = searchParams?.get('tab');
    if (tab === 'overview' || tab === 'materials' || tab === 'quiz' || tab === 'summary') {
      setActiveTab(tab);
    }
    if (wantsAIChat || tab === 'chat') {
      if (window.matchMedia('(min-width: 1024px)').matches) setIsChatOpen(true);
      else setMobileChatOpen(true);
    }
  }, [searchParams, wantsAIChat]);

  const isOwner = Boolean(
    currentUser &&
    courseInstructorId &&
    Number(currentUser.id) === Number(courseInstructorId)
  );
  const isAdmin = currentUser?.role === 'admin';
  const isStaff = isOwner || isAdmin;

  // Responsive default setup
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const isMobile = window.innerWidth < 1024;
      if (isMobile) {
        setIsSidebarOpen(false);
      }
    }
  }, []);

  // Tải danh sách bài học và tiến độ thực tế từ Database qua API
  useEffect(() => {
    let isMounted = true;
    const fetchCourseData = async () => {
      setIsLoading(true);
      setAccessError('');
      setSavedPositions({});
      setCompletedLessonIds([]);
      setProgressFailed(false);
      setWatched({});
      setSeekRequest(null);
      try {
        // Progress has its own access checks. Its failure must not hide a valid lesson.
        const progress = (id: string) => loadProgress(cache, id).catch(error => {
          const status = error?.response?.status;
          return [401, 403, 404].includes(status) ? { denied: true } : null;
        });
        const pendingProgress = /^\d+$/.test(courseId) ? progress(courseId) : null;
        const res = await loadCourse(cache, courseId);
        let numericCourseId = /^\d+$/.test(courseId) ? courseId : '';
        let loadedLessons: LessonItem[] = [];
        if (res?.data && isMounted) {
          const c = res.data;
          if (!c.canAccessLessons) {
            setLessons([]);
            setAccessError('not-enrolled');
            return;
          }
          numericCourseId = String(c.id);
          setResolvedCourseId(numericCourseId);
          setCourseTitle(c.title || 'Khóa học trực tuyến');
          setSectionNames(Object.fromEntries((c.sections ?? []).map((section: { id: number; title: string }) => [section.id, section.title])));
          if (c.instructor?.id) {
            setCourseInstructorId(Number(c.instructor.id));
          }
          if (c.lessons && c.lessons.length > 0) {
            setLessons(c.lessons);
            const queryLessonId = new URLSearchParams(window.location.search).get('lessonId');
            const matchedLesson = queryLessonId
              ? c.lessons.find((l: any) => String(l.id) === String(queryLessonId))
              : null;
            loadedLessons = c.lessons;
            setActiveLessonId(String(matchedLesson ? matchedLesson.id : c.lessons[0].id));
          } else {
            setLessons([]);
          }
          setCourseQuizzes(c.quizzes ?? []);
        }

        // Tải tiến độ thực tế đã lưu trong PostgreSQL.
        // Lỗi tiến độ (403 khi chưa ghi danh) KHÔNG được làm mất danh sách bài đã có.
        if (numericCourseId && isMounted) {
          const progRes = await (pendingProgress ?? progress(numericCourseId));
          // A prefetched position is single-use. Reopening after playback reads the server again.
          if (isMounted) cache.removeQueries({queryKey: ['courses', 'progress', numericCourseId], exact: true});
          if (isMounted && progRes?.denied) {
            cache.removeQueries({ queryKey: ['courses', 'detail'] });
            setLessons([]);
            setAccessError('not-enrolled');
            return;
          }
          if (isMounted && !progRes?.data) setProgressFailed(true);
          if (progRes?.data && isMounted) {
            const p = progRes.data;
            if (Array.isArray(p.completedLessons)) setCompletedLessonIds(p.completedLessons.map(String));
            setSavedPositions(p.positions ?? {});
            setWatched(p.percentages ?? {});
            // Không có ?lessonId (nút "Học tiếp"): mở đúng bài chưa hoàn thành đầu tiên
            // thay vì luôn quay về bài 1.
            const requested = new URLSearchParams(window.location.search).get('lessonId');
            if (loadedLessons.length && !loadedLessons.some(item => String(item.id) === requested)) {
              const done = new Set((p.completedLessons || []).map((id: any) => String(id)));
              const resumeLesson = loadedLessons.find((l) => String(l.id) === String(p.resumeLessonId ?? p.lastLessonId) && !done.has(String(l.id)))
                || loadedLessons.find((l) => l.required !== false && !done.has(String(l.id)))
                || loadedLessons.find((l) => !done.has(String(l.id)));
              if (resumeLesson) setActiveLessonId(String(resumeLesson.id));
            }
          }
        }
      } catch (err) {
        console.error('Lỗi tải dữ liệu bài giảng từ máy chủ:', err);
        if (isMounted) {
          const status = (err as { response?: { status?: number } })?.response?.status;
          setAccessError(status === 403 || status === 401 ? 'not-enrolled' : 'unknown');
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    fetchCourseData();
    return () => {
      isMounted = false;
    };
  }, [cache, courseId, progressRetry]);

  // A different deep link can target this course while its lesson list is already loaded.
  useEffect(() => {
    if (initialLessonId && lessons.some(item => String(item.id) === initialLessonId)) {
      setActiveLessonId(initialLessonId);
    }
  }, [initialLessonId, lessons]);

  const currentLesson =
    lessons.find((l) => String(l.id) === String(activeLessonId)) || lessons[0];

  // Keep the current draft and stream alive when collapsing the tutor. A new
  // lesson should not load a hidden history or receive the previous draft.
  const [openedLesson, setOpenedLesson] = useState<string>()
  const chatVisible = mobileChatOpen || isChatOpen
  const activeChatId = String(currentLesson?.id ?? '')
  useEffect(() => {
    if (chatVisible) setOpenedLesson(activeChatId)
    else if (openedLesson !== activeChatId) setOpenedLesson(undefined)
  }, [chatVisible, activeChatId, openedLesson])
  const seekToCitation = React.useCallback((seconds:number) => {
    setSeekRequest({seconds, token: Date.now()})
    setMobileChatOpen(false)
    document.getElementById('lesson-content')?.scrollTo({top:0})
  }, [])
  // Ghi nhận lượt mở bài học (chỉ học viên, tránh nhiễu số liệu bởi giảng viên).
  useEffect(() => {setExcerpt('');setDraft(undefined)}, [currentLesson?.id])
  const lastTrackedLessonRef = useRef('');
  useEffect(() => {
    if (isLoading || currentUser?.role !== 'student' || !resolvedCourseId || !currentLesson?.id) return;
    const key = `${resolvedCourseId}:${currentLesson.id}`;
    if (lastTrackedLessonRef.current === key) return;
    lastTrackedLessonRef.current = key;
    trackLearningEvent({
      event_type: 'lesson_view',
      course_id: resolvedCourseId,
      lesson_id: currentLesson.id,
    });
  }, [resolvedCourseId, currentLesson?.id, currentUser?.role, isLoading]);

  const measuredLessonId = currentLesson?.id;
  useEffect(() => {
    if (isLoading || currentUser?.role !== 'student' || !resolvedCourseId || !measuredLessonId) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const track = (event_type: 'study_start' | 'study_pulse') =>
      trackLearningEvent({ event_type, course_id: resolvedCourseId, lesson_id: measuredLessonId });
    const update = () => {
      const active = document.visibilityState === 'visible' && document.hasFocus();
      if (active && timer === undefined) {
        track('study_start');
        timer = setInterval(() => track('study_pulse'), 15000);
      } else if (!active && timer !== undefined) {
        clearInterval(timer);
        timer = undefined;
      }
    };
    update();
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, [currentUser?.role, isLoading, resolvedCourseId, measuredLessonId]);

  const currentIndex = lessons.findIndex((l) => String(l.id) === String(activeLessonId));

  // Học liệu đính kèm thật từ bảng lesson_materials (PDF/DOCX/PPTX tải lên cloud).
  // `resources_url` cũ chỉ là fallback cho dữ liệu trước khi có bảng học liệu.
  useEffect(() => {
    const lessonId = currentLesson?.id;
    if (!resolvedCourseId || lessonId === undefined || lessonId === null) {
      setLessonMaterials([]);
      setMaterialsError('');
      return;
    }
    let isMounted = true;
    setMaterialsLoading(true);
    setMaterialsError('');
    coursesApi
      .getLessonMaterials(resolvedCourseId, lessonId)
      .then((res) => {
        if (!isMounted) return;
        const payload = res.data?.data ?? res.data;
        const items: LessonMaterialItem[] = Array.isArray(payload) ? payload : [];
        setLessonMaterials(items.filter((item) => item.kind !== 'video' && Boolean(item.file_url)));
      })
      .catch((err) => {
        if (!isMounted) return;
        setLessonMaterials([]);
        setMaterialsError('Không tải được danh sách học liệu của bài học.');
        console.warn('Không tải được học liệu bài học:', err);
      })
      .finally(() => {
        if (isMounted) setMaterialsLoading(false);
      });
    return () => {
      isMounted = false;
    };
  }, [resolvedCourseId, currentLesson?.id]);

  // `resources_url` là dữ liệu cũ; chỉ hiển thị khi không trùng tệp đã có trong lesson_materials.
  const resourceUrl = currentLesson?.resources_url || '';
  const showResourceFallback =
    Boolean(resourceUrl) && !lessonMaterials.some((item) => item.file_url === resourceUrl);

  const quizCourseId = resolvedCourseId || courseId;
  const lessonQuizzes = courseQuizzes.filter(q => q.lesson_id != null && String(q.lesson_id) === String(currentLesson?.id));
  const courseTests = courseQuizzes.filter(q => q.lesson_id == null);
  const availableTests = [...lessonQuizzes, ...courseTests].sort((a,b) => Number(a.is_required === false) - Number(b.is_required === false));
  const quizLink = (id: string | number) => isStaff ? '/quiz/bank?preview=' + id : '/quiz/' + id + '?courseId=' + quizCourseId;
  const targetQuizId = availableTests.length === 1 ? availableTests[0].id : null;

  const {courseProgress, allRequiredDone, nextLessonId} = useMemo(() => {
    const done = new Set(completedLessonIds.map(String));
    const required = lessons.filter(lesson => lesson.required !== false);
    const remaining = required.filter(lesson => !done.has(String(lesson.id)));
    const following = currentIndex < 0 ? [] : lessons.slice(currentIndex + 1);
    const unfinished = (lesson: LessonItem) => !done.has(String(lesson.id));
    const next = isStaff || !done.has(String(currentLesson?.id)) ? following[0]
      : following.find(lesson => lesson.required !== false && unfinished(lesson))
        ?? remaining[0] ?? following.find(unfinished);
    return {
      courseProgress: required.length ? Math.round(1000 * (required.length - remaining.length) / required.length) / 10 : 0,
      allRequiredDone: required.length > 0 && remaining.length === 0,
      nextLessonId: next?.id,
    };
  }, [lessons, completedLessonIds, currentIndex, currentLesson?.id, isStaff]);

  const isCurrentCompleted = completedLessonIds.includes(String(currentLesson?.id));

  const transcriptLines = useMemo(
    () =>
      (currentLesson?.transcript || '')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    [currentLesson?.transcript],
  );
  const hasIngestedYoutubeTranscript = currentLesson?.subtitleStatus === 'ingested';

  const lid = String(currentLesson?.id ?? '')
  const completeState = completion[lid] || 'idle'
  const lessonProgress = isCurrentCompleted ? 100 : Math.min(99, Math.round(watched[lid] || 0))
  const playback = useLessonPlayback(lid, !isLoading && currentUser?.role === 'student' && !isCurrentCompleted)
  const citationStart = !initialLessonId || initialLessonId === lid ? startSeconds : 0
  const handleManualComplete = async () => {
    if (currentUser?.role !== 'student' || !currentLesson || !resolvedCourseId || isCurrentCompleted || completeState === 'saving') return
    setCompletion(prev => ({...prev, [lid]:'saving'}))
    try {
      const result = await coursesApi.markLessonComplete(resolvedCourseId, lid, playback.position(lid) ?? 0)
      if (!result.data?.data?.isCompleted) throw new Error('Chưa ghi nhận hoàn thành.')
      setCompletedLessonIds(prev => prev.includes(lid) ? prev : [...prev, lid])
      setCompletion(prev => ({...prev, [lid]:'idle'}))
      for (const key of ['student','lesson-options','courses']) void cache.invalidateQueries({queryKey:[key]})
    } catch {
      setCompletion(prev => ({...prev, [lid]:'error'}))
    }
  }

  const handleLessonChange = (lessonId: string | number) => {
    setSeekRequest(null);
    setActiveLessonId(String(lessonId));
    const address = new URL(window.location.href);
    address.searchParams.set('lessonId', String(lessonId));
    for (const key of ['t', 'tab', 'ask', 'askAI']) address.searchParams.delete(key);
    window.history.replaceState(null, '', address.pathname + address.search);

    const position = playback.position(String(lessonId))
    if (position != null) setSavedPositions(prev => ({...prev, [String(lessonId)]:position}))
    document.getElementById('lesson-content')?.scrollTo({top:0})

    setMobilePlaylistOpen(false);
    setShowFullTranscript(false);
    setActiveTab('overview');
    setFlippedCards({});
  };

  const youtube = getYouTubeVideoId(currentLesson?.video_url || currentLesson?.videoUrl);
  const videoControl = useVideoControl()
  useEffect(() => {
    if (!isLoading && currentLesson && !youtube) videoControl?.clear()
  }, [videoControl, isLoading, currentLesson, youtube])
  const reviewId = currentLesson?.id;
  const review = useQuery<Review>({
    queryKey: ['lesson-review', currentUser?.id, resolvedCourseId, reviewId],
    enabled: !isLoading && !!currentUser && !!resolvedCourseId && !!reviewId,
    queryFn: async () => {
      const response = await coursesApi.lessonReview(resolvedCourseId, reviewId!);
      if (response.data.state === 'missing') {
        return (await coursesApi.summarizeLesson(resolvedCourseId, reviewId!)).data;
      }
      return response.data;
    },
    staleTime: 30000,
    gcTime: 0,
    retry: 1,
    refetchInterval: query => {
      if (query.state.error || (!youtube && activeTab !== 'summary')) return false;
      const state = query.state.data?.state;
      return state === 'processing' || state === 'queued' ? 5000 : false;
    },
  });
  const reviewState = review.data?.state;
  const currentSummary = useMemo(() => {
    const data = review.data?.data;
    if (review.isError || !data) return null;
    return { ...data, flashcards: lessonCards(data.flashcards) };
  }, [review.data, review.isError]);
  const reviewMessage = review.isError ? 'Không tải được nội dung ôn tập. Kiểm tra kết nối và quyền truy cập.'
    : reviewState === 'empty' ? 'Bài này chưa có đủ văn bản, phụ đề hoặc tài liệu đã xử lý để tạo bản ôn tập.'
    : reviewState === 'quota' ? 'Đã hết lượt tạo nội dung hôm nay. Hệ thống sẽ tự tiếp tục khi hạn mức được đặt lại.'
    : reviewState === 'failed' ? 'AI chưa tạo được bản ôn tập. Vui lòng thử lại sau ít phút.'
    : review.isPending ? 'Đang tải bản ôn tập…'
    : 'Bản ôn tập đang được chuẩn bị. Bạn có thể tiếp tục học và quay lại sau.';
  async function retryReview() {
    if (retrying || !reviewId) return;
    setRetrying(true);
    try {
      if (reviewState === 'failed') await coursesApi.summarizeLesson(resolvedCourseId, reviewId, true);
    } catch {
      // Refresh the authoritative state even if the retry request was interrupted.
    } finally {
      await review.refetch();
      setRetrying(false);
    }
  }

  // Đóng các drawer mobile bằng Esc và khóa cuộn nền khi đang mở.
  useEffect(() => {
    if (!mobilePlaylistOpen && !mobileChatOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMobilePlaylistOpen(false);
      setMobileChatOpen(false);
    };
    document.addEventListener('keydown', handleKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [mobilePlaylistOpen, mobileChatOpen]);

  if (isLoading) {
    return (
      <div role="status" className="lesson-room h-dvh overflow-hidden bg-background text-foreground">
        <div className="flex h-16 items-center gap-5 border-b bg-card px-8">
          <Link href={`/courses/${courseId}`} className="text-sm font-semibold">← Quay lại</Link>
          <span className="truncate text-sm">{courseTitle || 'Đang mở bài học…'}</span>
        </div>
        <div className="grid grid-cols-[2fr_1fr] gap-5 p-6 motion-safe:animate-pulse">
          <div className="space-y-4">
            <div className="aspect-video rounded-2xl bg-slate-950" />
            <div className="h-32 rounded-2xl border bg-card" />
          </div>
          <div className="space-y-5 rounded-2xl border bg-card p-5">
            <div className="h-7 w-36 rounded-lg bg-muted" />
            <div className="h-28 rounded-xl bg-muted" />
          </div>
        </div>
      </div>
    );
  }

  if (lessons.length === 0) {
    return (
      <div className="lesson-room flex flex-col h-dvh bg-[#0c1212] text-zinc-100 items-center justify-center font-sans p-6 text-center">
        <div className="max-w-md bg-[#151f1e] border border-[#303d3a] rounded-lg p-8 space-y-4 shadow-xl">
          <div className="w-14 h-14 rounded-lg bg-brand-500/10 text-brand-400 border border-brand-500/20 flex items-center justify-center mx-auto">
            <BookOpen className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white mb-1">
              {accessError === 'not-enrolled'
                ? 'Bạn chưa ghi danh khóa học này'
                : 'Khóa học đang được cập nhật'}
            </h2>
            <p className="text-xs text-zinc-400 leading-relaxed">
              {accessError === 'not-enrolled'
                ? `Khóa học "${courseTitle}" chưa có trong danh sách ghi danh của bạn. Hãy đăng ký học để xem bài giảng, tài liệu và dùng trợ lý AI.`
                : accessError === 'unknown'
                  ? `Không tải được nội dung khóa "${courseTitle}". Vui lòng thử lại hoặc mở trang giới thiệu khóa.`
                  : `Khóa học "${courseTitle}" hiện chưa có bài giảng nào được xuất bản. Giảng viên đang tiếp tục hoàn thiện học liệu.`}
            </p>
          </div>
          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              onClick={() =>
                router.push(accessError === 'not-enrolled' ? `/courses/${courseId}` : '/courses')
              }
              className="px-4 py-2.5 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold transition shadow-md shadow-brand-500/20"
            >
              {accessError === 'not-enrolled' ? 'Đăng ký học' : 'Xem các khóa học khác'}
            </button>
            <button
              onClick={() => router.push(`/courses/${courseId}`)}
              className="px-4 py-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-semibold transition"
            >
              Xem giới thiệu khóa
            </button>
          </div>
        </div>
      </div>
    );
  }

  const playerProps: React.ComponentProps<typeof VideoPlayer> = {
    videoUrl: currentLesson.video_url || currentLesson.videoUrl,
    startSeconds: citationStart || savedPositions[lid] || 0,
    seekRequest: seekRequest ?? undefined,
    title: currentLesson.title,
    onPlay: () => {
      if (isStaff || !resolvedCourseId) return;
      trackLearningEvent({
        event_type: 'video_play',
        course_id: resolvedCourseId,
        lesson_id: currentLesson.id,
      });
    },
    onProgress: (p, position, paused) => {
      if (isStaff || isCurrentCompleted) return
      const value = Math.min(99, Math.round(p))
      if (Number.isFinite(value)) setWatched(old => value > (old[lid] || 0) ? {...old,[lid]:value} : old)
      playback.report(p, position, paused)
    },
    onEnded: () => {
      if (isStaff) return;
      const dur = typeof currentLesson.duration === 'number' ? currentLesson.duration : 0;
      if (!resolvedCourseId) return;
      trackLearningEvent({
        event_type: 'video_complete',
        course_id: resolvedCourseId,
        lesson_id: currentLesson.id,
        duration_seconds: dur,
      });
      void handleManualComplete();
    }
  }
  const lessonTools = (
    <div key={String(currentLesson.id)+'-'+activeTab} className="soft-enter p-3 sm:p-4">
                {activeTab === 'overview' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                      <h1 className="text-base sm:text-lg font-bold text-white leading-snug">
                        {currentLesson.title}
                      </h1>
                    </div>
                    {currentLesson.description?.trim() && (
                      <p data-lesson-reading className="max-w-prose whitespace-pre-wrap break-words text-sm leading-7 text-zinc-200 selection:bg-emerald-700 selection:text-white sm:text-base">
                        {currentLesson.description}
                      </p>
                    )}
                    {currentUser?.role === 'student' && <>
                      {currentLesson.description?.trim() && <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-300/5 p-3">
                        <Sparkles size={16} className="text-emerald-300"/>
                        <span className="min-w-0 flex-1 basis-48 text-sm text-zinc-200">{excerpt ? '“'+excerpt.slice(0,115)+(excerpt.length>115?'…':'')+'”' : 'Chọn đoạn chưa hiểu để hỏi Gia sư AI.'}</span>
                        {excerpt && <button onClick={()=>{setExcerpt('');window.getSelection()?.removeAllRanges()}} className="rounded-lg px-2 py-2 text-xs">Bỏ chọn</button>}
                        <button className="rounded-lg bg-emerald-300 px-3 py-2 text-xs font-semibold text-zinc-950" onClick={()=>{
                          setDraft({lesson:String(currentLesson.id), token:Date.now(), text:excerpt
                            ? 'Giải thích đoạn này bằng ví dụ trong bài và hỏi tôi một câu để kiểm tra: “'+excerpt+'”'
                            : 'Giúp tôi hiểu ý chính của bài “'+currentLesson.title+'” bằng một ví dụ.'})
                          if(window.innerWidth < 1024) setMobileChatOpen(true)
                          else setIsChatOpen(true)
                        }}>{excerpt?'Hỏi về đoạn này':'Giải thích bài'}</button>
                      </div>}
                      <CreateStudyCard key={currentLesson.id} lessonId={Number(currentLesson.id)} title={currentLesson.title}/>
                    </>}
                    {!youtube && transcriptLines.length > 0 && <div className="rounded-lg bg-[#0c1212]/90 border border-[#303d3a]">
                      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#303d3a]">
                        <span className={`flex items-center gap-1.5 text-xs font-semibold ${
                          hasIngestedYoutubeTranscript ? 'text-emerald-400' : 'text-zinc-400'
                        }`}>
                          <FileCheck className="w-3.5 h-3.5 shrink-0" />
                          {hasIngestedYoutubeTranscript
                            ? `Transcript YouTube${currentLesson?.subtitleLanguage ? ` (${currentLesson.subtitleLanguage})` : ''} · đã nhúng AI`
                            : 'Nội dung bài giảng'}
                        </span>
                        {transcriptLines.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowFullTranscript((prev) => !prev)}
                            aria-expanded={showFullTranscript}
                            className="shrink-0 text-xs font-bold text-brand-400 hover:text-brand-300"
                          >
                            {showFullTranscript ? 'Thu gọn' : 'Mở rộng'}
                          </button>
                        )}
                      </div>

                        <div
                          className={`space-y-1.5 overflow-y-auto px-3 py-2 ${
                            showFullTranscript ? 'max-h-[32rem]' : 'max-h-40'
                          }`}
                        >
                          {transcriptLines.map((line, idx) => {
                            // Chỉ hiển thị mốc có thật trong transcript.
                            const match = line.match(
                              /^\[(\d{1,2}:\d{2}(?::\d{2})?)\s*[–-]\s*(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.*)$/,
                            );
                            const timeStamp = match ? `${match[1]}–${match[2]}` : null;
                            const textContent = match ? match[3] : line;

                            return (
                              <p key={idx} className="text-sm leading-relaxed text-zinc-300">
                                {timeStamp && (
                                  <span className="mr-1.5 font-mono text-xs font-bold text-brand-400">
                                    {timeStamp}
                                  </span>
                                )}
                                {textContent}
                              </p>
                            );
                          })}
                        </div>
                    </div>}
                  </div>
                )}

                {activeTab === 'materials' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h3 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                        Học liệu &amp; Slide bài giảng đính kèm
                      </h3>
                      {materialsLoading && (
                        <span className="text-xs text-zinc-500">Đang tải...</span>
                      )}
                    </div>

                    {lessonMaterials.map((material) => {
                      const meta = [materialTypeLabel(material), formatFileSize(material.size_bytes)]
                        .filter(Boolean)
                        .join(' · ');
                      return (
                        <div
                          key={material.id}
                          className="p-2.5 rounded-lg bg-[#0c1212] border border-[#303d3a] flex items-center justify-between gap-3 hover:border-brand-500/40 transition group"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-8 h-8 rounded-lg bg-brand-500/10 text-brand-400 flex items-center justify-center shrink-0">
                              <FileText className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p
                                className="text-xs font-bold text-white group-hover:text-brand-300 transition truncate"
                                title={material.title}
                              >
                                {material.title}
                              </p>
                              <p className="text-xs text-zinc-500 truncate">
                                {meta ? `${meta} · Tài liệu đính kèm của bài giảng` : 'Tài liệu đính kèm của bài giảng'}
                              </p>
                            </div>
                          </div>
                          <a
                            href={material.file_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              if (isStaff || !resolvedCourseId || !currentLesson) return;
                              trackLearningEvent({
                                event_type: 'material_open',
                                course_id: resolvedCourseId,
                                lesson_id: currentLesson.id,
                                metadata: {
                                  material_id: material.id,
                                  kind: material.kind,
                                  title: material.title.slice(0, 160),
                                },
                              });
                            }}
                            className="text-xs text-brand-400 hover:text-white bg-brand-500/10 hover:bg-brand-600 px-3 py-1.5 rounded-lg font-bold transition flex items-center gap-1.5 shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" /> Mở tài liệu
                          </a>
                        </div>
                      );
                    })}

                    {showResourceFallback ? (
                      <div className="p-2.5 rounded-lg bg-[#0c1212] border border-[#303d3a] flex items-center justify-between gap-3 hover:border-brand-500/40 transition group">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-lg bg-brand-500/10 text-brand-400 flex items-center justify-center shrink-0">
                            <FileText className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p
                              className="text-xs font-bold text-white group-hover:text-brand-300 transition truncate"
                              title={resourceUrl}
                            >
                              {sourceLabel(resourceUrl)}
                            </p>
                            <p className="text-xs text-zinc-500 truncate">
                              {/^https?:\/\//i.test(resourceUrl) ? 'Liên kết tham khảo bên ngoài' : 'Tên tài liệu tham khảo · Chưa có đường dẫn'}
                            </p>
                          </div>
                        </div>
                        {/^https?:\/\//i.test(resourceUrl) && <a href={resourceUrl} target="_blank" rel="noopener noreferrer"
                          className="text-xs text-indigo-200 hover:text-white bg-indigo-500/20 px-3 py-2 rounded-lg font-bold shrink-0">
                          Mở liên kết ↗
                        </a>}
                      </div>
                    ) : null}

                    {materialsError && (
                      <p
                        role="alert"
                        className="text-xs leading-relaxed text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2"
                      >
                        {materialsError}
                      </p>
                    )}

                    {!materialsLoading &&
                      lessonMaterials.length === 0 &&
                      !showResourceFallback && (
                        <div className="p-8 rounded-lg bg-[#151f1e]/60 border border-[#303d3a] text-center space-y-2">
                          <FileText className="w-8 h-8 text-zinc-500 mx-auto" />
                          <p className="text-sm font-semibold text-zinc-300">Chưa có tài liệu đính kèm cho bài học này</p>
                          <p className="text-xs text-zinc-500">Giảng viên có thể tải lên slide bài giảng hoặc file PDF từ trang Quản lý bài học.</p>
                        </div>
                      )}
                  </div>
                )}

                {activeTab === 'quiz' && (
                  <section className="space-y-3" aria-label="Bài kiểm tra">
                    {!availableTests.length && <p className="text-sm text-zinc-300">Chưa có bài kiểm tra cho bài học này.</p>}
                    {availableTests.map(quiz => {
                      const future = quiz.opens_at && Date.parse(quiz.opens_at) > Date.now()
                      const past = quiz.closes_at && Date.parse(quiz.closes_at) <= Date.now()
                      const status = past ? 'Đã đóng' : future ? 'Mở lúc ' + new Date(quiz.opens_at).toLocaleString('vi-VN') : ''
                      return <article key={quiz.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-700 bg-[#151f1e] p-4">
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs text-brand-300">{quiz.is_required === false ? 'Tự luyện · Không tính điểm tổng kết' : 'Bắt buộc'} · {quiz.lesson_id == null ? 'Cả khóa học' : 'Bài học hiện tại'}</p>
                          <h3 className="font-semibold text-white">{quiz.title}</h3>
                          <p className="text-xs text-zinc-300">{status || (quiz.question_count ?? quiz.questions.length) + ' câu hỏi'}</p>
                        </div>
                        {(isStaff || (!status && (quiz.question_count ?? quiz.questions.length) > 0)) && <Link href={quizLink(quiz.id)}
                          className="rounded-lg bg-brand-600 px-4 py-2 font-semibold text-white hover:bg-brand-700">
                          {isStaff ? 'Xem đề' : 'Mở bài kiểm tra'}
                        </Link>}
                      </article>
                    })}
                    <div className="flex flex-wrap gap-4 text-sm text-brand-300">
                      {isStaff && <Link href={'/quiz/generate?courseId=' + quizCourseId + '&lessonId=' + currentLesson.id}>Tạo đề cho bài này</Link>}
                      <Link href={isStaff ? '/quiz/bank' : '/quizzes'}>{isStaff ? 'Ngân hàng đề' : 'Tất cả bài kiểm tra'}</Link>
                    </div>
                  </section>
                )}

                {activeTab === 'summary' && (() => {
                  const currentLid = String(currentLesson?.id || activeLessonId || '');


                  return (
                    <div className="space-y-5">
                      <header className="flex items-center gap-3 rounded-xl border border-teal-800/40 bg-teal-950/20 p-4">
                        <Sparkles className="h-5 w-5 shrink-0 text-teal-300" />
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-white">Ôn tập AI</h3>
                          <p role="status" className="mt-1 text-xs leading-relaxed text-zinc-300">
                            {currentSummary
                              ? currentSummary.key_points.length + ' ý chính · ' + currentSummary.flashcards.length + ' thẻ ghi nhớ'
                              : reviewMessage}
                          </p>
                        </div>
                        {(review.isError || reviewState === 'failed') && (
                          <button type="button" disabled={review.isFetching || retrying}
                            onClick={retryReview} className="ml-auto shrink-0 rounded-lg bg-teal-700 px-3 py-2 text-xs font-semibold disabled:opacity-60">
                            {retrying || review.isFetching ? 'Đang tải…' : 'Thử lại'}
                          </button>
                        )}
                      </header>

                      {currentSummary && (
                        <div className="space-y-6">
                          {/* 1. Tóm tắt súc tích */}
                          <div className="p-4 rounded-xl bg-teal-950/15 border border-teal-900/40 space-y-2">
                            <h4 className="text-xs font-bold text-teal-300 uppercase tracking-wider flex items-center gap-2">
                              <BookOpen className="w-4 h-4 text-teal-400" />
                              Tóm tắt bài giảng
                            </h4>
                            <p className="text-xs sm:text-sm text-zinc-200 leading-relaxed">
                              {currentSummary.summary}
                            </p>
                          </div>

                          {/* 2. Các điểm kiến thức cốt lõi */}
                          {currentSummary.key_points && currentSummary.key_points.length > 0 && (
                            <div className="p-4 rounded-xl bg-[#151f1e]/60 border border-[#303d3a] space-y-3">
                              <h4 className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-2">
                                <CheckCircle className="w-4 h-4 text-emerald-400" />
                                Điểm kiến thức cốt lõi ({currentSummary.key_points.length})
                              </h4>
                              <div className="grid grid-cols-1 gap-2">
                                {currentSummary.key_points.map((point, idx) => (
                                  <div
                                    key={idx}
                                    className="p-2.5 rounded-lg bg-[#0c1212]/80 border border-[#303d3a]/80 flex items-start gap-2.5"
                                  >
                                    <span className="w-5 h-5 rounded-md bg-emerald-500/10 text-emerald-400 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                                      {idx + 1}
                                    </span>
                                    <p className="text-xs text-zinc-300 leading-relaxed">
                                      {point}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* 3. Flashcards ôn tập */}
                          {currentSummary.flashcards && currentSummary.flashcards.length > 0 && (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <h4 className="text-xs font-bold text-zinc-300 uppercase tracking-wider flex items-center gap-2">
                                  <GraduationCap className="w-4 h-4 text-amber-400" />
                                  Flashcards ôn tập nhanh ({currentSummary.flashcards.length})
                                </h4>
                                <span className="text-xs text-zinc-500">
                                  Bấm vào thẻ để lật xem đáp án
                                </span>
                              </div>

                              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {currentSummary.flashcards.map((fc, idx) => {
                                  const isFlipped = !!flippedCards[idx];
                                  return (
                                    <div key={currentLid+':'+idx+':'+fc.question+':'+fc.answer} className="space-y-2">
                                    <div
                                      role="button" tabIndex={0} aria-pressed={isFlipped}
                                      onKeyDown={event => {
                                        if (event.key === 'Enter' || event.key === ' ') {
                                          event.preventDefault()
                                          event.currentTarget.click()
                                        }
                                      }}
                                      onClick={() =>
                                        setFlippedCards((prev) => ({
                                          ...prev,
                                          [idx]: !prev[idx],
                                        }))
                                      }
                                      className={`cursor-pointer p-4 rounded-xl border transition-all duration-200 select-none flex flex-col justify-between min-h-[140px] ${
                                        isFlipped
                                          ? 'bg-emerald-950/20 border-emerald-500/40 shadow-sm'
                                          : 'bg-[#151f1e]/80 border-[#303d3a] hover:border-teal-500/50 hover:bg-[#151f1e]'
                                      }`}
                                    >
                                      <div>
                                        <div className="flex items-center justify-between gap-2 mb-2">
                                          <span className="text-xs font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-400">
                                            {fc.topic || `Thẻ #${idx + 1}`}
                                          </span>
                                          <span
                                            className={`text-xs font-semibold ${
                                              isFlipped ? 'text-emerald-400' : 'text-teal-400'
                                            }`}
                                          >
                                            {isFlipped ? 'Đáp án' : 'Câu hỏi'}
                                          </span>
                                        </div>

                                        <p className="text-xs sm:text-sm font-semibold text-white leading-relaxed">
                                          {isFlipped ? fc.answer : fc.question}
                                        </p>
                                      </div>

                                      <div className="pt-3 mt-3 border-t border-[#303d3a]/60 flex items-center justify-between text-xs text-zinc-500">
                                        <span>{isFlipped ? '✅ Lời giải chi tiết' : '❓ Tự trả lời trước'}</span>
                                        <span className="text-teal-400 text-xs font-bold">
                                          {isFlipped ? 'Xem lại câu hỏi ↺' : 'Lật xem giải đáp ➔'}
                                        </span>
                                      </div>
                                    </div>
                                    {currentUser?.role === 'student' && <CreateStudyCard lessonId={Number(currentLid)} title={currentLesson.title} draft={fc}/>}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* 4. Từ khóa trọng tâm */}
                          {currentSummary.keywords && currentSummary.keywords.length > 0 && (
                            <div className="p-3.5 rounded-xl bg-[#151f1e]/40 border border-[#303d3a] space-y-2">
                              <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">
                                Từ khóa trọng tâm bài học
                              </h4>
                              <div className="flex flex-wrap gap-1.5">
                                {currentSummary.keywords.map((kw, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2.5 py-1 rounded-lg bg-zinc-800/90 hover:bg-teal-900/30 text-zinc-300 hover:text-teal-200 border border-zinc-700/60 text-xs font-medium transition cursor-default"
                                  >
                                    #{kw}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}

              </div>
  )

  if (youtube) {
    const requested = searchParams?.get('tab') || ''
    const sameLesson = !initialLessonId || initialLessonId === lid
    return <YouTubeRoom key={lid + ':' + youtube} videoId={youtube} player={playerProps} lesson={currentLesson}
      lessons={lessons} sections={sectionNames} courseTitle={courseTitle} courseId={quizCourseId}
      userId={String(currentUser?.id)} student={currentUser?.role==='student'}
      completed={completedLessonIds} progress={courseProgress}
      next={nextLessonId} change={handleLessonChange} complete={handleManualComplete} status={completeState}
      hasMaterials={!!showResourceFallback || !!lessonMaterials.length || materialsLoading || !!materialsError}
      hasQuiz={availableTests.length > 0}
      fetchCaptions={async () => {
        const {data} = await youtubeApi.requestCaptions(quizCourseId,lid)
        setLessons(items => items.map(item => String(item.id) === lid ? {...item,
          transcript:data.transcript,captionSource:data.source,subtitleLanguage:data.language,subtitleStatus:data.status} : item))
        void review.refetch()
      }}
      tools={lessonTools} tab={activeTab} select={tab=>{
        setActiveTab(tab)
        if (tab==='summary' && (review.isStale || !currentSummary)) void review.refetch({cancelRefetch:false})
      }}
      openTool={sameLesson && ['overview','materials','quiz','summary'].includes(requested)}
      review={currentSummary} reviewMessage={reviewMessage}
      waiting={review.isPending || reviewState==='processing' || reviewState==='queued'}
      chat={sameLesson && (wantsAIChat || requested==='chat')} draft={sameLesson ? askedQuestion : undefined}
      selection={draft?.lesson===lid?draft:undefined}
      notices={<>
        {playback.failed && !isCurrentCompleted && <p role="alert" className="text-sm text-destructive">
          Chưa lưu được vị trí xem. <button className="underline" onClick={playback.retry}>Thử lại</button>
        </p>}
        {currentUser?.role==='student' && (progressFailed ?
          <p role="alert" className="text-sm text-destructive">Chưa tải được tiến độ. <button className="underline" onClick={()=>setProgressRetry(n=>n+1)}>Thử lại</button></p>
          : allRequiredDone && isCurrentCompleted && <LessonNextStep courseId={resolvedCourseId} userId={String(currentUser.id)}/>)}
      </>}
    />
  }

  return (
    <div className="lesson-room flex flex-col h-dvh bg-[#0c1212] text-zinc-100 overflow-hidden font-sans">
      {/* ── Top Bar ── */}
      <header className="h-14 bg-[#151f1e] border-b border-[#303d3a] px-3 sm:px-4 flex items-center justify-between shrink-0 z-30 shadow-md">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            onClick={() => {
              if (typeof window !== 'undefined' && window.history.length > 1) {
                router.back();
              } else {
                router.push(`/courses/${courseId}`);
              }
            }}
            className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white bg-zinc-800/80 hover:bg-zinc-800 px-2.5 sm:px-3 py-1.5 rounded-lg transition shrink-0"
            title="Quay lại trang trước đó"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Quay lại</span>
          </button>
          <div className="h-4 w-px bg-zinc-800 hidden sm:block shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-brand-500/20 text-brand-300 border border-brand-500/30 hidden md:inline-block shrink-0">
              {currentLesson.video_url || currentLesson.videoUrl ? 'Video' : 'Bài đọc'}
            </span>
            <h2 className="text-xs sm:text-sm font-semibold text-zinc-200 truncate max-w-[150px] sm:max-w-[260px] md:max-w-md">
              {currentLesson.title}
            </h2>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
          {isStaff && (
            <Link
              href={`/courses/${courseId}/manage`}
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-300 hover:text-white bg-zinc-800/90 hover:bg-zinc-800 px-3 py-1.5 rounded-lg border border-zinc-700 transition"
              title="Quản lý học liệu của khóa học này"
            >
              <Edit3 className="w-3.5 h-3.5 text-brand-400" />
              <span>Quản lý học liệu</span>
            </Link>
          )}

          <div className="w-28 sm:w-40 hidden md:block">
            <ProgressBar progress={courseProgress} label="Bài bắt buộc" className="text-zinc-300 text-xs [&>div]:text-zinc-200" />
          </div>

          <button type="button" aria-expanded={isSidebarOpen} onClick={()=>setIsSidebarOpen(!isSidebarOpen)}
            className="hidden items-center gap-2 rounded-lg border border-white/15 px-3 py-1.5 text-xs font-medium lg:flex">
            <ListOrdered size={15}/>Giáo trình
          </button>
          <button
            onClick={() => setMobilePlaylistOpen(true)}
            className="lg:hidden flex items-center gap-1 text-xs font-semibold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 px-2.5 py-1.5 rounded-lg border border-zinc-700 transition"
            title="Danh sách bài học"
          >
            <ListOrdered className="w-3.5 h-3.5 text-brand-400" />
            <span className="hidden xs:inline">Bài học</span>
          </button>

          {targetQuizId != null && (
            <Link
              href={quizLink(targetQuizId)}
              className="flex items-center gap-1 text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white px-2.5 sm:px-3.5 py-1.5 rounded-lg shadow-sm transition shadow-emerald-900/30"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trắc nghiệm</span>
              <span className="sm:hidden text-xs">Đề thi</span>
            </Link>
          )}

          {/* Toggle Chatbot - Desktop & Mobile */}
          <button
            onClick={() => {
              if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                setMobileChatOpen(!mobileChatOpen);
              } else {
                setIsChatOpen(!isChatOpen);
              }
            }}
            className={`p-1.5 sm:px-3 sm:py-1.5 rounded-lg border transition text-xs flex items-center gap-1.5 ${
              (isChatOpen || mobileChatOpen)
                ? 'bg-brand-600 border-brand-500 text-white shadow-sm'
                : 'bg-zinc-800 border-zinc-700 text-zinc-300 hover:text-white'
            }`}
            title="Bật/tắt Trợ lý Gia sư AI"
            aria-label="Gia sư AI"
            aria-controls="lesson-ai-tutor"
            aria-expanded={chatVisible}
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline font-semibold">Gia sư AI</span>
          </button>
        </div>
      </header>

      {/* ── Main Workspace ── */}
      <div className="flex flex-1 overflow-hidden relative">
        {/* ── Cột 1: Danh sách bài học Desktop (Curriculum Playlist) ── */}
        <aside
          aria-hidden={!isSidebarOpen}
          className={`${
            isSidebarOpen ? 'w-[270px] xl:w-[300px]' : 'invisible w-0'
          } order-first hidden lg:flex shrink-0 bg-[#151f1e]/95 border-r border-[#303d3a] flex-col transition-all duration-300 overflow-hidden z-20`}
        >
          <div className="p-3.5 border-b border-[#303d3a] flex items-center justify-between bg-[#151f1e]">
            <div className="flex items-center gap-2">
              <ListOrdered className="w-4 h-4 text-brand-400" />
              <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                Giáo trình ({lessons.length} bài)
              </span>
            </div>
            <button
              onClick={() => setIsSidebarOpen(false)}
              className="text-zinc-500 hover:text-zinc-300 p-1 rounded-md"
              title="Thu gọn danh sách"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1.5 divide-y divide-zinc-800/40">
            {lessons.map((lesson, idx) => {
              const isActive = String(lesson.id) === String(activeLessonId);
              const isCompleted = completedLessonIds.includes(String(lesson.id));

              return (
                <div key={lesson.id}>
                {Object.keys(sectionNames).length > 0 && (idx === 0 || lessons[idx - 1].section_id !== lesson.section_id) && (
                  <h3 className="px-3 pb-1 pt-3 text-xs font-semibold text-zinc-300">{sectionNames[String(lesson.section_id)] ?? 'Bài học khác'}</h3>
                )}
                <button
                  onClick={() => handleLessonChange(lesson.id)}
                  className={`w-full text-left p-3 rounded-lg transition flex items-start gap-3 group pt-2.5 ${
                    isActive
                      ? 'bg-brand-600/15 border border-brand-500/40 text-white'
                      : 'hover:bg-zinc-800/60 text-zinc-300'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    {isCompleted ? (
                      <CheckCircle className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <div
                        className={`w-4 h-4 rounded-full border flex items-center justify-center text-xs font-bold ${
                          isActive
                            ? 'border-brand-400 text-brand-300 bg-brand-500/20'
                            : 'border-zinc-600 text-zinc-500 group-hover:border-zinc-400'
                        }`}
                      >
                        {idx + 1}
                      </div>
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <p
                      className={`text-xs font-semibold leading-snug line-clamp-2 ${
                        isActive ? 'text-brand-200' : 'text-zinc-300 group-hover:text-white'
                      }`}
                    >
                      {lesson.title}{lesson.required === false && <span className="text-xs font-normal"> · Tự chọn</span>}
                    </p>
                    <div className="flex items-center gap-2 mt-1 text-xs text-zinc-500">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {courseDuration(lesson.duration ?? lesson.durationText)}
                      </span>
                      <span>•</span>
                      <span className="text-brand-400/80">
                        {lesson.video_url || lesson.videoUrl ? 'Video' : 'Bài đọc'}
                      </span>
                    </div>
                  </div>
                </button>
                </div>
              );
            })}
          </div>
        </aside>

        {/* Nút mở lại sidebar trên Desktop nếu đã ẩn */}
        {/* ── Mobile Playlist Drawer (Dành cho Mobile & Tablet) ── */}
        {mobilePlaylistOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            {/* Backdrop */}
            <div
              className="fixed inset-0 bg-black/70 backdrop-blur-xs transition-opacity"
              onClick={() => setMobilePlaylistOpen(false)}
            />
            {/* Drawer Panel */}
            <div className="relative w-80 max-w-[85vw] bg-[#151f1e] border-r border-[#303d3a] flex flex-col z-10 shadow-2xl h-full animate-in slide-in-from-left duration-200">
              <div className="p-4 border-b border-[#303d3a] flex items-center justify-between bg-[#151f1e]">
                <div className="flex items-center gap-2">
                  <ListOrdered className="w-4 h-4 text-brand-400" />
                  <span className="text-xs font-bold text-zinc-200 uppercase tracking-wider">
                    Giáo trình ({lessons.length} bài)
                  </span>
                </div>
                <button
                  onClick={() => setMobilePlaylistOpen(false)}
                  aria-label="Đóng danh sách bài học"
                  className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800 transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1.5 divide-y divide-zinc-800/40">
                {lessons.map((lesson, idx) => {
                  const isActive = String(lesson.id) === String(activeLessonId);
                  const isCompleted = completedLessonIds.includes(String(lesson.id));

                  return (
                    <div key={lesson.id}>
                    {Object.keys(sectionNames).length > 0 && (idx === 0 || lessons[idx - 1].section_id !== lesson.section_id) && (
                      <h3 className="px-3 pb-1 pt-3 text-xs font-semibold text-zinc-300">{sectionNames[String(lesson.section_id)] ?? 'Bài học khác'}</h3>
                    )}
                    <button
                      onClick={() => handleLessonChange(lesson.id)}
                      className={`w-full text-left p-3 rounded-lg transition flex items-start gap-3 pt-2.5 ${
                        isActive
                          ? 'bg-brand-600/20 border border-brand-500/40 text-white'
                          : 'hover:bg-zinc-800/60 text-zinc-300'
                      }`}
                    >
                      <div className="mt-0.5 shrink-0">
                        {isCompleted ? (
                          <CheckCircle className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <div
                            className={`w-4 h-4 rounded-full border flex items-center justify-center text-xs font-bold ${
                              isActive
                                ? 'border-brand-400 text-brand-300 bg-brand-500/20'
                                : 'border-zinc-600 text-zinc-500'
                            }`}
                          >
                            {idx + 1}
                          </div>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <p
                          className={`text-xs font-semibold leading-snug line-clamp-2 ${
                            isActive ? 'text-brand-200' : 'text-zinc-300'
                          }`}
                        >
                          {lesson.title}{lesson.required === false && <span className="text-xs font-normal"> · Tự chọn</span>}
                        </p>
                        <div className="flex items-center gap-2 mt-1 text-xs text-zinc-500">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {courseDuration(lesson.duration ?? lesson.durationText)}
                          </span>
                        </div>
                      </div>
                    </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ── Cột 2: Video Player & Chi tiết bài học ── */}
        <main id="lesson-content" className="flex-1 flex flex-col overflow-y-auto bg-[#0c1212] p-3 sm:p-4 lg:p-5 space-y-3 sm:space-y-4 min-w-0">
          <div className="max-w-5xl mx-auto w-full space-y-3 sm:space-y-4">
            {/* Trình phát Video hỗ trợ YouTube Embed & MP4 */}
            {(currentLesson.video_url || currentLesson.videoUrl) && <div className="space-y-2">
              <VideoPlayer key={`player-${currentLesson.id}-${citationStart}`} {...playerProps}/>

              {playback.failed && !isCurrentCompleted && <p role="alert" className="text-sm text-amber-300">
                Chưa lưu được vị trí xem. <button className="underline" onClick={playback.retry}>Thử lại</button>
              </p>}
              {/* Tiến độ xem riêng của bài đang mở (progress.percent_complete) */}
              {!isStaff && (currentLesson.video_url || currentLesson.videoUrl) && (
                <div className="flex items-center gap-2.5 px-1 text-xs text-zinc-400">
                  <span className="shrink-0 font-medium">Đã xem bài này</span>
                  <div
                    className="h-1 flex-1 overflow-hidden rounded-full bg-zinc-800"
                    role="progressbar"
                    aria-label="Tiến độ xem bài học hiện tại"
                    aria-valuenow={lessonProgress}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isCurrentCompleted ? 'bg-emerald-500' : 'bg-brand-500'
                      }`}
                      style={{ width: `${Math.max(lessonProgress, isCurrentCompleted ? 100 : 0)}%` }}
                    />
                  </div>
                  <span className="w-9 shrink-0 text-right font-semibold text-zinc-300">
                    {Math.max(lessonProgress, isCurrentCompleted ? 100 : 0)}%
                  </span>
                </div>
              )}
            </div>}

            {/* Thông tin bài học & Thanh điều hướng Tab */}
            <div className="bg-[#151f1e]/90 rounded-lg border border-[#303d3a] shadow-xl overflow-hidden">
              <div className="px-3 sm:px-4 py-2.5 border-b border-[#303d3a] flex flex-wrap items-center justify-between gap-2 bg-[#151f1e]/60">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-brand-500/10 text-brand-400 border border-brand-500/20 shrink-0">
                    Bài {currentIndex + 1}
                  </span>
                  <span className="hidden text-xs text-zinc-400 truncate sm:block sm:max-w-xs">• {courseTitle}</span>

                  {!isStaff && (
                    isCurrentCompleted ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-xs font-bold shrink-0">
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>Đã hoàn thành</span>
                      </span>
                    ) : (
                      <button
                        onClick={handleManualComplete}
                        disabled={completeState === 'saving'}
                        aria-busy={completeState === 'saving'}
                        className="inline-flex min-h-9 items-center gap-1.5 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-60 disabled:cursor-not-allowed text-white text-xs font-bold transition shadow-sm shrink-0"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>
                          {completeState === 'saving'
                            ? 'Đang lưu...'
                            : completeState === 'error'
                              ? 'Thử lưu lại'
                              : 'Đánh dấu hoàn thành'}
                        </span>
                      </button>
                    )
                  )}

                  {completeState === 'error' && (
                    <span
                      role="alert"
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-bold text-rose-300"
                    >
                      Không lưu được tiến độ — kiểm tra kết nối rồi thử lại
                    </span>
                  )}

                  {nextLessonId && (
                    <button
                      onClick={() => nextLessonId && handleLessonChange(nextLessonId)}
                      className="inline-flex min-h-9 items-center gap-1 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 text-xs font-bold transition shrink-0"
                    >
                      <span>Bài kế tiếp</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Tabs điều hướng */}
                <div
                  role="tablist"
                  aria-label="Nội dung bài học"
                  className="grid w-full grid-cols-2 gap-1 rounded-lg border border-[#303d3a] [&_button]:min-h-9 [&_button]:justify-center sm:w-auto bg-[#0c1212] p-1 text-xs sm:flex sm:flex-wrap sm:items-center"
                >
                  <button
                    role="tab"
                    aria-selected={activeTab === 'overview'}
                    onClick={() => setActiveTab('overview')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition shrink-0 ${
                      activeTab === 'overview'
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Nội dung
                  </button>
                  <button
                    role="tab"
                    aria-selected={activeTab === 'materials'}
                    onClick={() => setActiveTab('materials')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition shrink-0 ${
                      activeTab === 'materials'
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Tài liệu
                  </button>
                  <button
                    role="tab"
                    aria-selected={activeTab === 'quiz'}
                    onClick={() => setActiveTab('quiz')}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition shrink-0 ${
                      activeTab === 'quiz'
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    Kiểm tra
                  </button>
                  <button
                    role="tab"
                    aria-selected={activeTab === 'summary'}
                    onClick={() => {
                      setActiveTab('summary');
                      if (!isLoading && (review.isStale || !currentSummary)) void review.refetch({ cancelRefetch: false });
                    }}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition shrink-0 flex items-center justify-center gap-1.5 ${
                      activeTab === 'summary'
                        ? 'bg-gradient-to-r from-teal-600 to-teal-600 text-white shadow-sm'
                        : 'text-teal-400 hover:text-teal-200'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    Ôn tập AI
                  </button>
                </div>
              </div>

              {currentUser?.role === 'student' && (progressFailed ?
                <div role="alert" className="px-4 py-3 text-sm text-amber-200">
                  Chưa tải được tiến độ. <button className="underline" onClick={() => setProgressRetry(n => n + 1)}>Thử lại</button>
                </div>
                : allRequiredDone && isCurrentCompleted && <LessonNextStep courseId={resolvedCourseId} userId={String(currentUser.id)}/>
              )}

              {/* Tab Content */}
              {lessonTools}
            </div>
          </div>
        </main>

        <aside
          id="lesson-ai-tutor"
          aria-label="Gia sư AI"
          className={`fixed inset-x-0 bottom-0 z-50 h-[100dvh] min-h-0 w-full shrink-0 flex-col bg-card lg:static lg:order-last lg:z-20 lg:h-full lg:w-80 lg:border-l lg:border-border xl:w-[360px] ${mobileChatOpen ? 'flex' : 'hidden'} ${isChatOpen ? 'lg:flex' : 'lg:hidden'}`}
        >
          <div className="min-h-0 flex-1 overflow-hidden">
            {(chatVisible || openedLesson === activeChatId) && <ChatBox
              key={currentLesson.id}
              selectionPrompt={draft?.lesson===String(currentLesson.id)?draft:undefined}
              lessonId={String(currentLesson.id)}
              courseId={resolvedCourseId || courseId}
              lessonTitle={currentLesson.title}
              onClose={() => { setIsChatOpen(false); setMobileChatOpen(false) }}
              onSeek={currentLesson.video_url || currentLesson.videoUrl ? seekToCitation : undefined}
              draftPrompt={!initialLessonId || String(currentLesson.id) === initialLessonId ? askedQuestion || undefined : undefined}
            />}
          </div>
        </aside>
      </div>
    </div>
  );
}
