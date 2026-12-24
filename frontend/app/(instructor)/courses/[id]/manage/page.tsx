'use client';

import { videoTime } from '@/lib/study-action'
import { VideoDuration } from '@/components/course/VideoDuration'
import { getYouTubeVideoId } from '@/lib/youtube-video'
import { quizSourceText, readQuizPreview, questionIssue } from '@/lib/quiz-preview'
import { FilePicker } from '@/components/ui/file-picker'
import { courseDuration } from '@/lib/course-duration'
import { lmsFetch } from '@/lib/session-request'
import { isAxiosError } from 'axios'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { courseKeys } from '@/lib/hooks/useCourse'
import { ActionFeedback, EditorDialog, Reveal } from '@/components/ui/workspace-action'
import { confirmAction, requestReason, showNotice } from '@/components/ui/action-dialog'
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import {
  ArrowLeft,
  PlusCircle,
  Video,
  FileText,
  Sparkles,
  Eye,
  Trash2,
  CheckCircle2,
  Clock,
  Upload,
  ExternalLink,
  BookOpen,
  Save,
  HelpCircle,
  Edit3,
  Wand2,
  Check,
  ChevronDown,
  ChevronRight,
  Layers,
} from 'lucide-react';
import api, { categoriesApi, coursesApi, educationLevelsApi, adminApi, youtubeApi } from '@/lib/api';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ErrorState } from '@/components/ui/empty-state';
import { CurriculumEditor, type CourseSection } from '@/components/course/CurriculumEditor';
import { CourseRules } from '@/components/course/CourseRules';
import { InternalEnrollment } from '@/components/course/InternalEnrollment';
import { AssignmentsPanel } from '@/components/course/AssignmentsPanel';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';

import { PublicationPanel, type Issue, type ReviewAction } from '@/components/course/PublicationPanel';

interface Publication {
  status: string;
  revision: string;
  reviewRequired: boolean;
  reviewNote: string | null;
  issues: Issue[];
  materials: Record<string, LessonMaterial[]>;
}

interface LessonItem {
  id: string | number;
  title: string;
  section_id?: number | null;
  order_index?: number;
  duration?: number;
  video_url?: string;
  transcript?: string;
  resources_url?: string;
  description?: string;
  youtubeVideoId?: string | null;
  subtitleStatus?: string;
  subtitleLanguage?: string | null;
  captionSource?: string;
  materials?: LessonMaterial[];
}

interface LessonMaterial {
  id: number;
  kind: 'document' | 'video';
  title: string;
  file_url?: string;
  mime_type?: string | null;
  size_bytes?: number | null;
  status?: 'queued' | 'processing' | 'ready' | 'failed';
  error_message?: string | null;
  can_retry?: boolean;
}

interface CatalogOption {
  id: number;
  name: string;
  children?: CatalogOption[];
}

function flattenCategories(items: CatalogOption[], parent = ''): CatalogOption[] {
  return items.flatMap((item) => {
    const name = parent ? `${parent} / ${item.name}` : item.name;
    return [{ id: item.id, name }, ...flattenCategories(item.children ?? [], name)];
  });
}

function courseError(detail: unknown, fallback: string): string {
  if (Array.isArray(detail)) return detail.map(item => item?.msg).filter(Boolean).join(' ') || fallback;
  if (typeof detail === 'string') return detail;
  if (detail && typeof detail === 'object' && 'errors' in detail && Array.isArray(detail.errors)) {
    return detail.errors.filter((error): error is string => typeof error === 'string').join(' ') || fallback;
  }
  return fallback;
}

type DocumentUploadState = 'idle' | 'uploading' | 'processing' | 'ready' | 'error';

interface QuizOptionItem {
  key: string;
  text: string;
}

interface GeneratedQuizQuestion {
  question_number: number;
  question_text: string;
  options: QuizOptionItem[];
  correct_option: string;
  explanation: string;
}

export default function CourseManagePage() {
  const { isAuthorized, user } = useRoleGuard(['instructor', 'admin']);
  const params = useParams();
  const search = useSearchParams();
  const assignmentId = Number(search.get('assignment')) || undefined;
  const submissionId = Number(search.get('submission')) || undefined;
  const courseId = String(params?.id ?? '');
  const admin = user?.role === 'admin';
  const back = admin ? '/admin-dashboard?tab=courses' : '/instructor/courses';
  const [loaded, setLoaded] = useState('');
  const [loadError, setLoadError] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [stale, setStale] = useState(false);
  const focusField = React.useRef<string>();

  const queryClient = useQueryClient();
  const [courseTitle, setCourseTitle] = useState('Đang tải thông tin khóa học...');
  const [courseDraft, setCourseDraft] = useState({ title: '', description: '', categoryId: '', levelId: '' });
  const [courseCategories, setCourseCategories] = useState<CatalogOption[]>([]);
  const [educationLevels, setEducationLevels] = useState<CatalogOption[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [editError, setEditError] = useState('');
  const [materialError, setMaterialError] = useState('');
  const originalDraft = React.useRef(courseDraft);
  const cancelCourseEdit = () => {
    if (isSavingCourse) return;
    setCourseDraft(originalDraft.current);
    setShowCourseEdit(false);
  };
  const [showCourseEdit, setShowCourseEdit] = useState(false);
  const [isSavingCourse, setIsSavingCourse] = useState(false);
  const [lessons, applyLessons] = useState<LessonItem[]>([]);
  const [sections, setSections] = useState<CourseSection[]>([]);
  const [fixedAdmission, setFixedAdmission] = useState(false)
  const [isInternal, setIsInternal] = useState(false);
  const [courseQuizzes, setCourseQuizzes] = useState<any[]>([]);
  const [courseStatus, setCourseStatus] = useState<string>('draft');
  const [editingLesson, setEditingLesson] = useState<LessonItem | null>(null);
  const [isSavingLesson, setIsSavingLesson] = useState(false);

  // Form thêm bài học mới
  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newDuration, setNewDuration] = useState('45');
  const [newTranscript, setNewTranscript] = useState('');
  const [newResourcesUrl, setNewResourcesUrl] = useState('');
  const [newVideoFile, setNewVideoFile] = useState<File | undefined>();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [documentFiles, setDocumentFiles] = useState<Record<string, File | undefined>>({});
  const [editingVideoFile, setEditingVideoFile] = useState<File | undefined>();
  const [documentStates, setDocumentStates] = useState<Record<string, DocumentUploadState>>({});
  const [documentMessages, setDocumentMessages] = useState<Record<string, string>>({});

  // AI Quiz Studio State
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [quizQuestions, setQuizQuestions] = useState<GeneratedQuizQuestion[]>([]);
  const [numQuizQuestions, setNumQuizQuestions] = useState(3);
  const [quizDifficulty, setQuizDifficulty] = useState('Medium');

  // Hàm trích xuất YouTube Embed URL an toàn
  const getYouTubeEmbedUrl = (url: string) => {
    const id = getYouTubeVideoId(url)
    return id ? 'https://www.youtube-nocookie.com/embed/' + id : ''
  };

  const publication = useQuery({
    queryKey: ['course-publication', user?.id, courseId],
    enabled: isAuthorized && !!courseId && !loadError,
    queryFn: async ({ signal }) => (await api.get<Publication>('/api/v1/courses/' + courseId + '/publication', {signal})).data,
    retry: false, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
    refetchInterval: query => Object.values(query.state.data?.materials ?? {}).some(items =>
      items.some(m => m.status === 'queued' || m.status === 'processing')) ? 4000 : false,
  });
  const report = publication.data;
  const refresh = () => { void publication.refetch(); };
  const setLessons = (change: React.SetStateAction<LessonItem[]>) => {
    applyLessons(change);
    refresh();
  };
  useEffect(() => {
    if (!report || loaded !== courseId) return;
    setCourseStatus(report.status);
    applyLessons(items => items.map(lesson => ({ ...lesson, materials: report.materials[lesson.id] ?? [] })));
  }, [report, loaded, courseId]);

  // The course editor and its publication report are only available to the owner and admins.
  useEffect(() => {
    let isMounted = true;
    if (!isAuthorized || !courseId) return;
    setLoaded('');
    setLoadError('');
    void Promise.all([categoriesApi.getTree(), educationLevelsApi.getAll()])
      .then(([categories, levels]) => {
        if (!isMounted) return;
        setCourseCategories(flattenCategories(categories.data?.data?.tree ?? []));
        setEducationLevels(levels.data?.data ?? []);
        setCatalogError(false);
      })
      .catch(() => {
        if (isMounted) setCatalogError(true);
      });
    const fetchCourse = async () => {
      try {
        const res = await coursesApi.getById(courseId);
        if (!res.data?.data) throw new Error();
        if (isMounted) {
          const c = res.data.data;
          if (!admin && String(user?.id) !== String(c.instructor?.id)) {
            setLoadError('Bạn không có quyền quản lý khóa học này.');
            return;
          }
          setCourseTitle(c.title || 'Khóa học');
          setCourseDraft({
            title: c.title || '',
            description: c.description || '',
            categoryId: c.categoryId == null ? '' : String(c.categoryId),
            levelId: c.educationLevelId == null ? '' : String(c.educationLevelId),
          });
          const mappedLessons = (c.lessons || []).map((lesson: any) => ({
            ...lesson,
            order_index: lesson.order_index ?? lesson.order,
            video_url: lesson.video_url ?? lesson.videoUrl ?? '',
            resources_url: lesson.resources_url ?? '',
            transcript: lesson.editorTranscript ?? lesson.transcript ?? '',
            captionSource: lesson.captionSource,
            youtubeVideoId: lesson.youtubeVideoId ?? getYouTubeVideoId(lesson.video_url || lesson.videoUrl),
            subtitleStatus: lesson.subtitleStatus ?? 'none',
            subtitleLanguage: lesson.subtitleLanguage ?? null,
          }));
          applyLessons(mappedLessons);
          setSections(c.sections ?? []);
          setFixedAdmission(Boolean(c.fixedAdmission))
          setIsInternal(c.isInternal === true);
          setCourseQuizzes(c.quizzes || []);
          setCourseStatus(c.status || 'draft');
          setLoaded(courseId);
        }
      } catch (err) {
        if (!isMounted) return;
        setLoadError(isAxiosError(err) && [403, 404].includes(err.response?.status ?? 0)
          ? 'Không tìm thấy khóa học hoặc bạn không có quyền quản lý.'
          : 'Chưa tải được khóa học. Hãy kiểm tra kết nối rồi thử lại.');
      }
    };
    void fetchCourse();
    return () => { isMounted = false; };
  }, [courseId, isAuthorized, user?.id, admin]);

  // AI Sinh bộ trắc nghiệm từ nội dung bài giảng (Xem trước trực tiếp từ Gemini mà không lưu đè DB)
  const handleAiGenerateQuiz = async () => {
    const topic = newTitle.trim() || courseTitle;
    setIsGeneratingQuiz(true);

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

      const res = await lmsFetch(`${apiUrl}/api/v1/ai-quiz-gen/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          topic: quizSourceText([topic, newDescription, newTranscript].filter(Boolean).join('\n')),
          course_id: parseInt(courseId, 10) || undefined,
          num_questions: numQuizQuestions,
          difficulty: quizDifficulty.toLowerCase(),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const mapped = readQuizPreview(data.questions)
        setQuizQuestions(mapped);
      } else {
        const errJson = await res.json().catch(() => null);
        await showNotice(errJson?.detail || 'Không thể tự động sinh câu hỏi qua AI service. Giảng viên có thể tự thêm câu hỏi hoặc thử lại.');
      }
    } catch (err: any) {
      await showNotice(err.message || 'Chưa tạo được đề. Hãy thử lại.');
    } finally {
      setIsGeneratingQuiz(false);
    }
  };

  const handleUpdateQuestionText = (index: number, text: string) => {
    setQuizQuestions((prev) =>
      prev.map((q, i) => (i === index ? { ...q, question_text: text } : q))
    );
  };

  const handleUpdateOptionText = (qIndex: number, optKey: string, text: string) => {
    setQuizQuestions((prev) =>
      prev.map((q, i) =>
        i === qIndex
          ? {
              ...q,
              options: q.options.map((opt) => (opt.key === optKey ? { ...opt, text } : opt)),
            }
          : q
      )
    );
  };

  const handleChangeCorrectOption = (qIndex: number, newCorrect: string) => {
    setQuizQuestions((prev) =>
      prev.map((q, i) => (i === qIndex ? { ...q, correct_option: newCorrect } : q))
    );
  };

  const handleRemoveQuestion = (index: number) => {
    setQuizQuestions((prev) =>
      prev.filter((_, i) => i !== index).map((q, i) => ({ ...q, question_number: i + 1 }))
    );
  };

  // Keep the server ID after a partial save. Retry only the unfinished steps.
  const [pendingLesson, setPendingLesson] = useState<LessonItem | null>(null);
  const [lessonError, setLessonError] = useState('');
  const resetLesson = () => {
    setPendingLesson(null);
    setShowAddForm(false);
    setNewTitle('');
    setNewDescription('');
    setNewDuration('45');
    setNewVideoUrl('');
    setNewTranscript('');
    setNewResourcesUrl('');
    setDocumentFiles(prev => ({ ...prev, new: undefined }));
    setNewVideoFile(undefined);
    setQuizQuestions([]);
    setLessonError('');
  };
  const cancelLesson = async () => {
    if (isSubmitting || isGeneratingQuiz) return;
    if (pendingLesson) {
      if (!await confirmAction('Bài học đã được lưu. Bỏ các tệp hoặc câu hỏi chưa lưu và đóng biểu mẫu?')) return;
    } else if ((newTitle || newDescription || newVideoFile || documentFiles.new || newVideoUrl || newResourcesUrl || newTranscript || quizQuestions.length)
      && !await confirmAction('Bỏ nội dung bài học đang soạn?')) return;
    resetLesson();
  };
  const handleCreateLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting || isGeneratingQuiz) return;
    if (!newTitle.trim()) { setLessonError('Hãy nhập tiêu đề bài học.'); return; }
    if (!pendingLesson && courseStatus === 'published' && ![newDescription, newVideoUrl, newResourcesUrl, newTranscript].some(value => value.trim())) {
      setLessonError('Hãy nhập nội dung hoặc đường dẫn để học viên có thể học ngay cả khi tệp còn đang tải.');
      document.getElementById('new-lesson-body')?.focus();
      return;
    }
    for (let index = 0; index < quizQuestions.length; index++) {
      const question = quizQuestions[index]
      const issue = questionIssue(question)
      if (issue) {
        setLessonError('Câu ' + (index+1) + ' · ' + issue.message)
        return
      }
    }
    setIsSubmitting(true);
    setLessonError('');
    setSuccessMessage('');
    let lesson = pendingLesson;
    let step = 'bài học';
    try {
      if (!lesson) {
        const { data } = await api.post<LessonItem>(`/api/v1/courses/${courseId}/lessons`, {
          title: newTitle.trim(),
          description: newDescription.trim() || undefined,
          order_index: Math.max(0, ...lessons.map(row => row.order_index ?? 0)) + 1,
          duration: newVideoId ? 0 : Number(newDuration) * 60,
          video_url: newVideoUrl.trim() || undefined,
          transcript: newTranscript.trim() || undefined,
          resources_url: newResourcesUrl.trim() || undefined,
        });
        if (!data?.id) throw new Error('Chưa nhận được mã bài học. Hãy tải lại danh sách trước khi thử lại.');
        const added = {...data, youtubeVideoId:getYouTubeVideoId(data.video_url)}
        lesson = added;
        setPendingLesson(added);
        setLessons(prev => [...prev, added]);
      }
      if (documentFiles.new) {
        step = 'tài liệu';
        const failure = await uploadDocument(lesson.id, documentFiles.new);
        if (failure) throw new Error(failure);
        setDocumentFiles(prev => ({ ...prev, new: undefined }));
      }
      if (newVideoFile) {
        step = 'video';
        const failure = await uploadVideo(lesson.id, newVideoFile, newTranscript.trim());
        if (failure) throw new Error(failure);
        setNewVideoFile(undefined);
      }
      if (quizQuestions.length) {
        step = 'bài kiểm tra';
        const { data } = await api.post(`/api/v1/courses/${courseId}/quizzes`, {
          lesson_id: Number(lesson.id),
          title: ('Trắc nghiệm ôn tập · ' + lesson.title).slice(0, 512),
          description: 'Ôn tập bài ' + lesson.title,
          time_limit: 600,
          pass_score: 0.6,
          questions: quizQuestions.map((q, idx) => ({
            question_text: q.question_text,
            options: q.options,
            correct_answer: q.correct_option,
            explanation: q.explanation,
            order_index: idx + 1,
          })),
        });
        setCourseQuizzes(prev => [...prev, data]);
      }
      resetLesson();
      setSuccessMessage(quizQuestions.length ? 'Đã lưu bài học và bài kiểm tra.' : 'Đã lưu bài học.');
    } catch (error) {
      const detail = isAxiosError(error) ? courseError(error.response?.data?.detail, 'Vui lòng thử lại.') :
        error instanceof Error ? error.message : 'Vui lòng thử lại.';
      setLessonError((lesson ? 'Đã lưu bài học. ' : '') + 'Chưa lưu được ' + step + '. ' + detail);
    } finally {
      setIsSubmitting(false);
      if (lesson) void queryClient.invalidateQueries({ queryKey: courseKeys.all });
    }
  };

  const uploadDocument = async (lessonId: string | number, file: File) => {
    const key = String(lessonId);
    setDocumentStates((prev) => ({ ...prev, [key]: 'uploading' }));
    setDocumentMessages((prev) => ({ ...prev, [key]: `Đang tải ${file.name}...` }));

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const formData = new FormData();
      formData.append('file', file);
      const response = await lmsFetch(
        `${apiUrl}/api/v1/courses/${courseId}/lessons/${lessonId}/documents/upload`,
        {
          method: 'POST',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          body: formData,
        },
      );
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.detail || 'Không thể xử lý tài liệu');
      }

      setDocumentStates((prev) => ({ ...prev, [key]: 'ready' }));
      if (data?.material) {
        setLessons((items) => items.map((lesson) => String(lesson.id) === key
          ? { ...lesson, materials: [...(lesson.materials || []), data.material] }
          : lesson));
      }
      setDocumentMessages((prev) => ({
        ...prev,
        [key]: `${file.name} đã được tải lên.`,
      }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Lỗi không xác định khi upload tài liệu';
      setDocumentStates((prev) => ({ ...prev, [key]: 'error' }));
      setDocumentMessages((prev) => ({ ...prev, [key]: message }));
      return message;
    }
  };

  const uploadVideo = async (lessonId: string | number, file: File, transcript = '') => {
    const key = String(lessonId);
    setDocumentStates((prev) => ({ ...prev, [key]: 'uploading' }));
    setDocumentMessages((prev) => ({ ...prev, [key]: `Đang tải video ${file.name}...` }));
    try {
      const token = localStorage.getItem('accessToken');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const formData = new FormData();
      formData.append('file', file);
      if (transcript) formData.append('transcript', transcript);
      const response = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}/lessons/${lessonId}/documents/video`, {
        method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: formData,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.detail || 'Không thể tải video');
      setLessons((items) => items.map((lesson) => String(lesson.id) === key
        ? { ...lesson, transcript, video_url: data.video_url || lesson.video_url, youtubeVideoId: null, subtitleStatus: 'none', materials: [...(lesson.materials || []), data.material].filter(Boolean) }
        : lesson));
      setDocumentStates((prev) => ({ ...prev, [key]: 'ready' }));
      setDocumentMessages((prev) => ({ ...prev, [key]: `Đã tải video ${file.name}.` }));
    } catch (error) {
      setDocumentStates((prev) => ({ ...prev, [key]: 'error' }));
      const message = error instanceof Error ? error.message : 'Không thể tải video';
      setDocumentMessages((prev) => ({ ...prev, [key]: message }));
      return message;
    }
  };

  const deleteMaterial = async (lessonId: string | number, materialId: number) => {
    const token = localStorage.getItem('accessToken');
    const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
    if (!await confirmAction('Xóa tệp này khỏi bài học?')) return;
    setMaterialError('');
    const response = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}/lessons/${lessonId}/documents/${materialId}`, {
      method: 'DELETE', headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(courseError(body?.detail, 'Không thể xóa học liệu.'));
    }
    const removed = lessons.find(item => String(item.id) === String(lessonId))?.materials?.find(item => item.id === materialId);
    const updated = removed?.kind === 'video'
      ? await api.get<LessonItem>('/api/v1/courses/' + courseId + '/lessons/' + lessonId).catch(() => null) : null;
    setLessons((items) => items.map((lesson) => String(lesson.id) === String(lessonId)
      ? { ...lesson, ...(updated ? {video_url: updated.data.video_url ?? ''} : {}), materials: (lesson.materials || []).filter((material) => material.id !== materialId) }
      : lesson));
  };

  const decide = async (action: ReviewAction) => {
    if (deciding || !report || stale || publication.isFetching) return;
    const verb = {
      send: report.reviewRequired ? 'Gửi duyệt' : 'Xuất bản',
      withdraw: 'Rút yêu cầu duyệt', return: 'Yêu cầu chỉnh sửa',
      approve: 'Duyệt và xuất bản', restore: 'Đưa về bản nháp',
    }[action];
    const note = action === 'return' ? (await requestReason('Giảng viên cần sửa gì trước khi gửi lại?'))?.trim() : undefined;
    if (note && note.length > 2000) { setPublishError('Góp ý không được dài quá 2.000 ký tự.'); return; }
    if (action === 'return' ? !note : !await confirmAction(verb + ' khóa học “' + courseTitle + '”?')) return;
    setDeciding(true);
    setPublishError('');
    setSuccessMessage('');
    const params = {expected_revision: report.revision};
    try {
      if (admin) {
        await adminApi.changeCourseStatus(courseId, action === 'approve' || action === 'send' ? 'published' : 'draft', note, report.revision);
      } else {
        const path = action === 'withdraw' ? 'withdraw-review' : action === 'restore' ? 'restore-draft' : 'publish';
        await api.patch('/api/v1/courses/' + courseId + '/' + path, null, {params});
      }
      void queryClient.invalidateQueries({queryKey: courseKeys.all});
      void queryClient.invalidateQueries({queryKey: ['instructor-dashboard-courses']});
      void queryClient.invalidateQueries({queryKey: ['instructor-dashboard-stats']});
      await publication.refetch();
      setSuccessMessage(action === 'return' ? 'Đã gửi góp ý cho giảng viên.' : 'Đã cập nhật trạng thái khóa học.');
    } catch (err) {
      const conflict = isAxiosError(err) && err.response?.status === 409;
      setStale(conflict);
      if (!conflict) refresh();
      setPublishError(courseError(isAxiosError(err) && err.response?.data?.detail, 'Không thể cập nhật trạng thái khóa học.'));
    } finally {
      setDeciding(false);
    }
  };

  const editDetails = (field?: string) => {
    originalDraft.current = courseDraft;
    focusField.current = field;
    setSuccessMessage('');
    setEditError('');
    setShowCourseEdit(true);
  };

  const addLesson = () => {
    if (showAddForm) document.getElementById('lesson-editor')?.scrollIntoView({block: 'start'});
    else setShowAddForm(true);
  };

  const resolveIssue = (issue: Issue) => {
    if (issue.target === 'rules') {
      if (location.hash === '#completion-rules') window.dispatchEvent(new HashChangeEvent('hashchange'));
      else location.hash = 'completion-rules';
      return;
    }
    if (issue.target === 'newLesson') return addLesson();
    if (!issue.lessonId) return editDetails(issue.target);
    const lesson = lessons.find(item => String(item.id) === issue.lessonId);
    if (!lesson) {
      setPublishError('Danh sách bài học đã thay đổi. Hãy tải lại trang.');
      setStale(true);
    } else if (issue.target === 'lesson') {
      setEditingLesson({...lesson});
    } else {
      const row = document.getElementById('material-' + lesson.id);
      row?.focus({preventScroll:true});
      row?.scrollIntoView({block:'center'});
    }
  };

  const retryMaterial = async (lessonId: LessonItem['id'], materialId: number) => {
    setMaterialError('');
    try {
      const token = localStorage.getItem('accessToken');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}/lessons/${lessonId}/documents/${materialId}/retry`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      const material = await response.json();
      if (!response.ok) throw new Error(courseError(material?.detail, 'Không thể thử xử lý lại học liệu.'));
      setLessons((items) => items.map((lesson) => lesson.id === lessonId
        ? { ...lesson, materials: lesson.materials?.map((item) => item.id === materialId ? material : item) }
        : lesson));
    } catch (error) {
      setMaterialError(error instanceof Error ? error.message : 'Không thể thử xử lý lại học liệu.');
    }
  };

  const saveCourseEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSavingCourse) return;
    if (!courseDraft.title.trim()) { setEditError('Vui lòng nhập tên khóa học.'); return; }
    setIsSavingCourse(true);
    setEditError('');
    try {
      const token = localStorage.getItem('accessToken');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const catalog = {
        ...(courseCategories.some((item) => String(item.id) === courseDraft.categoryId) && { category_id: Number(courseDraft.categoryId) }),
        ...(educationLevels.some((item) => String(item.id) === courseDraft.levelId) && { education_level_id: Number(courseDraft.levelId) }),
      };
      const response = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ title: courseDraft.title.trim(), description: courseDraft.description.trim() || null, ...catalog }),
      });
      const updated = await response.json().catch(() => null);
      if (!response.ok) throw new Error(courseError(updated?.detail, 'Không thể cập nhật khóa học.'));
      refresh();
      setCourseTitle(updated.title || courseDraft.title.trim());
      setCourseDraft((draft) => ({
        ...draft,
        title: updated.title || draft.title,
        description: updated.description ?? draft.description,
        categoryId: updated.category_id == null ? '' : String(updated.category_id),
        levelId: updated.education_level_id == null ? '' : String(updated.education_level_id),
      }));
      setShowCourseEdit(false);
      void queryClient.invalidateQueries({ queryKey: courseKeys.all });
      setSuccessMessage('Đã cập nhật thông tin khóa học.');
    } catch (error) { setEditError(error instanceof Error ? error.message : 'Không thể cập nhật khóa học.'); }
    finally { setIsSavingCourse(false); }
  };

  const saveLessonEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingLesson || isSavingLesson) return;
    if (!editingLesson.title.trim()) { await showNotice('Vui lòng nhập tên bài học.'); return; }
    const originalVideo = lessons.find((lesson) => String(lesson.id) === String(editingLesson.id))?.video_url;
    const changedVideo = (editingLesson.video_url || '').trim() !== (originalVideo || '').trim();
    setIsSavingLesson(true);
    try {
      const token = localStorage.getItem('accessToken');
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const response = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}/lessons/${editingLesson.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({
          title: editingLesson.title.trim(), description: editingLesson.description?.trim() || null,
          ...(changedVideo && { video_url: editingLesson.video_url?.trim() || null }), duration: Number(editingLesson.duration || 0),
          ...(editingLesson.transcript !== lessons.find(l=>l.id === editingLesson.id)?.transcript &&
            {transcript: editingLesson.transcript?.trim() || null}),
          ...(editingLesson.resources_url !== lessons.find(l=>l.id === editingLesson.id)?.resources_url &&
            {resources_url: editingLesson.resources_url?.trim() || null}),
        }),
      });
      const updated = await response.json().catch(() => null);
      if (!response.ok) throw new Error(courseError(updated?.detail, 'Không thể lưu thay đổi bài học.'));
      const videoId = updated.youtube_video_id ?? getYouTubeVideoId(updated.video_url);
      setLessons((items) => items.map((lesson) => String(lesson.id) === String(updated.id) ? { ...lesson, ...updated, video_url: updated.video_url || '', resources_url: updated.resources_url || '', transcript: updated.transcript || '', youtubeVideoId: videoId, subtitleStatus: updated.subtitle_status || 'none' } : lesson));
      if (editingVideoFile) {
        const previous = lessons.find(item => String(item.id) === String(updated.id));
        const replacement = editingLesson.transcript !== previous?.transcript ? editingLesson.transcript?.trim() : undefined;
        const failure = await uploadVideo(updated.id, editingVideoFile, replacement);
        if (failure) throw new Error('Đã lưu nội dung bài học. Chưa thay được video. ' + failure);
      }
      setEditingVideoFile(undefined);
      setEditingLesson(null);
      void queryClient.invalidateQueries({ queryKey: courseKeys.all });
      setSuccessMessage(changedVideo && videoId ? 'Đã cập nhật bài học. Hãy kiểm tra phụ đề video mới.' : 'Đã cập nhật bài học.');
    } catch (error) { await showNotice(error instanceof Error ? error.message : 'Không thể lưu thay đổi bài học'); }
    finally { setIsSavingLesson(false); }
  };

  const syncCaptions = async (lesson: LessonItem, file?: File) => {
    const key = String(lesson.id)
    if (documentStates[key] === 'processing') return
    if (file && lesson.transcript?.trim() && !await confirmAction('Thay phụ đề hiện tại bằng tệp mới?')) return
    const body = new FormData()
    if (file) {
      body.append('file', file)
      body.append('language', file.name.match(/\.([a-z]{2,3})\.(?:srt|vtt)$/i)?.[1] || 'und')
    }
    setDocumentStates(items => ({...items,[key]:'processing'}))
    setDocumentMessages(items => ({...items,[key]:'Đang xử lý phụ đề…'}))
    try {
      const result = file ? await youtubeApi.uploadSubtitle(lesson.id, body)
        : lesson.transcript?.trim() ? await youtubeApi.reingestSubtitle(lesson.id)
        : await youtubeApi.fetchSubtitle(lesson.id)
      const {subtitle, transcript, ingested} = result.data.data
      setLessons(items => items.map(item => String(item.id) === key ? {...item,
        transcript: transcript || item.transcript, subtitleStatus: subtitle.status, subtitleLanguage: subtitle.language} : item))
      setDocumentStates(items => ({...items,[key]:ingested ? 'ready' : 'error'}))
      setDocumentMessages(items => ({...items,[key]:ingested ? 'Đã đồng bộ phụ đề với Gia sư AI.' : 'Đã lưu phụ đề. Chọn “Đồng bộ kho AI” để thử lại.'}))
      void queryClient.invalidateQueries({queryKey:courseKeys.all})
    } catch (error: any) {
      setDocumentStates((items) => ({ ...items, [key]: 'error' }));
      setDocumentMessages((items) => ({ ...items, [key]: error?.response?.data?.detail || 'Không thể lấy transcript từ YouTube.' }));
    }
  };

  const handleDeleteLesson = async (lessonId: string | number) => {
    const lesson = lessons.find(item => item.id === lessonId);
    if (!lesson || !await confirmAction('Xóa bài “' + lesson.title + '” khỏi khóa học? Thao tác này không thể hoàn tác.')) return;
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      const res = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}/lessons/${lessonId}`, {
        method: 'DELETE',
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      if (res.ok || res.status === 204) {
        setLessons((prev) => prev.filter((l) => l.id !== lessonId));
        setSuccessMessage('Đã xóa bài học.');
        void queryClient.invalidateQueries({ queryKey: courseKeys.all });
      } else {
        const errJson = await res.json().catch(() => null);
        await showNotice(errJson?.detail || 'Không thể xóa bài học.');
      }
    } catch (err: any) {
      await showNotice('Lỗi kết nối khi xóa bài học: ' + (err.message || 'Thử lại sau'));
    }
  };

  if (loadError || (!report && publication.isError)) {
    return <main className="mx-auto max-w-3xl space-y-4 p-5">
      <Link href={back} className="text-sm text-primary">← Quay lại</Link>
      <ErrorState message={loadError || 'Không thể kiểm tra quyền quản lý khóa học.'} actionLabel="Tải lại" onAction={() => location.reload()} />
    </main>;
  }
  if (!isAuthorized || !courseId || loaded !== courseId || !report) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-xs font-semibold text-muted-foreground">
        Đang tải khóa học…
      </div>
    );
  }

  if (assignmentId && !admin) {
    return <main className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-6 sm:py-6">
      <nav className="flex flex-wrap items-center justify-between gap-3 text-sm font-medium text-primary">
        <Link href={back} className="inline-flex items-center gap-1 hover:underline"><ArrowLeft size={16}/>{admin ? 'Kiểm duyệt khóa học' : 'Khóa học của tôi'}</Link>
        <Link href={`/courses/${courseId}/manage`} className="hover:underline">Quản lý khóa học</Link>
      </nav>
      <h1 className="break-words text-lg font-semibold sm:text-xl">{courseTitle}</h1>
      <AssignmentsPanel key={courseId} courseId={courseId} initialAssignmentId={assignmentId} focusSubmission={submissionId} teaching locked={courseStatus === 'in_review'} />
    </main>
  }

  const newVideoId = !newVideoFile && getYouTubeVideoId(newVideoUrl)
  const editVideoId = !editingVideoFile && getYouTubeVideoId(editingLesson?.video_url)
  const embedUrl = getYouTubeEmbedUrl(newVideoUrl);

  return (
    <div className="pb-32 md:pb-16 font-sans">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-6 py-5 space-y-4">
        {/* Navigation Breadcrumb */}
        <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href={back}
            className="inline-flex w-fit items-center gap-1.5 text-xs font-bold text-secondary-foreground hover:text-teal-600 dark:hover:text-teal-300 bg-card border border-border px-3 py-2 rounded-xl shadow-2xs transition"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {admin ? 'Kiểm duyệt khóa học' : 'Khóa học của tôi'}
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/quiz/bank"
              className="inline-flex min-h-10 items-center gap-1.5 text-xs font-bold text-secondary-foreground bg-card border border-border hover:bg-background hover:text-teal-600 dark:hover:text-teal-300 px-3.5 py-2 rounded-xl shadow-2xs transition"
            >
              <Layers className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" /> Ngân hàng đề thi
            </Link>

            {lessons.length > 0 && <Link target="_blank" rel="noopener"
              href={`/courses/${courseId}/learn?preview=true`}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-md border border-border bg-secondary px-3.5 py-2 text-xs font-bold text-primary transition hover:bg-accent"
            >
              <Eye className="w-3.5 h-3.5" /> Xem trước bài giảng
            </Link>}
          </div>
        </div>

        {/* Course Header Banner */}
        <div className="studio-title flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 px-2.5 py-0.5 rounded-full border border-teal-200 dark:border-teal-800">
                Khóa học #{courseId}
              </span>
              <span className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                courseStatus === 'published'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                  : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
              }`}>
                {({ published: 'Đã xuất bản', in_review: 'Chờ duyệt', archived: 'Đã lưu trữ' } as Record<string, string>)[courseStatus] || 'Bản nháp'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold text-foreground tracking-tight">
              {courseTitle}
            </h1>
            <p className="text-xs text-muted-foreground">
              {isInternal ? 'Nội bộ' : 'Công khai khi xuất bản'}{fixedAdmission ? ' · Cần duyệt ghi danh' : ''} · {lessons.length} bài học
            </p>
          </div>

          {courseStatus !== 'in_review' && <button onClick={() => editDetails()} className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-border bg-card px-4 py-3 text-xs font-bold text-primary transition hover:bg-accent md:w-auto shrink-0">
            <Edit3 className="w-4 h-4" /> Sửa thông tin khóa học
          </button>}
          {courseStatus !== 'in_review' && <button
            onClick={addLesson}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-5 py-3 text-xs font-bold text-primary-foreground transition hover:bg-primary/90 md:w-auto shrink-0"
          >
            <PlusCircle className="w-4 h-4" /> {showAddForm ? 'Tiếp tục soạn bài' : 'Soạn thảo bài học mới'}
          </button>}
        </div>

        <Dialog open={showCourseEdit} onOpenChange={open => { if (!open) cancelCourseEdit() }}>
          <DialogContent onOpenAutoFocus={event => {
            const input = focusField.current && document.getElementById('edit-' + focusField.current);
            if (input && !input.matches(':disabled')) { event.preventDefault(); input.focus(); }
          }} aria-busy={isSavingCourse} aria-describedby={undefined} onInteractOutside={e => e.preventDefault()}>
            <DialogTitle>Sửa thông tin khóa học</DialogTitle>
            <form onSubmit={saveCourseEdit} className="space-y-4">
              {editError && <ErrorState message={editError} />}
              {catalogError && <ErrorState message="Chưa tải được danh mục và cấp học. Bạn vẫn có thể sửa tên và mô tả." />}
              <label className="block text-xs font-bold text-foreground">Tên khóa học<input id="edit-title" required value={courseDraft.title} onChange={(e) => setCourseDraft({ ...courseDraft, title: e.target.value })} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" /></label>
              <label className="block text-xs font-bold text-foreground">Mô tả<textarea id="edit-description" value={courseDraft.description} onChange={(e) => setCourseDraft({ ...courseDraft, description: e.target.value })} className="mt-1 min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" /></label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-xs font-bold text-foreground">Lĩnh vực
                  <select
                    id="edit-categoryId" value={courseDraft.categoryId}
                    onChange={(e) => setCourseDraft({ ...courseDraft, categoryId: e.target.value })}
                    disabled={!courseCategories.length}
                    className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  >
                    <option value="" disabled>Chọn lĩnh vực</option>
                    {courseDraft.categoryId && !courseCategories.some((item) => String(item.id) === courseDraft.categoryId) && <option value={courseDraft.categoryId}>Danh mục hiện tại</option>}
                    {courseCategories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-bold text-foreground">Cấp độ
                  <select id="edit-levelId" value={courseDraft.levelId} disabled={!educationLevels.length} onChange={(e) => setCourseDraft({ ...courseDraft, levelId: e.target.value })} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                    <option value="" disabled>Chọn cấp học</option>
                    {courseDraft.levelId && !educationLevels.some((item) => String(item.id) === courseDraft.levelId) && <option value={courseDraft.levelId}>Cấp học hiện tại</option>}
                    {educationLevels.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end"><button type="button" disabled={isSavingCourse} onClick={cancelCourseEdit} className="w-full rounded-md border border-border px-4 py-2.5 text-xs font-bold text-foreground sm:w-auto">Hủy</button><button type="submit" disabled={isSavingCourse} className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground disabled:opacity-60 sm:w-auto"><Save className="w-3.5 h-3.5" />{isSavingCourse ? 'Đang lưu…' : 'Lưu thay đổi'}</button></div>
            </form>
          </DialogContent>
        </Dialog>

        {publishError && <ErrorState message={publishError} actionLabel={stale ? 'Tải lại' : undefined} onAction={() => location.reload()} />}
        {publication.isError ? <ErrorState message="Chưa kiểm tra được học liệu và trạng thái xuất bản." actionLabel="Thử lại" onAction={refresh} /> :
          <PublicationPanel status={courseStatus} admin={admin} note={report.reviewNote ?? ''} issues={report.issues}
            reviewRequired={report.reviewRequired} busy={deciding || stale} checking={publication.isFetching}
            composing={showAddForm || !!editingLesson || isSubmitting || Object.values(documentStates).includes('uploading')}
            refresh={refresh} resolve={resolveIssue} decide={decide} />}
        {materialError && <ActionFeedback error message={materialError} />}
        <nav className="sticky top-16 z-20 flex gap-2 overflow-x-auto rounded-xl border bg-card p-2 shadow-sm [&_a]:shrink-0 [&_a]:rounded-lg [&_a]:px-3 [&_a]:py-2 [&_a]:font-medium [&_a:hover]:bg-accent">
          <a href="#assignments">Bài tập</a>
          {courseStatus !== 'in_review' && <a href="#curriculum">Chương học</a>}
          <a href="#lessons">Bài giảng</a>
          <a href="#quizzes">Bài kiểm tra</a>
        </nav>
        <CourseRules onSaved={refresh} key={courseId} id={courseId} openAdmission={!isInternal && !fixedAdmission} locked={courseStatus === 'in_review'} lessonCount={lessons.length} />
        {isInternal && courseStatus === 'published' && <InternalEnrollment courseId={courseId} />}
        <AssignmentsPanel courseId={courseId} initialAssignmentId={assignmentId} focusSubmission={submissionId} teaching locked={courseStatus === 'in_review'} />
        {courseStatus !== 'in_review' && (
          <section id="curriculum" className="!scroll-mt-36">
          <CurriculumEditor courseId={courseId} sections={sections} lessons={lessons} onChange={(nextSections, placements) => {
            setSections(nextSections);
            if (!placements) refresh();
            if (!placements) return;
            setLessons((items) => {
              const byId = new Map(items.map((item) => [Number(item.id), item]));
              const ordered = placements.flatMap((group) => group.lessonIds.flatMap((id) => {
                const lesson = byId.get(id);
                byId.delete(id);
                return lesson ? [{ ...lesson, section_id: group.sectionId }] : [];
              }));
              return [...ordered, ...Array.from(byId.values())].map((lesson, index) => ({ ...lesson, order_index: index + 1 }));
            });
          }} />
          </section>
        )}

        {/* Success Alert */}
        {successMessage && <ActionFeedback message={successMessage} />}
        {lessonError && <ActionFeedback error message={lessonError} />}

        {/* Form thêm bài học tích hợp Video YouTube + Slide + AI Quiz Generator */}
        {showAddForm && courseStatus !== 'in_review' && (
          <Reveal focus className="bg-card rounded-3xl p-4 sm:p-5 border-2 border-teal-400 shadow-lg space-y-6 animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-border pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 flex items-center justify-center font-bold">
                  <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-300" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-foreground">
                    Soạn bài học
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Thêm bài đọc, video hoặc tài liệu cho học viên.
                  </p>
                </div>
              </div>
              <button
                disabled={isSubmitting || isGeneratingQuiz} onClick={cancelLesson}
                className="text-muted-foreground hover:text-secondary-foreground text-xs font-bold px-2 py-1"
              >
                Đóng ✕
              </button>
            </div>

            <form id="lesson-editor" onSubmit={handleCreateLesson} className="scroll-mt-36 space-y-5">
              {pendingLesson && <p className="text-sm">Bài học đã lưu. Chỉ các tệp và câu hỏi còn thiếu sẽ được gửi lại.</p>}
              <fieldset className="min-w-0 space-y-5" disabled={isSubmitting}>
              {/* 1. Tiêu đề & Thời lượng */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-bold text-secondary-foreground mb-1">
                    Tiêu đề bài học *
                  </label>
                  <input
                    type="text"
                    required
                    aria-label="Tiêu đề bài học" maxLength={512} readOnly={!!pendingLesson} value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder="Ví dụ về cách phân tích dữ liệu khảo sát"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                  <label htmlFor="new-lesson-body" className="mt-3 mb-1 block text-sm font-medium">Nội dung bài đọc</label>
                  <textarea id="new-lesson-body" rows={5} readOnly={!!pendingLesson} value={newDescription}
                    onChange={e => { setNewDescription(e.target.value); setLessonError(''); }}
                    placeholder="Viết nội dung, ví dụ hoặc hướng dẫn thực hành cho học viên…"
                    className="w-full rounded-lg border bg-background px-3 py-2 text-sm leading-relaxed" />
                  <p className="mt-1 text-xs text-muted-foreground">{courseStatus === 'published'
                    ? 'Bài sẽ hiện ngay khi lưu. Nếu chỉ tải tệp, hãy viết thêm hướng dẫn để học viên đọc trong lúc chờ.'
                    : 'Bạn có thể lưu bài đọc mà không cần video hay tài liệu đính kèm.'}</p>
                  <label className="block text-xs font-bold text-secondary-foreground mt-3 mb-1">
                    Tài liệu đính kèm
                  </label>
                  <FilePicker
                    aria-label="Đính kèm tài liệu bài học" selectedName={documentFiles.new?.name} key={documentFiles.new ? 'doc' : 'no-doc'} type="file"
                    accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        setDocumentFiles((prev) => ({ ...prev, new: file }));
                      }
                    }}
                    className="w-full text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-teal-50 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-teal-700"
                  />
                  {documentFiles.new && <p className="mt-1 break-all text-xs">{documentFiles.new.name} <button type="button" className="text-primary underline" onClick={() => setDocumentFiles(prev => ({ ...prev, new: undefined }))}>Bỏ tệp</button></p>}
                  <p className="text-xs text-muted-foreground mt-1">
                    Chọn một tệp PDF, DOCX hoặc PPTX. Tệp sẽ được tải lên khi lưu bài học.
                  </p>
                </div>

                {newVideoId ? <VideoDuration id={newVideoId}/> : <div>
                  <label className="block text-xs font-bold text-secondary-foreground mb-1">
                    Thời lượng ước tính (phút)
                  </label>
                  <input
                    type="number"
                    aria-label="Thời lượng ước tính (phút)" required min={1} step={1} readOnly={!!pendingLesson} value={newDuration}
                    onChange={(e) => setNewDuration(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-500"
                  />
                </div>}
              </div>

              {/* 2. Video chính: liên kết hoặc tệp tải lên */}
              <div className="bg-background/80 p-4 rounded-2xl border border-border space-y-3">
                <div className="flex flex-col items-start justify-between gap-1 sm:flex-row sm:items-center">
                  <label className="block text-xs font-bold text-foreground flex items-center gap-1.5">
                    <Video className="w-4 h-4 text-rose-600 dark:text-rose-300" />
                    Liên kết video YouTube hoặc MP4 có URL
                  </label>
                  <span className="text-xs text-muted-foreground font-medium">
                    Hỗ trợ link: https://www.youtube.com/watch?v=... hoặc https://youtu.be/...
                  </span>
                </div>

                <div className="flex gap-2">
                  <input
                    type="url"
                    readOnly={!!pendingLesson} value={newVideoUrl}
                    onChange={(e) => setNewVideoUrl(e.target.value)}
                    placeholder="Dán đường dẫn video YouTube (ví dụ: https://www.youtube.com/watch?v=...)"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 font-mono"
                  />
                </div>
                <div className="rounded-lg border border-border bg-card p-3">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-foreground"><Upload className="h-4 w-4 text-primary" /> Hoặc tải video MP4 / WEBM / MOV</label>
                  <FilePicker aria-label="Tải video bài học" selectedName={newVideoFile?.name} key={newVideoFile ? 'video' : 'no-video'} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" onChange={(e) => setNewVideoFile(e.target.files?.[0])} className="mt-2" />
                  <p className="mt-1 text-xs text-muted-foreground">Video tải lên sẽ là video chính của bài học và ưu tiên hơn liên kết URL.</p>
                  {newVideoFile && <p className="mt-1 text-xs font-semibold text-primary">Đã chọn: {newVideoFile.name} <button type="button" className="underline" onClick={() => setNewVideoFile(undefined)}>Bỏ video</button></p>}
                </div>

                {/* Trình phát Video Preview thu nhỏ */}
                {embedUrl && (
                  <div className="pt-2">
                    <p className="text-xs font-bold text-secondary-foreground mb-1.5 flex items-center gap-1">
                      <Eye className="w-3.5 h-3.5 text-primary" /> Xem trước video sẽ phát cho học viên:
                    </p>
                    <div className="w-full max-w-md aspect-video rounded-xl overflow-hidden border border-border shadow-sm bg-black">
                      <iframe
                        src={embedUrl}
                        title="Video Preview"
                        className="w-full h-full"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Học liệu và transcript */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-secondary-foreground mb-1 flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-teal-600 dark:text-teal-300" />
                    Liên kết học liệu ngoài (tùy chọn)
                  </label>
                  <input
                    type="url"
                    readOnly={!!pendingLesson} value={newResourcesUrl}
                    onChange={(e) => setNewResourcesUrl(e.target.value)}
                    placeholder="https://docs.google.com/…"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 font-mono"
                  />
                  <p className="text-xs text-emerald-600 dark:text-emerald-300 font-medium mt-1">
                    Tệp PDF/DOCX/PPTX tải lên ở phía trên được nạp vào AI. Có thể thêm nhiều tệp sau khi tạo bài học.
                  </p>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-secondary-foreground">
                      Phụ đề video (nếu có)
                    </label>
                  </div>
                  <textarea
                    rows={4}
                    aria-label="Phụ đề video" readOnly={!!pendingLesson} value={newTranscript}
                    onChange={(e) => setNewTranscript(e.target.value)}
                    placeholder="[00:00 - 05:00] Giới thiệu mục tiêu bài học&#10;[05:01 - 20:00] Trình bày lý thuyết trọng tâm&#10;[20:01 - 40:00] Hướng dẫn thực hành chi tiết"
                    className="w-full px-3.5 py-2 rounded-xl border border-border text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 font-mono leading-relaxed"
                  />
                </div>
              </div>

              {/* 4. Khối AI Tự Động Sinh Quiz & Teacher Review */}
              <div className="p-4 rounded-2xl bg-gradient-to-r from-teal-50/70 dark:from-teal-950/60 via-teal-50/50 dark:via-teal-950/60 to-card border border-teal-200 dark:border-teal-800 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-teal-950 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-500" />
                      AI tạo câu hỏi & Kiểm duyệt câu hỏi
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      AI dùng nội dung bài học để gợi ý câu hỏi. Kiểm tra và chỉnh sửa đáp án trước khi lưu.
                    </p>
                  </div>

                  <div className="flex w-full items-center gap-2 sm:w-auto">
                    <select
                      value={numQuizQuestions}
                      onChange={(e) => setNumQuizQuestions(parseInt(e.target.value, 10))}
                      className="px-2.5 py-1.5 text-xs rounded-xl border border-border bg-card font-semibold"
                    >
                      <option value={3}>3 câu hỏi</option>
                      <option value={5}>5 câu hỏi</option>
                    </select>

                    <button
                      type="button"
                      onClick={handleAiGenerateQuiz}
                      disabled={isGeneratingQuiz}
                      className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 bg-gradient-to-r from-teal-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:from-teal-700 hover:to-teal-700 disabled:opacity-50 sm:flex-none"
                    >
                      {isGeneratingQuiz ? (
                        <>
                          <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          <span>AI đang sinh đề...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                          <span>AI Sinh Bộ Đề Ôn Tập</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Danh sách câu hỏi AI sinh ra để Giảng viên duyệt & chỉnh sửa */}
                {quizQuestions.length > 0 && (
                  <div className="space-y-3 pt-2">
                    <p className="text-xs font-bold text-teal-900 dark:text-teal-300">
                      Danh sách câu hỏi ôn tập của bài ({quizQuestions.length} câu) - Click để sửa hoặc đổi đáp án đúng:
                    </p>

                    {quizQuestions.map((q, qIdx) => (
                      <div
                        key={qIdx}
                        className="p-4 rounded-xl bg-card border border-border shadow-2xs space-y-3"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <span className="text-xs font-black text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-lg shrink-0 mt-1">
                            Câu #{q.question_number}
                          </span>
                          <input
                            type="text"
                            value={q.question_text}
                            onChange={(e) => handleUpdateQuestionText(qIdx, e.target.value)}
                            className="w-full text-xs font-bold text-foreground border-b border-dashed border-border focus:border-teal-500 focus:outline-none pb-0.5"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveQuestion(qIdx)}
                            className="text-muted-foreground hover:text-red-500 text-xs p-1"
                            title="Xóa câu này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* 4 Lựa chọn A, B, C, D */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                          {q.options.map((opt) => {
                            const isCorrect = q.correct_option === opt.key;
                            return (
                              <div
                                key={opt.key}
                                onClick={() => handleChangeCorrectOption(qIdx, opt.key)}
                                className={`p-2.5 rounded-xl border flex items-center gap-2 cursor-pointer transition ${
                                  isCorrect
                                    ? 'bg-emerald-50/80 dark:bg-emerald-950/60 border-emerald-400 text-emerald-950 font-bold'
                                    : 'bg-background border-border hover:border-border text-secondary-foreground'
                                }`}
                              >
                                <span
                                  className={`w-6 h-6 rounded-lg text-xs font-black flex items-center justify-center shrink-0 ${
                                    isCorrect
                                      ? 'bg-emerald-600 text-white'
                                      : 'bg-card text-secondary-foreground border border-border'
                                  }`}
                                >
                                  {opt.key}
                                </span>
                                <input
                                  type="text"
                                  value={opt.text}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => handleUpdateOptionText(qIdx, opt.key, e.target.value)}
                                  className="w-full bg-transparent focus:outline-none text-xs"
                                />
                                {isCorrect && (
                                  <span className="text-xs bg-emerald-600 text-white px-1.5 py-0.5 rounded font-bold shrink-0">
                                    Đúng
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>

                        <p className="text-xs text-muted-foreground italic">
                          💡 Giải thích: {q.explanation}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              </fieldset>
              {lessonError && <p className="text-sm text-destructive">{lessonError}</p>}
              {/* Action Buttons */}
              <div className="flex flex-col-reverse gap-2 border-t border-border pt-2 sm:flex-row sm:justify-end">
                <button
                  type="button"
                  disabled={isSubmitting || isGeneratingQuiz} onClick={cancelLesson}
                  className="w-full rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-secondary-foreground transition hover:bg-background sm:w-auto"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || isGeneratingQuiz || !newTitle.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 py-2.5 text-xs font-bold text-white shadow-md shadow-teal-100 transition hover:bg-teal-700 disabled:opacity-50 sm:w-auto"
                >
                  <Save className="w-4 h-4" />
                  {isSubmitting ? 'Đang lưu…' : pendingLesson ? 'Lưu phần còn lại' : 'Lưu bài học'}
                </button>
              </div>
            </form>
          </Reveal>
        )}

        {/* Danh sách bài học hiện tại */}
        <div id="lessons" className="scroll-mt-36 bg-card rounded-xl p-4 sm:p-5 border border-border/90 shadow-sm space-y-4">
          <div className="flex flex-col items-start justify-between gap-1 border-b border-border pb-4 sm:flex-row sm:items-center">
            <h2 className="font-semibold">Bài giảng ({lessons.length})</h2>
          </div>

          {!lessons.length && <button type="button" className="text-sm font-semibold text-primary hover:underline" onClick={addLesson}>Soạn bài học đầu tiên →</button>}
          <div className="space-y-3">
            {lessons.map((lesson, idx) => (
              <div
                key={lesson.id} tabIndex={-1} id={'material-' + lesson.id}
                className="focus:ring-2 focus:ring-primary p-4 rounded-2xl border border-border hover:border-border transition bg-background/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                    {idx + 1}
                  </div>
                  <div>
                    <h3 className="text-xs sm:text-sm font-bold text-foreground leading-snug">
                      {lesson.title}
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1">
                        <Clock className="w-3 h-3 text-muted-foreground" />
                        {lesson.youtubeVideoId && lesson.duration ? videoTime(lesson.duration) : courseDuration(lesson.duration)}
                      </span>

                      {lesson.video_url && (
                        <span className="flex items-center gap-1 text-rose-600 dark:text-rose-300 font-semibold bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded-md border border-rose-100 dark:border-rose-800">
                          <Video className="w-3 h-3" />
                          {lesson.youtubeVideoId ? 'Video YouTube' : 'Video bài học'}
                        </span>
                      )}

                      {(lesson.materials || []).filter((material) => material.kind === 'document').length > 0 && (
                        <span className="flex items-center gap-1 font-medium text-primary">
                          <FileText className="w-3 h-3" /> {(lesson.materials || []).filter((material) => material.kind === 'document').length} tài liệu đính kèm
                        </span>
                      )}

                      {lesson.resources_url && (
                        <span className="flex items-center gap-1 text-teal-600 dark:text-teal-300 font-medium bg-teal-50 dark:bg-teal-950/60 px-2 py-0.5 rounded-md border border-teal-100 dark:border-teal-800">
                          <FileText className="w-3 h-3" />
                          {lesson.resources_url}
                        </span>
                      )}

                      {lesson.subtitleStatus === 'ingested' && <span className="text-primary">Đã xử lý phụ đề</span>}
                    </div>
                    {courseStatus === 'in_review' && lesson.description && <details className="mt-2 text-sm">
                      <summary className="cursor-pointer text-primary">Đọc nội dung bài</summary>
                      <p className="mt-2 whitespace-pre-wrap break-words">{lesson.description}</p>
                    </details>}
                    {(lesson.materials || []).length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(lesson.materials || []).map((material) => (
                          <span key={material.id} className="inline-flex max-w-full items-center gap-1 rounded border border-border bg-card px-2 py-1 text-xs text-muted-foreground">
                            {material.kind === 'video' ? <Video className="h-3 w-3 shrink-0" /> : <FileText className="h-3 w-3 shrink-0" />}
                            <span className="max-w-[180px] truncate" title={material.title}>{material.title}</span>
                            {material.status === 'queued' || material.status === 'processing' ? <span className="animate-pulse whitespace-nowrap text-primary">Đang xử lý…</span> : null}
                            {material.status === 'failed' ? <span className="max-w-[120px] truncate whitespace-nowrap text-destructive" title={material.error_message || ''}>Lỗi xử lý</span> : null}
                            {courseStatus !== 'in_review' && material.can_retry && <button type="button" onClick={() => void retryMaterial(lesson.id, material.id)} className="rounded px-2 py-1 font-semibold text-primary hover:bg-muted">Thử lại</button>}
                            {material.status === 'ready' ? <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-300" /> : null}
                            {courseStatus !== 'in_review' && <button type="button" onClick={() => void deleteMaterial(lesson.id, material.id).catch((error) => setMaterialError(error.message))} className="ml-1 rounded p-1.5 text-muted-foreground hover:text-destructive" title="Xóa tệp này" aria-label={`Xóa ${material.title}`}><Trash2 className="h-3 w-3" /></button>}
                          </span>
                        ))}
                      </div>
                    )}
                    {documentMessages[String(lesson.id)] && (
                      <p className={`mt-2 text-xs ${
                        documentStates[String(lesson.id)] === 'error' ? 'text-red-600 dark:text-red-300' : 'text-muted-foreground'
                      }`}>
                        {documentMessages[String(lesson.id)]}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex w-full flex-wrap items-center justify-end gap-1.5 self-end sm:w-auto sm:self-center shrink-0">
                  {courseStatus === 'in_review' ? <Link target="_blank" rel="noopener" className="rounded-lg border bg-card px-3 py-2 text-sm font-semibold text-primary" href={`/courses/${courseId}/learn?preview=true&lessonId=${lesson.id}`}>Xem trước bài học</Link> : <>
                  <button onClick={() => { setSuccessMessage(''); setEditingLesson({ ...lesson }) }} className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 transition hover:border-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60" title="Sửa nội dung bài học">
                    <Edit3 className="w-3.5 h-3.5" /> Sửa
                  </button>
                  <details className="relative">
                    <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 transition hover:border-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 [&::-webkit-details-marker]:hidden">
                      <Upload className="h-3.5 w-3.5" /> Học liệu <ChevronDown className="h-3.5 w-3.5" />
                    </summary>
                    <div className="absolute right-0 z-20 mt-1.5 w-60 rounded-lg border border-border bg-card p-1.5 shadow-lg">
                      <label className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-secondary-foreground hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-teal-700 dark:hover:text-teal-300">
                        <FileText className="h-3.5 w-3.5" /> Đính kèm PDF, DOCX, PPTX
                        <input type="file" accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadDocument(lesson.id, file); e.currentTarget.value = ''; }} />
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-secondary-foreground hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-teal-700 dark:hover:text-teal-300">
                        <Video className="h-3.5 w-3.5" /> Thay video
                        <input type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadVideo(lesson.id, file); e.currentTarget.value = ''; }} />
                      </label>
                      {lesson.youtubeVideoId && <>
                        {(!lesson.transcript?.trim() || ['failed','ready'].includes(lesson.subtitleStatus || '')) &&
                          <button type="button" onClick={() => void syncCaptions(lesson)} disabled={documentStates[String(lesson.id)] === 'processing'} className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium hover:bg-accent disabled:opacity-60">
                            <Sparkles size={14}/> {documentStates[String(lesson.id)] === 'processing' ? 'Đang xử lý…' : lesson.transcript?.trim() ? 'Đồng bộ kho AI' : 'Lấy phụ đề YouTube'}
                          </button>}
                        <label className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium hover:bg-accent">
                          <Upload size={14}/> Phụ đề SRT / VTT
                          <input className="sr-only" type="file" accept=".srt,.vtt" disabled={documentStates[String(lesson.id)] === 'processing'}
                            onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file) void syncCaptions(lesson,file)}}/>
                        </label>
                      </>}
                    </div>
                  </details>
                  <details className="relative">
                    <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-bold text-teal-700 dark:text-teal-300 transition hover:border-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/60 [&::-webkit-details-marker]:hidden">
                      Khác <ChevronDown className="h-3.5 w-3.5" />
                    </summary>
                    <div className="absolute right-0 z-20 mt-1.5 w-48 rounded-lg border border-border bg-card p-1.5 shadow-lg">
                      <Link
                        href={`/courses/${courseId}/learn?preview=true&lessonId=${lesson.id}`}
                        className="flex items-center gap-2 rounded-md px-2.5 py-2 text-xs font-medium text-secondary-foreground hover:bg-teal-50 dark:hover:bg-teal-950/60 hover:text-teal-700 dark:hover:text-teal-300"
                        title="Mở không gian học của Học viên"
                      >
                        <Eye className="h-3.5 w-3.5" /> Xem trước bài học
                      </Link>
                      <button
                        type="button"
                        disabled={isSubmitting || pendingLesson?.id === lesson.id} onClick={() => handleDeleteLesson(lesson.id)}
                        className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/60"
                        title="Xóa bài học"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Xóa bài học
                      </button>
                    </div>
                  </details>
                  </>}
                </div>
              </div>
            ))}
          </div>
        </div>

        {editingLesson && (
          <EditorDialog title="Sửa bài học" busy={isSavingLesson} close={() => { setEditingLesson(null); setEditingVideoFile(undefined) }}>
            <form onSubmit={saveLessonEdit} className="space-y-4">
              <label className="block text-xs font-bold text-foreground">Tiêu đề<input required value={editingLesson.title} onChange={(e) => setEditingLesson({ ...editingLesson, title: e.target.value })} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" /></label>
              <div className="grid gap-3 sm:grid-cols-[1fr_1.6fr]">
                {editVideoId ? <VideoDuration id={editVideoId} stored={editVideoId===editingLesson.youtubeVideoId ? editingLesson.duration : undefined}/> :
                  <label className="block text-xs font-semibold">Thời lượng ước tính (giây)
                    <input type="number" min="0" value={editingLesson.duration || 0} onChange={e=>setEditingLesson({...editingLesson,duration:Number(e.target.value)})} className="mt-1.5 w-full rounded-lg border border-input px-3 py-2"/>
                  </label>}
                <label className="block text-xs font-semibold">Liên kết tham khảo (tùy chọn)
                  <input type={editingLesson.resources_url && !/^https?:/.test(editingLesson.resources_url) ? "text" : "url"} placeholder="https://docs.google.com/…" value={editingLesson.resources_url || ''} onChange={e=>setEditingLesson({...editingLesson,resources_url:e.target.value})} className="mt-1.5 w-full rounded-lg border border-input px-3 py-2"/>
                  <span className="mt-1 block font-normal text-muted-foreground">Mở ở tab mới. Để AI đọc tệp, chọn Học liệu → Đính kèm PDF, DOCX, PPTX.</span>
                </label>
              </div>
              <label className="block text-xs font-bold text-foreground">URL YouTube hoặc video có URL<input type="url" value={editingLesson.video_url || ''} onChange={(e) => setEditingLesson({ ...editingLesson, video_url: e.target.value })} className="mt-1 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" /><span className="mt-1 block font-normal text-muted-foreground">Đổi video sẽ gỡ phụ đề cũ. Thời lượng YouTube được cập nhật khi lưu.</span></label>
              <label className="block text-xs font-bold text-foreground">Thay video bằng tệp MP4 / WEBM / MOV<FilePicker selectedName={editingVideoFile?.name} type="file" accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov" onChange={(e) => setEditingVideoFile(e.target.files?.[0])} className="mt-2" /><span className="mt-1 block font-normal text-muted-foreground">Video tải lên sẽ thay thế video chính sau khi bấm Lưu thay đổi.</span></label>
              <label className="block text-xs font-bold text-foreground">Mô tả<textarea aria-label="Mô tả" value={editingLesson.description || ''} onChange={(e) => setEditingLesson({ ...editingLesson, description: e.target.value })} className="mt-1 min-h-20 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" /></label>
              <label className="block text-xs font-bold text-foreground">{editingLesson.captionSource === 'notes' ? 'Dàn ý nhập tay' : 'Nội dung phụ đề'}<span className="my-1 block font-normal text-muted-foreground">{editingLesson.captionSource === 'invalid' || editingLesson.captionSource === 'mismatch' ? 'Mốc thời gian không khớp video. Hãy kiểm tra tệp và thời lượng.' : editingLesson.captionSource === 'track' ? 'Đang dùng tệp phụ đề đồng bộ. Sửa nội dung nhập tay sẽ thay thế tệp này.' : 'Dàn ý dài không được dùng làm lời thoại. Dùng SRT hoặc VTT để đồng bộ theo video.'}</span><textarea value={editingLesson.transcript || ''} onChange={(e) => setEditingLesson({ ...editingLesson, transcript: e.target.value })} className="mt-1 min-h-36 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" placeholder="Dán lời giảng hoặc dùng Học liệu → Phụ đề SRT / VTT để giữ mốc thời gian." /></label>
              <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end"><button type="button" disabled={isSavingLesson} onClick={() => { setEditingLesson(null); setEditingVideoFile(undefined) }} className="w-full rounded-md border border-border px-4 py-2.5 text-xs font-bold text-foreground sm:w-auto">Hủy</button><button type="submit" disabled={isSavingLesson} className="inline-flex w-full items-center justify-center gap-1 rounded-md bg-primary px-4 py-2.5 text-xs font-bold text-primary-foreground disabled:opacity-60 sm:w-auto"><Save className="w-3.5 h-3.5" />{isSavingLesson ? 'Đang lưu…' : 'Lưu thay đổi'}</button></div>
            </form>
          </EditorDialog>
        )}

        <div id="quizzes" className="scroll-mt-36 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-semibold">Bài kiểm tra ({courseQuizzes.length})</h2>
            {courseStatus !== 'in_review' && <Link href={`/quiz/generate?courseId=${courseId}`}
              className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm font-medium text-primary hover:bg-accent">
              <Sparkles size={16}/> Tạo đề với AI
            </Link>}
          </div>
          {courseQuizzes.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có bài kiểm tra trong khóa học.</p>
          ) : (
            <div className="space-y-3">
              {courseQuizzes.map((quiz, qIdx) => (
                <div
                  key={quiz.id}
                  className="p-4 rounded-2xl border border-border hover:border-teal-200 dark:hover:border-teal-800 hover:shadow-sm transition bg-background/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-xl bg-teal-100 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      Q{qIdx + 1}
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 px-1.5 py-0.2 rounded border border-teal-200 dark:border-teal-800">
                          Đề #{quiz.id}
                        </span>
                        <h3 className="text-xs sm:text-sm font-bold text-foreground">
                          {quiz.title}
                        </h3>
                      </div>
                      <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
                        {quiz.description}
                      </p>
                      <div className="flex items-center gap-3 mt-1.5 text-xs text-muted-foreground">
                        <span className="font-semibold text-secondary-foreground">
                          {quiz.questions?.length || 0} câu hỏi
                        </span>

                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0">
                    <Link
                      href={'/quiz/bank?try=' + quiz.id}
                      target="_blank"
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 hover:bg-teal-100 dark:hover:bg-teal-950/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 text-xs font-bold transition"
                      title="Làm thử bài thi như học viên"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Làm thử
                    </Link>
                    <Link
                      href={'/quiz/bank?preview=' + quiz.id}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-card border border-border hover:bg-background text-secondary-foreground text-xs font-semibold transition"
                      title="Quản lý trong Ngân hàng đề thi"
                    >
                      <Eye className="w-3.5 h-3.5 text-muted-foreground" /> Xem chi tiết
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
