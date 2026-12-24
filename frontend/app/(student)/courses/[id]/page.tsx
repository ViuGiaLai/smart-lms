'use client';

import { useQueryClient } from '@tanstack/react-query'
import { loadCourse, prepareCourse } from '@/lib/course-load'

import { useActiveVideo } from '@/components/course/StudyPlayer'
import { videoTime } from '@/lib/study-action'
import { courseDuration } from '@/lib/course-duration'
import { confirmAction } from '@/components/ui/action-dialog'
import React, { useCallback, useState, useEffect } from 'react';
import { AssignmentsPanel } from '@/components/course/AssignmentsPanel';
import Link from 'next/link';
import CourseCover from '@/components/course/CourseCover';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Clock,
  Users,
  PlayCircle,
  CheckCircle,
  Check,
  Sparkles,
  Award,
  ShieldCheck,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Lock,
  Star,
  Share2,
  Eye,
  GraduationCap,
  MessageSquare,
  Trash2,
  Pencil,
  Send,
} from 'lucide-react';
import { WithdrawRequest } from '@/components/course/AdmissionRequests'
import { coursesApi } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { UserAvatar } from '@/components/layout/AccountActions';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type { CourseListItem, CourseReviewItem, CourseReviewsPayload } from '@/types';

interface LessonDetail {
  section_id?: number | null;
  id: string | number;
  title: string;
  duration?: string | number;
  durationText?: string;
  order?: number;
  required?: boolean;
  isFree?: boolean;
  youtubeVideoId?: string | null;
}



function formatReviewDate(value?: string | null): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function StarRow({
  value,
  size = 'w-4 h-4',
  interactive = false,
  hoverValue = 0,
  onSelect,
  onHover,
  label,
}: {
  value: number;
  size?: string;
  interactive?: boolean;
  hoverValue?: number;
  onSelect?: (rating: number) => void;
  onHover?: (rating: number) => void;
  label?: string;
}) {
  const active = hoverValue || value;
  if (!interactive) return <div role="img" aria-label={label || value+' trên 5 sao'} className="flex items-center gap-0.5">
    {[1,2,3,4,5].map(star=><Star key={star} className={size+(star<=value?' fill-amber-400 text-amber-400':' text-muted-foreground/50')} />)}
  </div>
  return (
    <div
      className={`flex items-center gap-0.5 ${interactive ? '' : 'pointer-events-none'}`}
      role={interactive ? 'radiogroup' : undefined}
      aria-label={label}
      onMouseLeave={() => interactive && onHover?.(0)}
    >
      {[1, 2, 3, 4, 5].map((star) => (
        <button
          key={star}
          type="button"
          disabled={!interactive}
          role={interactive ? 'radio' : undefined}
          aria-checked={interactive ? value === star : undefined}
          aria-label={interactive ? `${star} sao` : undefined}
          onClick={() => interactive && onSelect?.(star)}
          onMouseEnter={() => interactive && onHover?.(star)}
          className={interactive ? 'p-0.5 rounded transition hover:scale-110' : 'p-0'}
        >
          <Star
            className={`${size} ${
              star <= active
                ? 'fill-amber-400 text-amber-400'
                : 'fill-transparent text-muted-foreground/40'
            }`}
          />
        </button>
      ))}
    </div>
  );
}

const EDUCATION_LEVEL_NAMES: Record<string, string> = {
  SELF_LEARNING: 'Tự học',
  UNIVERSITY: 'Đại học',
};

function getLevelLabel(level?: string, gradeLabel?: string | null): string {
  if (gradeLabel) return gradeLabel;
  if (level === 'beginner') return 'Cơ bản';
  if (level === 'intermediate') return 'Trung cấp';
  if (level === 'advanced') return 'Nâng cao';
  return 'Đa trình độ';
}

interface CourseDetail {
  sections?: { id: number; title: string }[];
  id: string;
  title: string;
  description: string;
  instructor?: {
    id?: string | number;
    fullName?: string;
    avatarUrl?: string;
    publicProfile?: boolean;
  };
  duration?: number | string;
  durationText?: string;
  totalLessons?: number;
  quizCount?: number;
  totalStudents?: number;
  isInternal?: boolean;
  thumbnail?: string;
  category?: {
    id?: number | null;
    name?: string;
  };
  educationLevelName?: string | null;
  gradeLabel?: string | null;
  targetAudience?: string;
  level?: string;
  rating?: number;
  totalReviews?: number;
  outcomes?: string[];
  prerequisites?: string[];
  lessons?: LessonDetail[];
}

export default function CourseDetailPage() {
  const router = useRouter();
  const cache = useQueryClient();
  const params = useParams();
  const assignmentId = Number(useSearchParams().get('assignment')) || undefined;
  const courseId = (params?.id as string) || '';
  const { user: currentUser, isLoading: authLoading } = useAuth();

  const [course, setCourse] = useState<CourseDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [admission, setAdmission] = useState<{approval?: boolean; state?: string; requestedAt?: string; limit?: number; deadline?: string; prerequisite?: {id: number; title: string}}>({});
  const pending = admission.approval && admission.state === 'pending';
  const [isEnrolled, setIsEnrolled] = useState(false);
  const [enrollmentLoading, setEnrollmentLoading] = useState(true);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const [relatedCourses, setRelatedCourses] = useState<CourseListItem[]>([]);
  const [descExpanded, setDescExpanded] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [previewLesson, setPreviewLesson] = useState<LessonDetail | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({});

  // Đánh giá khóa học
  const [reviewsData, setReviewsData] = useState<CourseReviewsPayload | null>(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsError, setReviewsError] = useState('');
  const [reviewPage, setReviewPage] = useState(1);
  const [reviewRating, setReviewRating] = useState(0);
  const [reviewHover, setReviewHover] = useState(0);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewFormError, setReviewFormError] = useState('');
  const [reviewNotice, setReviewNotice] = useState('');
  const [reviewDeleting, setReviewDeleting] = useState(false);

  const active = useActiveVideo()
  const live = active && active.courseId === String(course?.id) ? active : null
  const learnHref = '/courses/' + course?.id + '/learn' + (live ? '?lessonId='+live.lessonId : '')
  useEffect(() => {
    if (isEnrolled && course?.id) router.prefetch(learnHref)
  }, [course?.id, isEnrolled, learnHref, router])
  const isOwner = Boolean(
    currentUser?.id &&
    course?.instructor?.id &&
    String(currentUser.id) === String(course.instructor.id)
  );
  const isAdmin = currentUser?.role === 'admin';
  const isStudent = currentUser?.role === 'student';

  const handleEnrollAndLearn = async () => {
    if (!course) return;
    setEnrollError('');
    if (!currentUser) {
      // Khách chưa đăng nhập: đưa tới trang đăng nhập thay vì gọi API và nhận 401.
      router.push(`/courses/${courseId}?auth=login&next=${encodeURIComponent(`/courses/${courseId}`)}`, { scroll: false });
      return;
    }
    if (!isStudent) {
      setEnrollError('Chỉ tài khoản học viên có thể ghi danh.');
      return;
    }
    setEnrolling(true);
    try {
      const reply = await coursesApi.enroll(course.id);
      cache.removeQueries({ queryKey: ['courses', 'detail'] });
      if (reply.data?.data?.status === 'pending') {
        setAdmission(prev => ({...prev, state: 'pending', requestedAt: reply.data.data.requestedAt}))
        return
      }
      setIsEnrolled(true);
      router.push(`/courses/${course.id}/learn`);
    } catch (err: any) {
      setEnrollError(
        err?.response?.data?.detail || 'Không thể ghi danh khóa học. Vui lòng thử lại.'
      );
    } finally {
      setEnrolling(false);
    }
  };

  useEffect(() => {
    if (authLoading) return;
    let isMounted = true;
    const fetchCourse = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await loadCourse(cache, courseId);
        if (res?.data && isMounted) {
          const apiCourse = res.data;
          setAdmission(apiCourse.admission || {});
          setIsEnrolled(Boolean(apiCourse.isEnrolled));
          setCourse({
            id: String(apiCourse.id),
            title: apiCourse.title,
            description: apiCourse.description || 'Chưa có mô tả khóa học.',
            quizCount: apiCourse.quizCount,
            instructor: apiCourse.instructor || { fullName: 'Chưa cập nhật' },
            duration: courseDuration(apiCourse.duration ?? apiCourse.durationText),
            totalLessons: apiCourse.lessons?.length || apiCourse.totalLessons || 0,
            totalStudents: apiCourse.totalStudents || 0,
            isInternal: apiCourse.isInternal === true,
            thumbnail: apiCourse.thumbnail || '',
            category: apiCourse.category || { name: 'Chưa phân loại' },
            educationLevelName: apiCourse.educationLevelName ?? null,
            gradeLabel: apiCourse.gradeLabel ?? null,
            targetAudience: apiCourse.targetAudience,
            level: apiCourse.level || 'Chưa phân loại',
            rating: apiCourse.rating ?? undefined,
            totalReviews: apiCourse.totalReviews ?? 0,
            outcomes: apiCourse.outcomes || [],
            prerequisites: apiCourse.prerequisites || [],
            lessons: apiCourse.lessons || [],
            sections: apiCourse.sections ?? [],
          });
        }
      } catch (err: any) {
        if (isMounted) {
          setError('Không tìm thấy thông tin khóa học hoặc khóa học chưa được kích hoạt.');
        }
      } finally {
        if (isMounted) {
          setLoading(false);
          setEnrollmentLoading(false);
        }
      }
    };
    fetchCourse();
    return () => {
      isMounted = false;
    };
  }, [cache, courseId, currentUser?.id, authLoading]);

  const focusAssignment = Boolean(assignmentId && isEnrolled && currentUser?.role === 'student');
  const categoryId = course?.category?.id;
  const numericCourseId = course?.id;
  useEffect(() => {
    setRelatedCourses([]);
    if (focusAssignment || typeof categoryId !== 'number' || !numericCourseId) return;
    let active = true;
    coursesApi.getAll({ category_id: categoryId, limit: 4 })
      .then((response) => {
        if (!active) return;
        const related = (response.data?.data ?? []) as CourseListItem[];
        setRelatedCourses(related.filter((item) => String(item.id) !== numericCourseId).slice(0, 3));
      })
      .catch(() => {});
    return () => { active = false; };
  }, [categoryId, numericCourseId, focusAssignment]);

  const reviewsCourseId = course?.id;

  const loadReviews = useCallback(
    async (pageNumber = 1, append = false) => {
      if (!reviewsCourseId) return;
      setReviewsLoading(true);
      setReviewsError('');
      try {
        const res = await coursesApi.getReviews(reviewsCourseId, { page: pageNumber, limit: 10 });
        const payload = res.data?.data as CourseReviewsPayload | undefined;
        if (!payload) {
          setReviewsError('Không đọc được dữ liệu đánh giá.');
          return;
        }
        setReviewPage(pageNumber);
        setReviewsData((prev) =>
          append && prev
            ? { ...payload, items: [...prev.items, ...payload.items] }
            : payload
        );
        if (pageNumber === 1) {
          setReviewRating(payload.myReview?.rating ?? 0);
          setReviewComment(payload.myReview?.comment ?? '');
          setCourse((prev) =>
            prev
              ? {
                  ...prev,
                  rating: payload.summary.totalReviews > 0 ? payload.summary.averageRating : undefined,
                  totalReviews: payload.summary.totalReviews,
                }
              : prev
          );
        }
      } catch {
        setReviewsError('Không tải được đánh giá của khóa học. Vui lòng thử lại.');
      } finally {
        setReviewsLoading(false);
      }
    },
    [reviewsCourseId]
  );

  // Tải lại khi đổi khóa học hoặc khi trạng thái đăng nhập thay đổi (để biết đánh giá của tôi).
  useEffect(() => {
    if (!focusAssignment) void loadReviews(1, false);
  }, [loadReviews, currentUser?.id, focusAssignment]);

  const handleSubmitReview = async () => {
    if (!course) return;
    setReviewFormError('');
    setReviewNotice('');
    if (!currentUser) {
      router.push(`/courses/${courseId}?auth=login&next=${encodeURIComponent(`/courses/${courseId}`)}`, { scroll: false });
      return;
    }
    if (reviewRating < 1 || reviewRating > 5) {
      setReviewFormError('Vui lòng chọn số sao trước khi gửi đánh giá.');
      return;
    }
    setReviewSubmitting(true);
    try {
      await coursesApi.submitReview(course.id, {
        rating: reviewRating,
        comment: reviewComment.trim() || undefined,
      });
      setReviewNotice('Đã lưu đánh giá của bạn. Cảm ơn phản hồi!');
      await loadReviews(1, false);
    } catch (err: any) {
      setReviewFormError(
        err?.response?.data?.detail || 'Không gửi được đánh giá. Vui lòng thử lại.'
      );
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleDeleteReview = async (review: CourseReviewItem) => {
    if (!course) return;
    if (typeof window !== 'undefined' && !await confirmAction('Xóa đánh giá này?')) return;
    setReviewDeleting(true);
    setReviewFormError('');
    setReviewNotice('');
    try {
      await coursesApi.deleteReview(course.id, review.id);
      setReviewRating(0);
      setReviewComment('');
      setReviewNotice('Đã xóa đánh giá.');
      await loadReviews(1, false);
    } catch (err: any) {
      setReviewFormError(err?.response?.data?.detail || 'Không xóa được đánh giá.');
    } finally {
      setReviewDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background font-sans pb-36 md:pb-16">
        <div role="status" className="mx-auto max-w-7xl space-y-6 px-6 py-10 motion-safe:animate-pulse">
          <span className="sr-only">Đang tải khóa học…</span>
          <div className="h-6 w-44 rounded-full bg-muted" />
          <div className="h-10 w-2/3 rounded-xl bg-muted" />
          <div className="h-5 w-4/5 rounded bg-muted" />
          <div className="h-12 w-64 rounded-xl bg-muted" />
          <div className="grid grid-cols-3 gap-6 pt-6">
            <div className="col-span-2 h-72 rounded-2xl border bg-card" />
            <div className="aspect-video rounded-2xl bg-muted" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !course) {
    return (
      <div className="min-h-screen bg-background font-sans pb-36 md:pb-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6 py-20 text-center">
          <p className="text-base font-bold text-foreground mb-2">{error || 'Không tìm thấy khóa học'}</p>
          <Link href="/courses" className="inline-block px-4 py-2 bg-brand-600 text-white rounded-lg text-xs font-bold">
            Quay lại danh sách khóa học
          </Link>
        </div>
      </div>
    );
  }

  if (focusAssignment) {
    return <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
      <nav className="flex flex-wrap items-center justify-between gap-3 text-sm font-medium text-primary">
        <Link href="/assignments" className="inline-flex items-center gap-1 hover:underline"><ArrowLeft size={16}/>Tất cả bài tập</Link>
        <Link href={learnHref} onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true) }} className="inline-flex items-center gap-1 hover:underline"><BookOpen size={16}/>Mở bài học</Link>
      </nav>
      <h1 className="break-words text-lg font-semibold sm:text-xl">{course.title}</h1>
      <AssignmentsPanel key={course.id} courseId={course.id} initialAssignmentId={assignmentId} />
      <div className="flex flex-wrap justify-between gap-3 text-sm text-primary">
        <Link href={`/courses/${course.id}`} className="hover:underline">Chi tiết khóa học</Link>
        <Link href={`/certificates/${course.id}`} className="hover:underline">Điều kiện hoàn thành</Link>
      </div>
    </div>
  }

  const lessons = course.lessons ?? [];
  const firstLessonId = lessons[0]?.id;
  const firstPreviewLesson = lessons.find((l) => l.isFree && l.youtubeVideoId) ?? null;
  const previewCount = lessons.filter((l) => l.isFree && l.youtubeVideoId).length;
  const requiredCount = lessons.filter((l) => l.required).length;

  const categoryName =
    (typeof course.category === 'object' ? course.category?.name : course.category) || 'Chưa phân loại';
  const levelLabel = getLevelLabel(course.level, course.gradeLabel);
  const educationLabel = course.educationLevelName
    ? (EDUCATION_LEVEL_NAMES[course.educationLevelName] ?? course.educationLevelName)
    : null;
  const descriptionIsLong = course.description.length > 320 || course.description.split('\n').length > 4;

  // Nhóm bài học theo chương (section) để hiển thị accordion gọn gàng
  const lessonGroups: { key: string; title: string; lessons: { lesson: LessonDetail; index: number }[]; totalSeconds: number }[] = [];
  if (course.sections && course.sections.length > 0) {
    const map = new Map<string, { key: string; title: string; lessons: { lesson: LessonDetail; index: number }[]; totalSeconds: number }>();
    course.sections.forEach((sec) => {
      map.set(String(sec.id), { key: String(sec.id), title: sec.title, lessons: [], totalSeconds: 0 });
    });
    const otherKey = '__other__';
    lessons.forEach((lesson, index) => {
      const secKey = lesson.section_id != null && map.has(String(lesson.section_id)) ? String(lesson.section_id) : otherKey;
      if (!map.has(secKey)) {
        map.set(secKey, { key: secKey, title: 'Bài học khác', lessons: [], totalSeconds: 0 });
      }
      const group = map.get(secKey)!;
      group.lessons.push({ lesson, index });
      group.totalSeconds += Number(lesson.duration) > 0 ? Number(lesson.duration) : 0;
    });
    map.forEach((group) => {
      if (group.lessons.length > 0) lessonGroups.push(group);
    });
  } else if (lessons.length > 0) {
    lessonGroups.push({
      key: '__all__',
      title: 'Danh sách bài học',
      lessons: lessons.map((lesson, index) => ({ lesson, index })),
      totalSeconds: lessons.reduce((acc, l) => acc + (Number(l.duration) > 0 ? Number(l.duration) : 0), 0),
    });
  }

  const hasMultipleSections = lessonGroups.length > 1;
  const isSectionOpen = (key: string, idx: number) => {
    if (key in openSections) return openSections[key];
    return lessonGroups.length <= 4 || idx === 0;
  };
  const allSectionsOpen = lessonGroups.every((g, idx) => isSectionOpen(g.key, idx));
  const toggleSection = (key: string, idx: number) => {
    setOpenSections((prev) => ({
      ...prev,
      [key]: !(key in prev ? prev[key] : lessonGroups.length <= 4 || idx === 0),
    }));
  };
  const toggleAllSections = () => {
    const nextState = !allSectionsOpen;
    const next: Record<string, boolean> = {};
    lessonGroups.forEach((g) => {
      next[g.key] = nextState;
    });
    setOpenSections(next);
  };

  const handleShare = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // Bỏ qua nếu trình duyệt không hỗ trợ clipboard
    }
  };

  const reviewSummary = reviewsData?.summary;
  const reviewAverage = reviewSummary?.totalReviews
    ? reviewSummary.averageRating
    : course.rating || 0;
  const reviewTotal = reviewSummary?.totalReviews ?? course.totalReviews ?? 0;
  const reviewItems = reviewsData?.items ?? [];
  const myReview = reviewsData?.myReview ?? null;

  const hasOutcomesOrPrereqs = (course.outcomes?.length ?? 0) > 0 || (course.prerequisites?.length ?? 0) > 0;

  return (
    <div className="min-h-screen bg-background font-sans pb-8 md:pb-16">
      {/* ── Breadcrumb & Share Header ── */}
      <div className="pt-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && window.history.length > 1) {
                  router.back();
                } else {
                  router.push('/courses');
                }
              }}
              className="inline-flex items-center gap-1.5 text-secondary-foreground hover:text-brand-600 dark:hover:text-brand-300 font-semibold transition bg-card hover:bg-brand-50 dark:hover:bg-brand-950/60 border border-border px-2.5 py-1.5 rounded-lg shrink-0"
              title="Quay lại trang trước đó"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại</span>
            </button>
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 min-w-0">
              <Link href="/courses" className="hover:text-foreground transition shrink-0">
                Khóa học
              </Link>
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground/60" />
              {course.category?.id ? (
                <Link
                  href={`/courses?category_id=${course.category.id}`}
                  className="hover:text-foreground transition truncate max-w-[180px]"
                >
                  {categoryName}
                </Link>
              ) : (
                <span className="truncate max-w-[180px]">{categoryName}</span>
              )}
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-muted-foreground/60" />
              <span className="text-foreground font-medium truncate max-w-[280px]">{course.title}</span>
            </nav>
          </div>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex items-center gap-1.5 text-secondary-foreground hover:text-foreground font-medium transition bg-card hover:bg-muted border border-border px-3 py-1.5 rounded-lg shrink-0"
          >
            {copiedLink ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                <span className="text-emerald-600 dark:text-emerald-400">Đã sao chép liên kết</span>
              </>
            ) : (
              <>
                <Share2 className="w-3.5 h-3.5" />
                <span>Chia sẻ</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6 py-5 space-y-6">
        {/* Banner chính */}
        <section className="studio-title course-intro relative overflow-hidden space-y-5 shadow-sm">
          {/* Điểm nhấn ánh sáng nền nhẹ nhàng */}
          <div
            aria-hidden
            className="pointer-events-none -top-24 -right-24 absolute h-64 w-64 rounded-full bg-gradient-to-br from-brand-500/15 via-ai-500/15 to-transparent blur-3xl"
          />

          <div className="relative flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-gradient-to-r from-brand-500/15 to-ai-500/15 text-brand-700 dark:text-brand-200 border border-brand-500/25">
              <Sparkles className="w-3.5 h-3.5 text-brand-500 dark:text-brand-300" /> Gia sư AI
            </span>
            {course.category?.id ? (
              <Link
                href={`/courses?category_id=${course.category.id}`}
                className="text-xs font-semibold px-3 py-1 rounded-full bg-primary/10 hover:bg-primary/15 text-primary border border-primary/20 transition"
              >
                {categoryName}
              </Link>
            ) : (
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-primary/10 text-primary border border-primary/20">
                {categoryName}
              </span>
            )}
            <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-card/80 border border-border text-secondary-foreground">
              {levelLabel}
            </span>
            {educationLabel && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-card/80 border border-border text-secondary-foreground">
                {educationLabel}
              </span>
            )}
            {course.targetAudience && (
              <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-card/60 border border-border/70 text-muted-foreground">
                Đối tượng: {course.targetAudience}
              </span>
            )}
          </div>

          <h1 className="relative text-2xl sm:text-3xl font-bold text-foreground leading-snug tracking-tight">
            {course.title}
          </h1>

          <div className="relative max-w-3xl space-y-2">
            <p
              className={`text-secondary-foreground/95 text-sm sm:text-[15px] leading-relaxed whitespace-pre-line ${
                descriptionIsLong && !descExpanded ? 'line-clamp-4' : ''
              }`}
            >
              {course.description}
            </p>
            {descriptionIsLong && (
              <button
                type="button"
                onClick={() => setDescExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline underline-offset-2"
              >
                {descExpanded ? (
                  <>
                    Thu gọn mô tả <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Xem toàn bộ mô tả <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>

          {/* Meta stats pills */}
          <div className="relative flex flex-wrap items-center gap-2.5 pt-2">
            <div className="inline-flex items-center gap-2 rounded-xl bg-card/75 backdrop-blur-xs border border-border/80 px-3 py-2 text-xs sm:text-sm font-medium text-foreground">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300">
                <Users className="w-3.5 h-3.5" />
              </span>
              <span>{(course.totalStudents ?? 0).toLocaleString('vi-VN')} học viên</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-xl bg-card/75 backdrop-blur-xs border border-border/80 px-3 py-2 text-xs sm:text-sm font-medium text-foreground">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300">
                <Clock className="w-3.5 h-3.5" />
              </span>
              <span>{course.duration}</span>
            </div>
            <div className="inline-flex items-center gap-2 rounded-xl bg-card/75 backdrop-blur-xs border border-border/80 px-3 py-2 text-xs sm:text-sm font-medium text-foreground">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-brand-500/15 text-brand-600 dark:text-brand-300">
                <BookOpen className="w-3.5 h-3.5" />
              </span>
              <span>{lessons.length || course.totalLessons || 0} bài học</span>
            </div>
            {!!course.quizCount && (
              <div className="inline-flex items-center gap-2 rounded-xl bg-card/75 backdrop-blur-xs border border-border/80 px-3 py-2 text-xs sm:text-sm font-medium text-foreground">
                <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                  <Award className="w-3.5 h-3.5" />
                </span>
                <span>{course.quizCount} bài kiểm tra</span>
              </div>
            )}
            <a
              href="#reviews"
              className="inline-flex items-center gap-2 rounded-xl bg-card/75 backdrop-blur-xs border border-border/80 hover:border-amber-400/60 px-3 py-2 text-xs sm:text-sm font-medium text-foreground transition"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/15">
                <Star className={`w-3.5 h-3.5 ${course.rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground/60'}`} />
              </span>
              {course.rating ? (
                <>
                  <span className="font-bold text-amber-600 dark:text-amber-300">
                    {course.rating.toFixed(1)}
                  </span>
                  <span className="text-muted-foreground">/ 5.0</span>
                  {course.totalReviews ? (
                    <span className="text-muted-foreground">({course.totalReviews})</span>
                  ) : null}
                </>
              ) : (
                <span className="text-muted-foreground">Chưa có đánh giá</span>
              )}
            </a>
          </div>

          {/* Giảng viên */}
          <div className="relative flex flex-wrap items-center justify-between gap-3 rounded-xl bg-card/75 backdrop-blur-xs border border-border/80 p-3.5">
            <div className="flex items-center gap-3">
              <div className="rounded-full ring-2 ring-brand-500/20 p-0.5">
                <UserAvatar
                  user={{
                    id: String(course.instructor?.id ?? ''),
                    fullName: course.instructor?.fullName,
                    avatarUrl: course.instructor?.avatarUrl,
                  }}
                />
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Giảng viên phụ trách
                </p>
                <p className="text-sm font-bold text-foreground">
                  {course.instructor?.publicProfile && course.instructor.id ? (
                    <Link
                      className="hover:text-primary hover:underline underline-offset-2 transition"
                      href={`/instructors/${course.instructor.id}`}
                    >
                      {course.instructor.fullName}
                    </Link>
                  ) : (
                    course.instructor?.fullName || 'Chưa cập nhật'
                  )}
                </p>
              </div>
            </div>
            {course.instructor?.id && (
              <Link
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:text-primary-foreground hover:bg-primary bg-primary/10 px-3.5 py-2 rounded-lg transition"
                href={isOwner ? '/instructor/courses' : `/courses?instructor_id=${course.instructor.id}`}
              >
                <span>{isOwner ? 'Khóa học tôi phụ trách' : 'Xem các khóa của giảng viên'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </section>

        {/* Thanh điều hướng nhanh */}
        <nav aria-label="Điều hướng nội dung khóa học" className="flex flex-wrap items-center justify-between gap-3">
          {live && (
            <Link
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 text-white text-xs sm:text-sm font-semibold hover:opacity-95 transition shadow-sm"
              href={learnHref}
              onPointerDown={() => {
                if (!live) prepareCourse(cache, course.id, true);
              }}
            >
              <PlayCircle className="h-4 w-4" />
              <span>Tiếp tục: {live.title} · {videoTime(live.position)}</span>
            </Link>
          )}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-xl bg-card/90 border border-border p-1 text-xs sm:text-sm font-semibold shadow-sm">
            <a
              href="#syllabus"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-foreground hover:bg-muted/80 transition"
            >
              <BookOpen className="w-3.5 h-3.5 text-brand-500" />
              Chương trình học
            </a>
            <a
              href="#enrollment"
              className="lg:hidden inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-foreground hover:bg-muted/80 transition"
            >
              <GraduationCap className="w-3.5 h-3.5 text-emerald-500" />
              Ghi danh
            </a>
            <a
              href="#reviews"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-foreground hover:bg-muted/80 transition"
            >
              <Star className="w-3.5 h-3.5 text-amber-500" />
              Đánh giá ({reviewTotal})
            </a>
          </div>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8 items-start">
          {/* Cột chính: Thông tin khóa học & Đề cương */}
          <div className="lg:col-span-2 space-y-6">
            {/* Mục tiêu học tập & Yêu cầu tiên quyết */}
            {hasOutcomesOrPrereqs && (
              <div className="bg-card rounded-xl p-5 sm:p-6 border border-border/90 shadow-sm space-y-5">
                {(course.outcomes?.length ?? 0) > 0 && (
                  <div className="space-y-3">
                    <h2 className="text-base font-semibold text-foreground">
                      Bạn sẽ đạt được gì sau khóa học?
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-secondary-foreground">
                      {(course.outcomes ?? []).map((item, idx) => (
                        <div key={idx} className="flex items-start gap-2.5 rounded-lg bg-muted/40 p-2.5">
                          <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span className="leading-snug">{item}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {(course.prerequisites?.length ?? 0) > 0 && (
                  <div className={(course.outcomes?.length ?? 0) > 0 ? 'pt-4 border-t border-border space-y-2.5' : 'space-y-2.5'}>
                    <h3 className="text-base font-semibold text-foreground">
                      Yêu cầu tiên quyết
                    </h3>
                    <ul className="list-disc pl-5 text-sm text-secondary-foreground space-y-1.5">
                      {(course.prerequisites ?? []).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Giáo trình bài giảng (Curriculum) */}
            <section id="syllabus" className="scroll-mt-20 bg-card rounded-xl p-5 sm:p-6 border border-border/90 shadow-sm space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-foreground">
                    Giáo trình bài học ({lessons.length} bài)
                  </h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {!lessons.length
                      ? 'Chưa có bài giảng.'
                      : previewCount > 0
                        ? `Có ${previewCount} bài Học thử mở được trước khi ghi danh.`
                        : 'Nội dung đầy đủ dành cho học viên đã ghi danh.'}
                  </p>
                </div>
                {hasMultipleSections && (
                  <button
                    type="button"
                    onClick={toggleAllSections}
                    className="text-xs font-semibold text-primary hover:underline shrink-0"
                  >
                    {allSectionsOpen ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
                  </button>
                )}
              </div>

              <div className="space-y-3 pt-1">
                {lessonGroups.map((group, groupIdx) => {
                  const open = !hasMultipleSections || isSectionOpen(group.key, groupIdx);
                  return (
                    <div key={group.key} className={hasMultipleSections ? 'rounded-xl border border-border/80 overflow-hidden' : 'space-y-2.5'}>
                      {hasMultipleSections && (
                        <button
                          type="button"
                          onClick={() => toggleSection(group.key, groupIdx)}
                          aria-expanded={open}
                          className="w-full flex items-center justify-between gap-3 bg-muted/40 hover:bg-muted/70 px-4 py-3 text-left transition"
                        >
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-foreground truncate">{group.title}</h3>
                            <p className="text-xs text-muted-foreground mt-0.5">
                              {group.lessons.length} bài học
                              {group.totalSeconds > 0 ? ` · ${courseDuration(group.totalSeconds)}` : ''}
                            </p>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-muted-foreground shrink-0 transition-transform duration-200 ${
                              open ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      )}

                      {open && (
                        <div className={hasMultipleSections ? 'divide-y divide-border/70 bg-card' : 'space-y-2.5'}>
                          {group.lessons.map(({ lesson, index }) => {
                            const canStudy = isEnrolled || isOwner || isAdmin;
                            const canPreview = !canStudy && Boolean(lesson.isFree && lesson.youtubeVideoId);
                            const durationLabel =
                              Number(lesson.duration) > 0
                                ? videoTime(Number(lesson.duration))
                                : courseDuration(lesson.duration ?? lesson.durationText);

                            return (
                              <div
                                key={lesson.id}
                                className={`flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition group ${
                                  hasMultipleSections
                                    ? 'px-4 py-3.5 hover:bg-muted/30'
                                    : 'p-3.5 sm:p-4 rounded-xl border border-border/80 hover:border-brand-300 dark:hover:border-brand-700 hover:bg-brand-50/20 dark:hover:bg-brand-950/40'
                                }`}
                              >
                                <div className="flex items-start sm:items-center gap-3 min-w-0">
                                  <span className="w-8 h-8 rounded-lg bg-muted text-secondary-foreground font-bold text-xs flex items-center justify-center group-hover:bg-brand-600 group-hover:text-white transition shrink-0">
                                    {index + 1}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <h4 className="text-sm font-semibold text-foreground leading-snug">
                                        {lesson.title}
                                      </h4>
                                      {lesson.required && (
                                        <span className="text-[11px] font-medium px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                                          Bắt buộc
                                        </span>
                                      )}
                                    </div>
                                    <div className="flex items-center gap-2 text-xs text-muted-foreground mt-1">
                                      <span className="inline-flex items-center gap-1">
                                        <Clock className="w-3.5 h-3.5 text-muted-foreground" />
                                        {durationLabel}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {canStudy ? (
                                  <Link
                                    href={`/courses/${course.id}/learn?lessonId=${lesson.id}`}
                                    onPointerDown={() => {
                                      if (!live) prepareCourse(cache, course.id, true);
                                    }}
                                    className="self-end sm:self-center inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-brand-50 dark:bg-brand-950/60 group-hover:bg-brand-600 text-brand-700 dark:text-brand-300 group-hover:text-white text-xs font-bold transition shrink-0"
                                  >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                    Học bài
                                  </Link>
                                ) : canPreview ? (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewLesson(lesson)}
                                    className="self-end sm:self-center inline-flex items-center gap-1.5 rounded-lg border border-brand-200 dark:border-brand-800 bg-brand-50/70 dark:bg-brand-950/50 hover:bg-brand-600 hover:text-white dark:hover:bg-brand-600 px-3.5 py-2 text-xs font-bold text-brand-700 dark:text-brand-300 transition shrink-0"
                                  >
                                    <PlayCircle className="w-3.5 h-3.5" />
                                    Học thử
                                  </button>
                                ) : (
                                  <span className="self-end sm:self-center inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground shrink-0">
                                    <Lock className="w-3.5 h-3.5" />
                                    Cần ghi danh
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Cột bên phải: Thẻ hành động tham gia khóa học (Sticky Card) */}
          <div id="enrollment" className="scroll-mt-20 space-y-5 lg:sticky lg:top-20">
            <div className="bg-card rounded-xl p-5 sm:p-6 border border-border/90 shadow-md space-y-5 overflow-hidden">
              {/* Thumbnail */}
              <div className="aspect-video w-full rounded-lg overflow-hidden bg-muted relative group">
                {course.thumbnail ? (
                  <CourseCover
                    src={course.thumbnail}
                    alt={course.title}
                    fill
                    sizes="(max-width: 1024px) 100vw, 420px"
                    className="object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-brand-800">
                    <BookOpen className="w-16 h-16 text-white/90" />
                  </div>
                )}
                {(isEnrolled || isOwner || isAdmin) && firstLessonId ? (
                  <Link
                    href={isEnrolled ? learnHref : `/courses/${course.id}/learn?lessonId=${firstLessonId}&preview=true`}
                    aria-label="Mở bài học"
                    className="absolute inset-0 bg-slate-900/30 hover:bg-slate-900/40 flex items-center justify-center transition"
                  >
                    <span className="w-12 h-12 rounded-full bg-white/95 text-brand-600 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                      <PlayCircle className="w-6 h-6" />
                    </span>
                  </Link>
                ) : firstPreviewLesson ? (
                  <button
                    type="button"
                    onClick={() => setPreviewLesson(firstPreviewLesson)}
                    aria-label={`Xem học thử: ${firstPreviewLesson.title}`}
                    className="absolute inset-0 bg-slate-900/35 hover:bg-slate-900/45 flex flex-col items-center justify-center gap-1.5 transition"
                  >
                    <span className="w-12 h-12 rounded-full bg-white/95 text-brand-600 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                      <PlayCircle className="w-6 h-6" />
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-950/75 text-white text-[11px] font-semibold backdrop-blur-xs">
                      Xem học thử
                    </span>
                  </button>
                ) : null}
              </div>

              <div className="flex items-center justify-between gap-2 border-b border-border pb-4">
                <div>
                  <span className="text-xl font-semibold text-foreground block">
                    {isEnrolled ? 'Đã ghi danh' : pending ? 'Đang chờ duyệt' : course.isInternal ? 'Khóa học theo lớp' : admission.approval ? 'Cần giảng viên duyệt' : 'Mở ghi danh'}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {isEnrolled
                      ? 'Bạn có toàn quyền truy cập bài học và Gia sư AI'
                      : pending
                        ? 'Yêu cầu của bạn đang chờ giảng viên xác nhận'
                        : admission.approval
                          ? 'Gửi yêu cầu để giảng viên duyệt vào lớp'
                          : 'Ghi danh để học đầy đủ bài giảng & bài kiểm tra'}
                  </span>
                </div>
              </div>

              {/* Nút hành động chính theo quyền sở hữu thực tế */}
              {isOwner ? (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-emerald-600 dark:text-emerald-300 shrink-0" />
                    <span>Bạn là Giảng viên phụ trách khóa học này</span>
                  </div>
                  {firstLessonId && <Link
                    href={`/courses/${course.id}/learn?lessonId=${firstLessonId}&preview=true`}
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold py-3.5 rounded-lg shadow-sm transition"
                  >
                    <Eye className="w-4 h-4" /> Xem trước bài giảng
                  </Link>}
                  <Link
                    href={`/courses/${course.id}/manage`}
                    className="w-full flex items-center justify-center gap-2 border border-border bg-muted/50 hover:bg-muted text-foreground text-xs font-bold py-3 rounded-lg transition"
                  >
                    <BookOpen className="w-4 h-4" /> Quản lý học liệu & Soạn bài học
                  </Link>
                </div>
              ) : isAdmin ? (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-lg bg-muted border border-border text-foreground text-xs font-semibold flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-secondary-foreground shrink-0" />
                    <span>Quyền Quản trị viên: Kiểm duyệt khóa học</span>
                  </div>
                  {firstLessonId && <Link
                    href={`/courses/${course.id}/learn?lessonId=${firstLessonId}&preview=true`}
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold py-3.5 rounded-lg shadow-sm transition"
                  >
                    <Eye className="w-4 h-4" /> Xem bài giảng (Chế độ Kiểm duyệt)
                  </Link>}
                  <Link
                    href={`/courses/${course.id}/manage`}
                    className="w-full flex items-center justify-center gap-2 border border-border bg-muted/50 hover:bg-muted text-foreground text-xs font-bold py-3 rounded-lg transition"
                  >
                    <BookOpen className="w-4 h-4" /> Kiểm duyệt & Quản lý học liệu
                  </Link>
                </div>
              ) : isEnrolled ? (
                <Link
                  href={learnHref} onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true) }}
                  className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-brand-600 to-ai-600 hover:from-brand-500 hover:to-ai-500 text-white text-sm font-bold py-3.5 rounded-xl shadow-md shadow-brand-600/20 transition"
                >
                  <PlayCircle className="w-5 h-5" /> {live ? "Trở lại bài học · "+videoTime(live.position) : "Tiếp tục học"}
                </Link>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={handleEnrollAndLearn}
                    disabled={enrolling || pending}
                    className="w-full flex items-center justify-center gap-2 bg-gradient-to-r from-brand-600 to-ai-600 hover:from-brand-500 hover:to-ai-500 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-bold py-3.5 rounded-xl shadow-md shadow-brand-600/20 transition"
                  >
                    <PlayCircle className="w-5 h-5" />
                    {enrolling
                      ? 'Đang ghi danh...'
                      : !currentUser
                        ? 'Đăng nhập để đăng ký học'
                          : pending ? 'Đang chờ duyệt' : admission.approval ? 'Gửi yêu cầu ghi danh' : 'Đăng ký học'}
                  </button>
                  <div className="space-y-1 text-sm text-muted-foreground">
                    {pending && admission.requestedAt && course && <WithdrawRequest courseId={String(course.id)}
                      requestedAt={admission.requestedAt} done={() => setAdmission(prev => ({...prev, state: 'withdrawn'}))} />}
                    {admission.state === 'withdrawn' && <p role="status">Đã rút yêu cầu ghi danh.</p>}
                    {admission.prerequisite && <p>Cần hoàn thành <Link className="text-primary underline" href={`/courses/${admission.prerequisite.id}`}>{admission.prerequisite.title}</Link></p>}
                    {admission.deadline && <p>Hạn ghi danh {new Date(admission.deadline).toLocaleString('vi-VN')}</p>}
                    {admission.limit && <p>Tối đa {admission.limit} học viên</p>}
                    {admission.state === 'rejected' && <p>Yêu cầu trước đã bị từ chối. Bạn có thể gửi lại.</p>}
                  </div>
                  {enrollError && (
                    <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-300 text-center">
                      {enrollError}
                    </p>
                  )}
                </div>
              )}

              {!!course.lessons?.length && (
                <div className="space-y-3 pt-3 border-t border-border/70 text-sm text-secondary-foreground">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Nội dung khóa học
                  </p>
                  <ul className="space-y-2.5">
                    <li className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
                        <BookOpen className="h-3.5 w-3.5" />
                      </span>
                      <span>
                        {course.lessons.length} bài học{requiredCount > 0 ? ` · ${requiredCount} bắt buộc` : ''}
                      </span>
                    </li>
                    {previewCount > 0 && (
                      <li className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-300 shrink-0">
                          <Eye className="h-3.5 w-3.5" />
                        </span>
                        <span>{previewCount} bài học thử miễn phí</span>
                      </li>
                    )}
                    {!!course.quizCount && (
                      <li className="flex items-center gap-2.5">
                        <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 shrink-0">
                          <Award className="h-3.5 w-3.5" />
                        </span>
                        <span>{course.quizCount} bài kiểm tra</span>
                      </li>
                    )}
                    <li className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-ai-500/15 text-ai-600 dark:text-ai-300 shrink-0">
                        <Sparkles className="h-3.5 w-3.5" />
                      </span>
                      <span>Hỗ trợ hỏi đáp Gia sư AI theo bài học</span>
                    </li>
                  </ul>
                </div>
              )}
            </div>

            {/* Thông tin bảo trợ học thuật */}
            <div className="rounded-xl border border-brand-500/20 bg-gradient-to-br from-brand-500/10 via-ai-500/5 to-card p-4 sm:p-5 space-y-2 shadow-sm">
              <div className="flex items-center gap-2 font-bold text-sm text-foreground">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-500/15 text-brand-600 dark:text-brand-300">
                  <ShieldCheck className="w-4 h-4" />
                </span>
                <span>Thông tin về Gia sư AI</span>
              </div>
              <p className="text-xs sm:text-sm text-secondary-foreground/90 leading-relaxed">
                Sau khi ghi danh, bạn có thể hỏi Gia sư AI về nội dung bài học. Câu trả lời có nguồn trích dẫn khi trợ lý tìm được học liệu liên quan.
              </p>
            </div>
          </div>
        </div>

        {/* ── Đánh giá & nhận xét khóa học ── */}
        <section id="reviews" className="bg-card rounded-xl p-5 sm:p-6 border border-border/90 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-5">
            <div>
              <h2 className="text-base font-semibold text-foreground flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500/15 text-amber-500">
                  <MessageSquare className="w-4 h-4" />
                </span>
                Đánh giá &amp; nhận xét
              </h2>
              <p className="text-xs sm:text-sm text-muted-foreground mt-1">
                Chia sẻ trải nghiệm học tập để giúp học viên khác chọn đúng khóa học.
                Chỉ học viên đã ghi danh mới có thể đánh giá.
              </p>
            </div>
            <div className="flex items-center gap-4 rounded-xl bg-muted/40 border border-border/70 px-4 py-3 sm:text-right shrink-0">
              <div>
                <div className="flex items-baseline gap-1 sm:justify-end">
                  <span className="text-3xl font-bold tabular-nums text-foreground">
                    {reviewAverage ? reviewAverage.toFixed(1) : '—'}
                  </span>
                  <span className="text-xs text-muted-foreground">/ 5</span>
                </div>
                <div className="sm:flex sm:justify-end mt-1">
                  <StarRow value={Math.round(reviewAverage)} size="w-3.5 h-3.5" />
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {reviewTotal > 0 ? `${reviewTotal} lượt đánh giá` : 'Chưa có đánh giá'}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Cột trái: phân bố sao + form đánh giá */}
            <div className="space-y-6">
              <div className="space-y-2">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Phân bố số sao
                </p>
                {[5, 4, 3, 2, 1].map((star) => {
                  const count =
                    reviewSummary?.distribution?.[
                      String(star) as '1' | '2' | '3' | '4' | '5'
                    ] ?? 0;
                  const percent = reviewTotal ? Math.round((count / reviewTotal) * 100) : 0;
                  return (
                    <div key={star} className="flex items-center gap-2 text-xs text-muted-foreground">
                      <span className="w-3 text-right font-semibold text-secondary-foreground">{star}</span>
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400 shrink-0" />
                      <div className="flex-1 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full bg-amber-400 transition-all"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <span className="w-8 text-right tabular-nums">{count}</span>
                    </div>
                  );
                })}
              </div>

              <div className="rounded-lg border border-border bg-background/60 p-4 space-y-3">
                {!currentUser ? (
                  <>
                    <p className="text-xs font-semibold text-foreground">Bạn đã học khóa này?</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Đăng nhập bằng tài khoản học viên đã ghi danh để gửi đánh giá.
                    </p>
                    <Link
                      href={`/courses/${courseId}?auth=login&next=${encodeURIComponent(`/courses/${courseId}`)}`}
                      scroll={false}
                      className="inline-flex items-center justify-center gap-1.5 w-full rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold py-2.5 transition"
                    >
                      Đăng nhập để đánh giá
                    </Link>
                  </>
                ) : !isStudent ? (
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Tài khoản giảng viên/quản trị viên không gửi đánh giá khóa học. Bạn vẫn có thể
                    kiểm duyệt và xóa nhận xét không phù hợp bên cạnh.
                  </p>
                ) : enrollmentLoading ? (
                  <p className="text-xs text-muted-foreground">Đang kiểm tra trạng thái ghi danh...</p>
                ) : !isEnrolled ? (
                  <>
                    <p className="text-xs font-semibold text-foreground">Chưa thể đánh giá</p>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Bạn cần ghi danh khóa học trước khi gửi đánh giá.
                    </p>
                  </>
                ) : (
                  <form
                    className="space-y-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      void handleSubmitReview();
                    }}
                  >
                    <div>
                      <p className="text-xs font-semibold text-foreground">
                        {myReview ? 'Đánh giá của bạn' : 'Viết đánh giá'}
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {reviewRating > 0 ? `Bạn chọn ${reviewRating} sao` : 'Chọn số sao để bắt đầu'}
                      </p>
                      <div className="mt-2">
                        <StarRow
                          value={reviewRating}
                          hoverValue={reviewHover}
                          interactive
                          size="w-7 h-7"
                          onSelect={setReviewRating}
                          onHover={setReviewHover}
                          label="Chọn số sao đánh giá"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="review-comment"
                        className="text-xs font-semibold text-secondary-foreground"
                      >
                        Nhận xét (không bắt buộc)
                      </label>
                      <textarea
                        id="review-comment"
                        value={reviewComment}
                        onChange={(event) => setReviewComment(event.target.value)}
                        maxLength={2000}
                        rows={4}
                        placeholder="Điều bạn thấy hữu ích, nội dung bài giảng, giảng viên..."
                        className="mt-1 w-full rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/30 focus:border-brand-500 resize-y"
                      />
                      <p className="text-xs text-muted-foreground text-right mt-0.5">
                        {reviewComment.length}/2000
                      </p>
                    </div>

                    {reviewFormError && (
                      <p role="alert" className="text-xs font-medium text-rose-600 dark:text-rose-300">
                        {reviewFormError}
                      </p>
                    )}
                    {reviewNotice && (
                      <p role="status" className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                        {reviewNotice}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="submit"
                        disabled={reviewSubmitting || reviewRating < 1}
                        className="min-w-0 flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-600 hover:bg-brand-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold py-2.5 transition"
                      >
                        {myReview ? <Pencil className="w-3.5 h-3.5" /> : <Send className="w-3.5 h-3.5" />}
                        {reviewSubmitting
                          ? 'Đang lưu...'
                          : myReview
                            ? 'Cập nhật đánh giá'
                            : 'Gửi đánh giá'}
                      </button>
                      {myReview && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteReview(myReview)}
                          disabled={reviewDeleting}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-border bg-card hover:bg-rose-50 dark:hover:bg-rose-950/60 hover:border-rose-200 dark:hover:border-rose-800 text-secondary-foreground hover:text-rose-600 dark:hover:text-rose-300 disabled:opacity-50 text-xs font-bold px-3 py-2.5 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Xóa
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </div>
            </div>

            {/* Cột phải: danh sách nhận xét */}
            <div className="lg:col-span-2 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">
                  Nhận xét từ học viên ({reviewTotal})
                </p>
              </div>

              {reviewsLoading && reviewItems.length === 0 && (
                <div className="space-y-3">
                  {[1, 2].map((item) => (
                    <div key={item} className="animate-pulse rounded-lg border border-border p-4 space-y-2">
                      <div className="h-3 w-32 rounded bg-muted" />
                      <div className="h-3 w-full rounded bg-muted" />
                      <div className="h-3 w-3/4 rounded bg-muted" />
                    </div>
                  ))}
                </div>
              )}

              {reviewsError && (
                <p role="alert" className="text-xs text-rose-600 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/60 border border-rose-100 dark:border-rose-800 rounded-lg px-3 py-2">
                  {reviewsError}
                </p>
              )}

              {!reviewsLoading && reviewItems.length === 0 && !reviewsError && (
                <div className="p-8 rounded-lg bg-background border border-border text-center space-y-2">
                  <MessageSquare className="w-8 h-8 text-muted-foreground mx-auto" />
                  <p className="text-sm font-semibold text-secondary-foreground">Chưa có nhận xét nào</p>
                  <p className="text-xs text-muted-foreground">
                    Hãy là học viên đầu tiên chia sẻ trải nghiệm về khóa học này.
                  </p>
                </div>
              )}

              <div className="space-y-3">
                {reviewItems.map((item) => {
                  const canDelete = item.isMine || isAdmin;
                  return (
                    <article
                      key={item.id}
                      className={`rounded-lg border p-4 space-y-2 ${
                        item.isMine
                          ? 'border-brand-200 dark:border-brand-800 bg-brand-50/40 dark:bg-brand-950/60'
                          : 'border-border bg-card'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar
                            user={{
                              id: item.user.id,
                              fullName: item.isMine && currentUser ? currentUser.fullName || currentUser.name : item.user.fullName,
                              avatarUrl: item.isMine && currentUser ? currentUser.avatarUrl : item.user.avatarUrl || undefined,
                            }}
                            className="h-9 w-9 text-xs"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-xs font-bold text-foreground truncate">
                                {item.user?.fullName || 'Học viên'}
                              </p>
                              {item.isMine && (
                                <span className="text-xs font-semibold text-brand-700 dark:text-brand-300 bg-brand-100 dark:bg-brand-950/60 rounded px-1.5 py-0.5">
                                  Của bạn
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <StarRow value={item.rating} size="w-3 h-3" />
                              <span className="text-xs text-muted-foreground">
                                {formatReviewDate(item.updatedAt || item.createdAt)}
                              </span>
                            </div>
                          </div>
                        </div>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteReview(item)}
                            disabled={reviewDeleting}
                            title="Xóa đánh giá"
                            aria-label="Xóa đánh giá"
                            className="p-1.5 rounded-md text-muted-foreground hover:text-rose-600 dark:hover:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/60 disabled:opacity-50 transition shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      {item.comment ? (
                        <p className="text-sm text-secondary-foreground leading-relaxed whitespace-pre-line pl-11">
                          {item.comment}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground italic pl-11">
                          Học viên chỉ chấm điểm, không để lại nhận xét.
                        </p>
                      )}
                    </article>
                  );
                })}
              </div>

              {reviewsData && reviewsData.totalPages > reviewPage && (
                <button
                  type="button"
                  onClick={() => void loadReviews(reviewPage + 1, true)}
                  disabled={reviewsLoading}
                  className="w-full rounded-lg border border-border bg-card hover:bg-background disabled:opacity-50 text-xs font-bold text-secondary-foreground py-2.5 transition"
                >
                  {reviewsLoading ? 'Đang tải...' : 'Xem thêm đánh giá'}
                </button>
              )}
            </div>
          </div>
        </section>
        {isEnrolled && <AssignmentsPanel courseId={course.id} initialAssignmentId={assignmentId} />}
        {relatedCourses.length > 0 && (
          <section className="space-y-4 rounded-xl border border-border bg-card p-5 sm:p-6 shadow-sm" aria-labelledby="related-courses">
            <div className="flex items-center justify-between gap-2">
              <h2 id="related-courses" className="text-base font-semibold text-foreground">
                Khóa học cùng lĩnh vực
              </h2>
              {course.category?.id && (
                <Link
                  href={`/courses?category_id=${course.category.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
                >
                  <span>Xem tất cả</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {relatedCourses.map((related) => (
                <Link
                  key={related.id}
                  href={`/courses/${related.slug || related.id}`}
                  className="group flex flex-col overflow-hidden rounded-xl border border-border/80 bg-background/50 hover:border-brand-300 dark:hover:border-brand-700 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-200"
                >
                  <div className="relative aspect-video w-full overflow-hidden bg-muted">
                    <CourseCover
                      src={related.thumbnail}
                      alt={related.title}
                      fill
                      sizes="(max-width: 640px) 100vw, 320px"
                      className="object-cover transition-transform duration-300 group-hover:scale-105"
                    />
                    <span className="absolute left-2.5 top-2.5 rounded-md bg-slate-950/70 backdrop-blur-xs px-2 py-0.5 text-[11px] font-semibold text-white">
                      {getLevelLabel(related.level, related.gradeLabel)}
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-4 space-y-2.5">
                    <h3 className="text-sm font-semibold text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                      {related.title}
                    </h3>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground pt-2 border-t border-border/60">
                      <span className="inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5" />
                        {related.totalLessons || 0} bài học
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" />
                        {courseDuration(related.duration)}
                      </span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* ── Modal Xem học thử ── */}
      <Dialog open={Boolean(previewLesson)} onOpenChange={(open) => { if (!open) setPreviewLesson(null); }}>
        <DialogContent className="max-w-3xl p-4 sm:p-6">
          <DialogHeader>
            <DialogTitle className="text-base sm:text-lg pr-6">
              Học thử: {previewLesson?.title}
            </DialogTitle>
          </DialogHeader>
          {previewLesson?.youtubeVideoId && (
            <div className="space-y-3">
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
                <iframe
                  src={`https://www.youtube.com/embed/${encodeURIComponent(previewLesson.youtubeVideoId)}?autoplay=1`}
                  title={previewLesson.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="h-full w-full border-0"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Đây là bài học thử miễn phí trước khi ghi danh.</span>
                <a
                  href={`https://www.youtube.com/watch?v=${encodeURIComponent(previewLesson.youtubeVideoId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                >
                  <span>Mở trên YouTube</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ── Mobile Sticky Bottom Enrollment Bar (dừng trên footer, không che footer) ── */}
      <div className="md:hidden sticky bottom-0 z-40 flex items-center justify-between gap-3 border-t border-border/90 bg-card/95 px-4 py-3 pb-safe shadow-xl backdrop-blur-md">
        <div className="min-w-0">
          <span className="text-sm font-bold text-foreground block leading-tight truncate">
            {isEnrolled ? 'Đã ghi danh' : pending ? 'Đang chờ duyệt' : course.isInternal ? 'Theo lớp' : admission.approval ? 'Cần duyệt' : 'Mở ghi danh'}
          </span>
        </div>

        {isOwner ? (
          <Link
            href={firstLessonId ? `/courses/${course.id}/learn?lessonId=${firstLessonId}&preview=true` : `/courses/${course.id}/manage`}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 active:scale-95 text-white text-xs font-bold py-2.5 px-4 rounded-lg transition shrink-0"
          >
            <Eye className="w-4 h-4" />
            <span>{firstLessonId ? 'Xem trước' : 'Soạn bài'}</span>
          </Link>
        ) : isAdmin ? (
          <Link
            href={`/courses/${course.id}/manage`}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 active:scale-95 text-white text-xs font-bold py-2.5 px-4 rounded-lg transition shrink-0"
          >
            <BookOpen className="w-4 h-4" />
            <span>Kiểm duyệt</span>
          </Link>
        ) : isEnrolled ? (
          <Link
            href={learnHref}
            onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true); }}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 active:scale-95 text-white text-xs font-bold py-2.5 px-5 rounded-lg transition shrink-0"
          >
            <PlayCircle className="w-4 h-4" />
            <span>Tiếp tục học</span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={pending ? () => document.getElementById('enrollment')?.scrollIntoView({ block: 'start' }) : handleEnrollAndLearn}
            disabled={enrolling}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 active:scale-95 text-white text-xs font-bold py-2.5 px-5 rounded-lg transition shrink-0"
          >
            <PlayCircle className="w-4 h-4" />
            <span>
              {enrolling
                ? 'Đang ghi danh...'
                : !currentUser
                  ? 'Đăng nhập để học'
                  : pending
                    ? 'Xem yêu cầu'
                    : admission.approval
                      ? 'Gửi yêu cầu'
                      : 'Đăng ký học'}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}
