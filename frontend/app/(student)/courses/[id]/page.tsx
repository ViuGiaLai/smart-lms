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
  BookOpen,
  Clock,
  Users,
  PlayCircle,
  CheckCircle,
  Sparkles,
  Award,
  ShieldCheck,
  ChevronRight,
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
import type { CourseReviewItem, CourseReviewsPayload } from '@/types';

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
                : 'fill-transparent text-slate-300'
            }`}
          />
        </button>
      ))}
    </div>
  );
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
  const [relatedCourses, setRelatedCourses] = useState<Pick<CourseDetail, 'id' | 'title'>[]>([]);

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
        const related = (response.data?.data ?? []) as Pick<CourseDetail, 'id' | 'title'>[];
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
    return <main className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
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
    </main>
  }

  const firstLessonId = course.lessons?.[0]?.id
  const previewCount = course.lessons?.filter(l=>l.isFree&&l.youtubeVideoId).length ?? 0
  const requiredCount = course.lessons?.filter(l=>l.required).length ?? 0

  const reviewSummary = reviewsData?.summary;
  const reviewAverage = reviewSummary?.totalReviews
    ? reviewSummary.averageRating
    : course.rating || 0;
  const reviewTotal = reviewSummary?.totalReviews ?? course.totalReviews ?? 0;
  const reviewItems = reviewsData?.items ?? [];
  const myReview = reviewsData?.myReview ?? null;

  return (
    <div className="min-h-screen bg-background font-sans pb-36 md:pb-16">
      {/* ── Breadcrumb Header ── */}
      <div className="pt-5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6 flex items-center gap-2 text-xs text-muted-foreground">
          <button
            onClick={() => {
              if (typeof window !== 'undefined' && window.history.length > 1) {
                router.back();
              } else {
                router.push('/courses');
              }
            }}
            className="inline-flex items-center gap-1 text-secondary-foreground hover:text-brand-600 dark:hover:text-brand-300 font-bold transition mr-1 bg-background hover:bg-brand-50 dark:hover:bg-brand-950/60 border border-border px-2.5 py-1 rounded-lg"
            title="Quay lại trang trước đó"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại</span>
          </button>

        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6 py-5 space-y-5">
            {/* Banner chính */}
            <div className="studio-title course-intro space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-ai-50 dark:bg-ai-950/60 text-ai-700 dark:text-ai-300 border border-ai-200 dark:border-ai-800">
                  <Sparkles className="w-3.5 h-3.5 text-brand-600 dark:text-brand-300" /> Gia sư AI
                </span>
                <span className="text-xs font-medium px-2.5 py-1 rounded-full bg-muted text-secondary-foreground">
                  {(typeof course.category === 'object' ? course.category?.name : course.category) || 'Chưa phân loại'}
                </span>
              </div>

              <h1 className="text-xl sm:text-2xl font-semibold text-foreground leading-tight">
                {course.title}
              </h1>

              <p className="text-secondary-foreground text-xs sm:text-sm leading-relaxed">
                {course.description}
              </p>

              {/* Meta stats */}
              <div className="course-facts flex flex-wrap items-center gap-4 sm:gap-6 pt-3 text-xs text-secondary-foreground font-medium border-t border-border">
                <div className="flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-muted-foreground" />
                  <span>{course.totalStudents?.toLocaleString()} học viên</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-muted-foreground" />
                  <span>{course.duration}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-muted-foreground" />
                  <span>{course.lessons?.length || course.totalLessons} bài học</span>
                </div>
                {course.rating ? (
                  <div className="flex items-center gap-1.5 text-amber-600 dark:text-amber-300 font-bold">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    <span>{course.rating.toFixed(1)} / 5.0</span>
                    {course.totalReviews ? (
                      <span className="text-muted-foreground font-medium">({course.totalReviews})</span>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 text-muted-foreground">
                    <Star className="w-4 h-4 text-slate-300" />
                    <span>Chưa có đánh giá</span>
                  </div>
                )}
              </div>

              {/* Giảng viên */}
              <div className="flex items-center gap-3 pt-2">
                <UserAvatar user={{ id: String(course.instructor?.id ?? ''), fullName: course.instructor?.fullName,
                  avatarUrl: course.instructor?.avatarUrl }} />
                <div>
                  <p className="text-xs text-muted-foreground">Giảng viên phụ trách</p>
                  <p className="text-xs sm:text-sm font-bold text-foreground">
                    {course.instructor?.publicProfile && course.instructor.id
                      ? <Link className="underline underline-offset-2" href={`/instructors/${course.instructor.id}`}>{course.instructor.fullName}</Link>
                      : course.instructor?.fullName || 'Chưa cập nhật'}
                  </p>
                  {course.instructor?.id && <Link
                    className="text-sm font-medium text-primary underline underline-offset-2"
                    href={isOwner ? '/instructor/courses' : `/courses?instructor_id=${course.instructor.id}`}>
                    {isOwner ? 'Khóa học tôi phụ trách' : 'Xem các khóa của giảng viên'}
                  </Link>}
                </div>
              </div>
            </div>
        <nav className="course-nav flex flex-wrap items-center gap-3 text-sm font-semibold">
          {live && <Link className="mr-auto" href={learnHref} onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true) }}><PlayCircle className="mr-2 inline h-4 w-4"/>{live.title} · {videoTime(live.position)}</Link>}
          <a href="#syllabus">Chương trình học</a>
          <a href="#enrollment">Ghi danh</a>
          <a href="#reviews">Đánh giá</a>
        </nav>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          {/* Cột chính: Thông tin khóa học & Đề cương */}
          <div className="lg:col-span-2 space-y-6">


            {/* Mục tiêu học tập & Yêu cầu tiên quyết (dữ liệu giảng viên nhập trong DB) */}
            {((course.outcomes?.length ?? 0) > 0 || (course.prerequisites?.length ?? 0) > 0 || course.targetAudience) && (
              <div className="bg-card rounded-lg p-4 sm:p-5 border border-border/90 shadow-sm space-y-4">
                {(course.outcomes?.length ?? 0) > 0 && (
                  <>
                    <h2 className="text-base font-semibold text-foreground uppercase tracking-wider">
                      Bạn sẽ đạt được gì sau khóa học?
                    </h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-secondary-foreground">
                      {(course.outcomes ?? []).map((item, idx) => (
                        <div key={idx} className="flex items-start gap-2.5">
                          <CheckCircle className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                          <span>{item}</span>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                {(course.prerequisites?.length ?? 0) > 0 && (
                  <div className="pt-4 border-t border-border space-y-2">
                    <h3 className="text-base font-semibold text-foreground uppercase tracking-wider">
                      Yêu cầu tiên quyết
                    </h3>
                    <ul className="list-disc pl-5 text-xs text-secondary-foreground space-y-1">
                      {(course.prerequisites ?? []).map((item, idx) => (
                        <li key={idx}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {course.targetAudience && (
                  <div className="space-y-2">
                    <h3 className="text-base font-semibold">Khóa học phù hợp với ai?</h3>
                    <p className="text-sm text-muted-foreground">{course.targetAudience}</p>
                  </div>
                )}
              </div>
            )}

            {/* Giáo trình bài giảng (Curriculum) */}
            <div id="syllabus" className="scroll-mt-20 bg-card rounded-lg p-4 sm:p-5 border border-border/90 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-foreground uppercase tracking-wider">
                    Giáo trình bài học ({course.lessons?.length || 0} bài)
                  </h2>
                  <p className="text-sm text-muted-foreground">{!course.lessons?.length ? 'Chưa có bài giảng.' : previewCount ? 'Bài có nhãn Học thử mở được trước khi ghi danh.' : 'Nội dung đầy đủ dành cho học viên đã ghi danh.'}</p>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                {course.lessons?.map((lesson, idx) => (
                  <React.Fragment key={lesson.id}>
                  {Boolean(course.sections?.length) && (idx === 0 || course.lessons?.[idx - 1]?.section_id !== lesson.section_id) && (
                    <h3 className="px-1 pt-3 text-sm font-semibold text-foreground">
                      {course.sections?.find((section) => section.id === lesson.section_id)?.title ?? 'Bài học khác'}
                    </h3>
                  )}
                  <div
                    className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 sm:p-4 rounded-lg border border-border/80 hover:border-brand-300 hover:bg-brand-50/20 dark:hover:bg-brand-950/60 transition group gap-3"
                  >
                    <div className="flex items-start sm:items-center gap-3">
                      <span className="w-8 h-8 rounded-lg bg-muted text-secondary-foreground font-bold text-xs flex items-center justify-center group-hover:bg-brand-600 group-hover:text-white transition shrink-0">
                        {idx + 1}
                      </span>
                      <div>
                        <h3 className="text-xs sm:text-sm font-semibold text-foreground leading-snug">
                          {lesson.title}
                        </h3>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground mt-0.5">
                          <span className="flex items-center gap-1">
                            <Clock className="w-3 h-3 text-muted-foreground" />
                            {Number(lesson.duration) > 0 ? videoTime(Number(lesson.duration)) : courseDuration(lesson.duration ?? lesson.durationText)}
                          </span>
                          <span>•</span>
                          <span className="text-brand-600 dark:text-brand-300 font-medium">Hỗ trợ AI Tutor</span>
                        </div>
                      </div>
                    </div>

                    {isEnrolled || isOwner || isAdmin ? (
                      <Link
                        href={`/courses/${course.id}/learn?lessonId=${lesson.id}`}
                        onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true) }}
                        className="self-end sm:self-center inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/60 group-hover:bg-brand-600 text-brand-700 dark:text-brand-300 group-hover:text-white text-xs font-bold transition shadow-sm"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        Học bài
                      </Link>
                    ) : lesson.isFree && lesson.youtubeVideoId ? (
                      <a href={`https://www.youtube.com/watch?v=${encodeURIComponent(lesson.youtubeVideoId)}`} target="_blank" rel="noopener noreferrer" className="self-start rounded-md border border-border px-3 py-2 text-sm font-semibold text-primary sm:self-center">Học thử</a>
                    ) : (
                      <span className="self-start text-sm text-muted-foreground sm:self-center">Cần ghi danh</span>
                    )}
                  </div>
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>

          {/* Cột bên phải: Thẻ hành động tham gia khóa học (Sticky Card) */}
          <div id="enrollment" className="scroll-mt-20 space-y-5 lg:sticky lg:top-20">
            <div className="bg-card rounded-lg p-6 border border-border/90 shadow-md space-y-5 overflow-hidden">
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
                <div className="absolute inset-0 bg-slate-900/30 flex items-center justify-center">
                  <div className="w-12 h-12 rounded-full bg-white/90 text-brand-600 dark:text-brand-300 flex items-center justify-center shadow-lg group-hover:scale-110 transition-transform">
                    <PlayCircle className="w-6 h-6" />
                  </div>
                </div>
              </div>

              <div className="flex items-baseline justify-between border-b border-border pb-4">
                <div>
                  <span className="text-2xl font-semibold text-foreground">
                    {isEnrolled ? 'Đã ghi danh' : pending ? 'Đang chờ duyệt' : course.isInternal ? 'Theo lớp' : admission.approval ? 'Cần giảng viên duyệt' : 'Mở ghi danh'}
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
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold py-3.5 rounded-lg shadow-md shadow-brand-100 transition"
                  >
                    <Eye className="w-4 h-4" /> Xem trước bài giảng
                  </Link>}
                  <Link
                    href={`/courses/${course.id}/manage`}
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold py-3 rounded-lg transition"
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
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold py-3.5 rounded-lg shadow-md shadow-brand-100 transition"
                  >
                    <Eye className="w-4 h-4" /> Xem bài giảng (Chế độ Kiểm duyệt)
                  </Link>}
                  <Link
                    href={`/courses/${course.id}/manage`}
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold py-3 rounded-lg transition"
                  >
                    <BookOpen className="w-4 h-4" /> Kiểm duyệt & Quản lý học liệu
                  </Link>
                </div>
              ) : isEnrolled ? (
                <Link
                  href={learnHref} onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true) }}
                  className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-bold py-3.5 rounded-lg shadow-md shadow-brand-100 transition"
                >
                  <PlayCircle className="w-5 h-5" /> {live ? "Trở lại bài học · "+videoTime(live.position) : "Tiếp tục học"}
                </Link>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleEnrollAndLearn}
                    disabled={enrolling || pending}
                    className="w-full flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-bold py-3.5 rounded-lg shadow-md shadow-brand-100 transition"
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

              {!!course.lessons?.length&&<div className="space-y-3 pt-2 text-sm text-secondary-foreground">
                <p className="font-semibold text-foreground">Nội dung khóa học</p>
                <div className="flex items-center gap-2"><BookOpen className="h-4 w-4 text-primary"/>
                  {course.lessons.length} bài học{requiredCount>0?' · '+requiredCount+' bắt buộc':''}
                </div>
                {previewCount>0&&<div className="flex items-center gap-2"><Eye className="h-4 w-4 text-primary"/>{previewCount} bài học thử</div>}
                {!!course.quizCount&&<div className="flex items-center gap-2"><Award className="h-4 w-4 text-primary"/>{course.quizCount} bài kiểm tra</div>}
              </div>}
            </div>

            {/* Thông tin bảo trợ học thuật */}
            <div className="bg-brand-50/70 dark:bg-brand-950/60 border border-brand-100 dark:border-brand-800 rounded-lg p-4 text-xs text-brand-900 dark:text-brand-300 space-y-1">
              <div className="flex items-center gap-1.5 font-bold">
                <ShieldCheck className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                <span>Thông tin về Gia sư AI</span>
              </div>
              <p className="text-xs text-brand-700/90 dark:text-brand-300 leading-relaxed">
                Sau khi ghi danh, bạn có thể hỏi Gia sư AI về nội dung bài học. Câu trả lời có nguồn khi trợ lý tìm được học liệu liên quan.
              </p>
            </div>
          </div>
        </div>

        {/* ── Đánh giá & nhận xét khóa học ── */}
        <section id="reviews" className="bg-card rounded-lg p-4 sm:p-5 border border-border/90 shadow-sm space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-border pb-5">
            <div>
              <h2 className="text-base font-semibold text-foreground uppercase tracking-wider flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-brand-600 dark:text-brand-300" />
                Đánh giá &amp; nhận xét
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Chia sẻ trải nghiệm học tập để giúp học viên khác chọn đúng khóa học.
                Chỉ học viên đã ghi danh mới có thể đánh giá.
              </p>
            </div>
            <div className="flex items-center gap-4 sm:text-right shrink-0">
              <div>
                <div className="flex items-baseline gap-1 sm:justify-end">
                  <span className="text-3xl font-semibold text-foreground">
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
                        <p className="text-xs text-secondary-foreground leading-relaxed whitespace-pre-line pl-11">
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
          <section className="space-y-3 rounded-xl border border-border bg-card p-5 sm:p-6" aria-labelledby="related-courses">
            <h2 id="related-courses" className="text-lg font-semibold">Khóa học cùng lĩnh vực</h2>
            <ul className="divide-y divide-border">
              {relatedCourses.map((related) => (
                <li key={related.id}>
                  <Link href={`/courses/${related.id}`} className="block py-3 text-sm font-medium text-primary hover:underline">{related.title}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      {/* ── Mobile Sticky Bottom Enrollment Bar ── */}
      <div className="md:hidden fixed inset-x-0 bottom-0 z-40 flex items-center justify-between gap-2 border-t border-border/90 bg-card/95 px-4 pt-2.5 pb-safe shadow-xl backdrop-blur-md">
        <div>
          <span className="text-base font-bold text-foreground block leading-tight">
            {isEnrolled ? 'Đã ghi danh' : pending ? 'Chờ duyệt' : course.isInternal ? 'Theo lớp' : admission.approval ? 'Cần duyệt' : 'Mở ghi danh'}
          </span>
        </div>

        {isOwner ? (
          <Link
            href={firstLessonId ? `/courses/${course.id}/learn?lessonId=${firstLessonId}&preview=true` : `/courses/${course.id}/manage`}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 active:scale-95 text-white text-xs font-bold py-2.5 px-4 rounded-lg transition"
          >
            <Eye className="w-4 h-4" />
            <span>{firstLessonId?'Xem trước':'Soạn bài'}</span>
          </Link>
        ) : isAdmin ? (
          <Link
            href={`/courses/${course.id}/manage`}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 active:scale-95 text-white text-xs font-bold py-2.5 px-4 rounded-lg shadow-md shadow-slate-200 transition"
          >
            <BookOpen className="w-4 h-4" />
            <span>Kiểm duyệt</span>
          </Link>
        ) : isEnrolled ? (
          <Link
            href={learnHref} onPointerDown={() => { if (!live) prepareCourse(cache, course.id, true) }}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 active:scale-95 text-white text-xs font-bold py-2.5 px-5 rounded-lg transition"
          >
            <PlayCircle className="w-4 h-4" />
            <span>Tiếp tục học</span>
          </Link>
        ) : (
          <button
            type="button"
            onClick={pending ? () => document.getElementById('enrollment')?.scrollIntoView({block: 'start'}) : handleEnrollAndLearn}
            disabled={enrolling}
            className="inline-flex items-center gap-1.5 bg-brand-600 hover:bg-brand-700 disabled:opacity-60 active:scale-95 text-white text-xs font-bold py-2.5 px-5 rounded-lg transition"
          >
            <PlayCircle className="w-4 h-4" />
            <span>{enrolling ? 'Đang ghi danh...' : pending ? 'Xem yêu cầu' : admission.approval ? 'Gửi yêu cầu' : 'Đăng ký học'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
