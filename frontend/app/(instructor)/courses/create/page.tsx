'use client';

import { VideoDuration } from '@/components/course/VideoDuration'
import { getYouTubeVideoId } from '@/lib/youtube-video'
import { quizSourceText, readQuizPreview, questionIssue } from '@/lib/quiz-preview'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { FilePicker } from '@/components/ui/file-picker'
import { lmsFetch } from '@/lib/session-request'
import { confirmAction } from '@/components/ui/action-dialog'
import { ActionFeedback, Reveal } from '@/components/ui/workspace-action'
import React, { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import {
  Wand2,
  Play,
  ArrowLeft,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Check,
  Plus,
  Trash2,
  Video,
  Eye,
  ArrowRight,
  FileText,
  HelpCircle,
  Clock,
  BookOpen,
  UploadCloud,
  Loader2,
} from 'lucide-react';
import { coursesApi, categoriesApi, educationLevelsApi } from '@/lib/api';
import { useRoleGuard } from '@/lib/hooks/useRoleGuard';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { PageSkeleton } from '@/components/ui/page-skeleton';

interface LessonDraft {
  id: string;
  title: string;
  duration: number; // minutes
  videoUrl: string;
  resourcesUrl: string;
  description: string;
  transcript: string;
  documentFiles?: File[];
  videoFile?: File;
}

interface QuizOptionDraft {
  key: string;
  text: string;
}

interface QuizQuestionDraft {
  question_number: number;
  question_text: string;
  options: QuizOptionDraft[];
  correct_option: string;
  explanation: string;
}

interface QuizDraft {
  lessonIndex: number;
  lessonTitle: string;
  title: string;
  passScore: number;
  questions: QuizQuestionDraft[];
}

const PRESET_THUMBNAILS = [
  {
    name: 'Python & Trí tuệ Nhân tạo',
    category: 'AI & Data',
    url: 'https://res.cloudinary.com/dqe5syxc0/image/upload/f_auto,q_auto,w_1200/smart-lms/courses/python-ai.jpg',
  },
  {
    name: 'Backend & Lập trình Hệ thống',
    category: 'Backend',
    url: 'https://res.cloudinary.com/dqe5syxc0/image/upload/f_auto,q_auto,w_1200/smart-lms/courses/fastapi-db.jpg',
  },
  {
    name: 'Frontend Web & React.js',
    category: 'Frontend',
    url: 'https://res.cloudinary.com/dqe5syxc0/image/upload/f_auto,q_auto,w_1200/smart-lms/courses/nextjs-ui.jpg',
  },
  {
    name: 'Cơ sở Dữ liệu & Cloud DevOps',
    category: 'Cloud & DB',
    url: 'https://res.cloudinary.com/dqe5syxc0/image/upload/f_auto,q_auto,w_1200/smart-lms/courses/cloud-devops.jpg',
  },
];

function LocalVideoPreview({ file }: { file: File }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const url = URL.createObjectURL(file);
    element.src = url;
    return () => { element.removeAttribute('src'); URL.revokeObjectURL(url); };
  }, [file]);
  return <video ref={ref} controls preload="metadata" playsInline className="aspect-video w-full rounded-lg bg-black" />;
}

// Scoped to the signed-in QueryClient. Files and unpublished lessons never
// enter localStorage, and switching accounts creates a different client.
interface EditorDraft {
  activeStep: 1 | 2 | 3
  viewMode: 'wizard' | 'all-in-one'
  title: string
  slug: string
  description: string
  level: string
  isInternal: boolean
  statusVal: 'published' | 'draft'
  thumbnail: string
  outcomes: string[]
  newOutcome: string
  prerequisites: string[]
  newPrereq: string
  categoryId: number | null
  educationLevelId: number | null
  gradeLabel: string
  proficiencyLevel: string
  targetAudience: string
  language: string
  lessons: LessonDraft[]
  activeLessonIndex: number
  showAddLessonForm: boolean
  newLessonTitle: string
  newLessonDuration: string
  videoSource: 'url'|'file'
  newLessonVideoUrl: string
  newLessonResourcesUrl: string
  newLessonBody: string
  newLessonTranscript: string
  newLessonDocumentFiles: File[]
  newLessonVideoFile: File | undefined
  editingDraftLessonIndex: number | null
  processUploadsInBackground: boolean
  quizzes: QuizDraft[]
  selectedLessonForQuiz: number
  numQuizQuestions: number
  quizDifficulty: string
}
const drafts = new WeakMap<QueryClient, EditorDraft>()

export default function CreateCoursePage() {
  const {isAuthorized} = useRoleGuard(['instructor'])
  const client = useQueryClient()
  const [revision, reset] = useState(0)
  if (!isAuthorized) return <PageSkeleton/>
  return <CourseEditor key={revision} client={client} reset={()=>reset(n=>n+1)}/>
}

function CourseEditor({client,reset}:{client:QueryClient;reset:()=>void}) {
  const [previous] = useState(()=>drafts.get(client))
  const [showRecovery,setShowRecovery] = useState(!!previous)
  const redirect = useRef<number>()
  const router = useRouter();

  // Wizard active step: 1 = Khóa học, 2 = Video & Slide, 3 = AI Quiz Studio
  const [activeStep, setActiveStep] = useState<1 | 2 | 3>(previous?.activeStep ?? 1);
  // View mode: 'wizard' (từng bước) hoặc 'all-in-one' (hiển thị toàn bộ 3 phần trên 1 trang)
  const [viewMode, setViewMode] = useState<'wizard' | 'all-in-one'>(previous?.viewMode ?? 'wizard');

  // When all sections are open, keep the right preview and highlighted step
  // in sync with the section under the toolbar without moving keyboard focus.
  useEffect(()=>{
    if (viewMode!=='all-in-one') return
    let frame = 0
    const update = ()=>{
      frame=0
      const atEnd = window.innerHeight+window.scrollY >= document.documentElement.scrollHeight-3
      const step = ([3,2,1] as const).find(n=>(document.getElementById('section-step-'+n)?.getBoundingClientRect().top??Infinity) <= 180)
      setActiveStep(atEnd ? 3 : step ?? 1)
    }
    const schedule = ()=>{if(!frame)frame=requestAnimationFrame(update)}
    window.addEventListener('scroll',schedule,{passive:true})
    window.addEventListener('resize',schedule)
    schedule()
    return ()=>{
      window.removeEventListener('scroll',schedule)
      window.removeEventListener('resize',schedule)
      cancelAnimationFrame(frame)
    }
  },[viewMode])
  // ── Step 1: Course Meta (Khởi tạo rỗng, không hardcode) ──
  const [title, setTitle] = useState(previous?.title ?? '');
  const [slug, setSlug] = useState(previous?.slug ?? '');
  const [description, setDescription] = useState(previous?.description ?? '');

  const [level, setLevel] = useState(previous?.level ?? 'beginner');
  const [isInternal, setIsInternal] = useState(previous?.isInternal ?? false);
  const [statusVal, setStatusVal] = useState<'published' | 'draft'>(previous?.statusVal ?? 'draft');
  const [thumbnail, setThumbnail] = useState(previous?.thumbnail ?? PRESET_THUMBNAILS[0].url);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [coverError, setCoverError] = useState('');
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const [outcomes, setOutcomes] = useState<string[]>(previous?.outcomes ?? []);
  const [newOutcome, setNewOutcome] = useState(previous?.newOutcome ?? '');
  const [prerequisites, setPrerequisites] = useState<string[]>(previous?.prerequisites ?? []);
  const [newPrereq, setNewPrereq] = useState(previous?.newPrereq ?? '');

  // ── Multi-domain & Multi-level states (Master Spec Section III & IV) ──
  const [categoryId, setCategoryId] = useState<number | null>(previous?.categoryId ?? null);
  const [categoriesTree, setCategoriesTree] = useState<any[]>([]);
  const [educationLevelId, setEducationLevelId] = useState<number | null>(previous?.educationLevelId ?? null);
  const [educationLevels, setEducationLevels] = useState<any[]>([]);
  const [gradeLabel, setGradeLabel] = useState(previous?.gradeLabel ?? '');
  const [proficiencyLevel, setProficiencyLevel] = useState(previous?.proficiencyLevel ?? 'Trung cấp');
  const [targetAudience, setTargetAudience] = useState(previous?.targetAudience ?? 'Học viên');
  const [language, setLanguage] = useState(previous?.language ?? 'vi');

  const category = categoriesTree.flatMap(p => [p, ...(p.children || [])])
    .find(item => Number(item.id) === categoryId)?.name ?? ''
  const categoryOptions = <>
    <option value="">Chọn lĩnh vực</option>
    {categoriesTree.map((p) => (
      <optgroup key={p.id} label={p.name}>
        <option value={p.id}>{p.name} (Chung)</option>
        {p.children?.map((ch: any) => (
          <option key={ch.id} value={ch.id}>&nbsp;&nbsp;↳ {ch.name}</option>
        ))}
      </optgroup>
    ))}
  </>
  const levelOptions = <>
    <option value="">Chọn cấp học</option>
    {educationLevels.map((lvl) => (
      <option key={lvl.id} value={lvl.id}>{lvl.name} ({lvl.code})</option>
    ))}
  </>


  // ── Step 2: Lessons Management ──
  const [lessons, setLessons] = useState<LessonDraft[]>(previous?.lessons ?? []);
  const [activeLessonIndex, setActiveLessonIndex] = useState(previous?.activeLessonIndex ?? 0);

  // Form thêm bài học mới
  const [showAddLessonForm, setShowAddLessonForm] = useState(previous?.showAddLessonForm ?? false);
  const [newLessonTitle, setNewLessonTitle] = useState(previous?.newLessonTitle ?? '');
  const [newLessonDuration, setNewLessonDuration] = useState(previous?.newLessonDuration ?? '45');
  const [videoSource,setVideoSource] = useState<'url'|'file'>(previous?.videoSource ?? 'url')
  const [newLessonVideoUrl, setNewLessonVideoUrl] = useState(previous?.newLessonVideoUrl ?? '');
  const [newLessonResourcesUrl, setNewLessonResourcesUrl] = useState(previous?.newLessonResourcesUrl ?? '');
  const [newLessonBody, setNewLessonBody] = useState(previous?.newLessonBody ?? '');
  const [newLessonTranscript, setNewLessonTranscript] = useState(previous?.newLessonTranscript ?? '');
  const [newLessonDocumentFiles, setNewLessonDocumentFiles] = useState<File[]>(previous?.newLessonDocumentFiles ?? []);
  const [newLessonVideoFile, setNewLessonVideoFile] = useState<File | undefined>(previous?.newLessonVideoFile);
  const [editingDraftLessonIndex, setEditingDraftLessonIndex] = useState<number | null>(previous?.editingDraftLessonIndex ?? null);
  const [processUploadsInBackground, setProcessUploadsInBackground] = useState(previous?.processUploadsInBackground ?? true);

  // ── Step 3: AI Quiz Studio ──
  const [quizzes, setQuizzes] = useState<QuizDraft[]>(previous?.quizzes ?? []);
  const [selectedLessonForQuiz, setSelectedLessonForQuiz] = useState<number>(previous?.selectedLessonForQuiz ?? 0);
  const [numQuizQuestions, setNumQuizQuestions] = useState<number>(previous?.numQuizQuestions ?? 3);
  const [quizDifficulty, setQuizDifficulty] = useState<string>(previous?.quizDifficulty ?? 'Medium');
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);

  // Submission & UI States
  const [savedCourseId, setSavedCourseId] = useState<number | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const dirty = !savedCourseId && !!(title || description || categoryId || educationLevelId || gradeLabel ||
    proficiencyLevel !== 'Trung cấp' || language !== 'vi' || newLessonDuration !== '45' ||
    level !== 'beginner' || targetAudience !== 'Học viên' || isInternal || statusVal !== 'draft' ||
    thumbnail !== PRESET_THUMBNAILS[0].url || outcomes.length || prerequisites.length || newOutcome || newPrereq ||
    lessons.length || quizzes.length || newLessonTitle || newLessonBody || newLessonTranscript ||
    newLessonDocumentFiles.length || newLessonVideoFile || newLessonVideoUrl || newLessonResourcesUrl)
  useEffect(()=>{
    if (!dirty) {drafts.delete(client);return}
    drafts.set(client,{
      activeStep, viewMode, title, slug, description, level, isInternal, statusVal, thumbnail,
      outcomes, newOutcome, prerequisites, newPrereq, categoryId, educationLevelId, gradeLabel,
      proficiencyLevel, targetAudience, language, lessons, activeLessonIndex, showAddLessonForm,
      newLessonTitle, newLessonDuration, videoSource, newLessonVideoUrl, newLessonResourcesUrl,
      newLessonBody, newLessonTranscript, newLessonDocumentFiles, newLessonVideoFile,
      editingDraftLessonIndex, processUploadsInBackground, quizzes, selectedLessonForQuiz,
      numQuizQuestions, quizDifficulty
    })
  })
  useEffect(()=>{
    if (!dirty && !isSubmitting) return
    const warn = (event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty,isSubmitting])
  const mounted = useRef(true)
  useEffect(()=>{
    mounted.current = true
    return ()=>{
      mounted.current = false
      window.clearTimeout(redirect.current)
    }
  },[])

  // Gợi ý danh mục lấy từ dữ liệu thật trong DB thay vì hardcode ở client.
  useEffect(() => {
    let isMounted = true;
    categoriesApi.getTree().then((res) => {
      if (isMounted) setCategoriesTree(res.data?.data?.tree || []);
    }).catch(() => { if (isMounted) setErrorMsg('Chưa tải được danh mục hoặc cấp học. Hãy mở lại trang trước khi soạn.'); });
    educationLevelsApi.getAll().then((res) => {
      if (isMounted) setEducationLevels(res.data?.data || []);
    }).catch(() => { if (isMounted) setErrorMsg('Chưa tải được danh mục hoặc cấp học. Hãy mở lại trang trước khi soạn.'); });
    return () => {
      isMounted = false;
    };
  }, []);


  // Hàm trích xuất YouTube Embed URL
  const draftVideoId = videoSource === 'url' && getYouTubeVideoId(newLessonVideoUrl)
  const getYouTubeEmbedUrl = (url: string) => {
    const id = getYouTubeVideoId(url)
    return id ? 'https://www.youtube-nocookie.com/embed/' + id : ''
  };

  const handleTitleChange = (val: string) => {
    setTitle(val);
    const generatedSlug = val
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    setSlug(generatedSlug.slice(0,255).replace(/-+$/, ''));
  };

  // Tải ảnh bìa lên Cloudinary qua backend (ký phía máy chủ, không lộ API secret).
  const handleCoverUpload = async (file: File | null | undefined) => {
    if (!file) return;
    setCoverError('');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setCoverError('Chỉ hỗ trợ ảnh JPG, PNG hoặc WEBP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setCoverError('Ảnh vượt quá 8MB. Vui lòng chọn ảnh nhỏ hơn.');
      return;
    }
    setIsUploadingCover(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await coursesApi.uploadImage(formData);
      const url = res.data?.data?.url;
      if (!url) throw new Error('Máy chủ không trả về liên kết ảnh.');
      setThumbnail(url);
    } catch (err: any) {
      setCoverError(
        err?.response?.data?.detail || err?.message || 'Không tải được ảnh lên. Vui lòng thử lại.',
      );
    } finally {
      setIsUploadingCover(false);
      if (coverInputRef.current) coverInputRef.current.value = '';
    }
  };

  // Thêm / Xóa Chuẩn đầu ra
  const handleAddOutcome = () => {
    if (!newOutcome.trim()) return;
    setOutcomes(Array.from(new Set([...outcomes, newOutcome.trim()])));
    setNewOutcome('');
  };

  const handleRemoveOutcome = (idx: number) => {
    setOutcomes(outcomes.filter((_, i) => i !== idx));
  };

  // Thêm / Xóa Tiền quyết
  const handleAddPrereq = () => {
    if (!newPrereq.trim()) return;
    setPrerequisites(Array.from(new Set([...prerequisites, newPrereq.trim()])));
    setNewPrereq('');
  };

  const handleRemovePrereq = (idx: number) => {
    setPrerequisites(prerequisites.filter((_, i) => i !== idx));
  };

  // Thêm bài học mới vào danh sách
  const clearLessonForm = () => {
    setNewLessonTitle('');
    setVideoSource('url');
    setNewLessonVideoUrl('');
    setNewLessonDuration('45');
    setNewLessonResourcesUrl('');
    setNewLessonBody('');
    setNewLessonTranscript('');
    setNewLessonDocumentFiles([]);
    setNewLessonVideoFile(undefined);
    setEditingDraftLessonIndex(null);
    setShowAddLessonForm(false);
  };

  const commitLesson = () => {
    if (!newLessonTitle.trim()) return;

    const newLesson = buildPendingLesson();
    if (!newLesson) return;

    if (editingDraftLessonIndex !== null) {
      setLessons((items) => items.map((item, index) => index === editingDraftLessonIndex ? { ...newLesson, id: item.id } : item));
    } else {
      setLessons([...lessons, newLesson]);
    }
    if (editingDraftLessonIndex !== null) {
      setQuizzes(items => items.map(q => q.lessonIndex === editingDraftLessonIndex ? { ...q, lessonTitle: newLesson.title } : q))
    }
    clearLessonForm();
    setActiveLessonIndex(editingDraftLessonIndex ?? lessons.length);
    setSelectedLessonForQuiz(editingDraftLessonIndex ?? lessons.length);
    setErrorMsg('')
    return true
  };

  const canLeaveEditor = async () => {
    if (!showAddLessonForm) return true;
    if (!(newLessonTitle || newLessonBody || newLessonVideoFile || newLessonTranscript || newLessonResourcesUrl || newLessonVideoUrl || newLessonDocumentFiles.length)) return true;
    return confirmAction('Bỏ các thay đổi chưa lưu trong bài đang soạn?');
  };

  const handleEditDraftLesson = async (index: number) => {
    if (editingDraftLessonIndex === index) { document.getElementById('lesson-title')?.focus(); return; }
    if (!await canLeaveEditor()) return;
    const lesson = lessons[index];
    if (!lesson) return;
    setNewLessonTitle(lesson.title);
    setNewLessonDuration(String(lesson.duration));
    setVideoSource(lesson.videoFile?'file':'url')
    setNewLessonVideoUrl(lesson.videoUrl);
    setNewLessonResourcesUrl(lesson.resourcesUrl);
    setNewLessonBody(lesson.description || '');
    setNewLessonTranscript(lesson.transcript);
    setNewLessonDocumentFiles(lesson.documentFiles || []);
    setNewLessonVideoFile(lesson.videoFile);
    setEditingDraftLessonIndex(index);
    setShowAddLessonForm(true);
  };

  const handleRemoveLesson = async (idx: number) => {
    if (!await confirmAction('Xóa bài “' + lessons[idx].title + '” và các đề kiểm tra gắn với bài này khỏi bản soạn?')) return;
    if (editingDraftLessonIndex === idx) clearLessonForm()
    else if (editingDraftLessonIndex !== null && editingDraftLessonIndex > idx) setEditingDraftLessonIndex(editingDraftLessonIndex - 1)
    const updated = lessons.filter((_, i) => i !== idx);
    setLessons(updated);
    const nextIndex = (previous: number) => previous > idx ? previous - 1 : Math.min(previous, Math.max(0, updated.length - 1))
    setActiveLessonIndex(nextIndex)

    // Đồng bộ lại bộ đề: bỏ đề của bài bị xóa và dời index các bài phía sau
    setQuizzes((prev) =>
      prev
        .filter((q) => q.lessonIndex !== idx)
        .map((q) => (q.lessonIndex > idx ? { ...q, lessonIndex: q.lessonIndex - 1 } : q)),
    );
    setSelectedLessonForQuiz(nextIndex);
  };

  const quizLesson = lessons[selectedLessonForQuiz]
  const quizSource = [quizLesson?.description?.trim(),quizLesson?.transcript?.trim()].filter(Boolean).join('\n')
  const replacingQuiz = quizzes.some(item=>item.lessonIndex===selectedLessonForQuiz)
  // Files are uploaded after creating the course. Preview uses only draft text.
  const handleAiGenerateQuizForLesson = async () => {
    if (lessons.length === 0) {
      setErrorMsg('Vui lòng thêm ít nhất một bài học ở Bước 2 trước khi tạo Quiz.');
      return;
    }
    const targetLesson = quizLesson
    if (!targetLesson || !quizSource || isGeneratingQuiz) return
    if (replacingQuiz && !await confirmAction('Tạo lại đề sẽ thay các câu hỏi đã soạn cho bài này khi có kết quả mới. Tiếp tục?')) return

    setIsGeneratingQuiz(true);
    setErrorMsg('');
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

      const promptTopic = quizSourceText(targetLesson.title + '\n' + quizSource)

      const res = await lmsFetch(`${apiUrl}/api/v1/ai-quiz-gen/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          topic: promptTopic,
          num_questions: numQuizQuestions,
          difficulty: quizDifficulty.toLowerCase(),
        }),
      });

      if (res.ok) {
        const data = await res.json();
        const mappedQuestions = readQuizPreview(data.questions)

        const newQuizDraft: QuizDraft = {
          lessonIndex: selectedLessonForQuiz,
          lessonTitle: targetLesson.title,
          title: ('Trắc nghiệm: '+targetLesson.title).slice(0,512),
          passScore: 0.6,
          questions: mappedQuestions,
        };

        setQuizzes((prev) => {
          const existingIdx = prev.findIndex((q) => q.lessonIndex === selectedLessonForQuiz);
          if (existingIdx >= 0) {
            const updated = [...prev];
            updated[existingIdx] = newQuizDraft;
            return updated;
          }
          return [...prev, newQuizDraft];
        });
      } else {
        const errJson = await res.json().catch(() => null);
        setErrorMsg(typeof errJson?.detail==='string' ? errJson.detail : 'Chưa thể tạo đề. Kiểm tra nội dung bài học rồi thử lại.');
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Chưa tạo được đề. Hãy thử lại.');
    } finally {
      setIsGeneratingQuiz(false);
    }
  };

  // Cập nhật câu hỏi trắc nghiệm
  const handleUpdateQuestionText = (quizIdx: number, qIdx: number, text: string) => {
    setQuizzes((prev) => {
      const updated = structuredClone(prev);
      updated[quizIdx].questions[qIdx].question_text = text;
      return updated;
    });
  };

  const handleUpdateOptionText = (quizIdx: number, qIdx: number, optKey: string, text: string) => {
    setQuizzes((prev) => {
      const updated = structuredClone(prev);
      const targetOpt = updated[quizIdx].questions[qIdx].options.find((o) => o.key === optKey);
      if (targetOpt) targetOpt.text = text;
      return updated;
    });
  };

  const handleChangeCorrectOption = (quizIdx: number, qIdx: number, newKey: string) => {
    setQuizzes((prev) => {
      const updated = structuredClone(prev);
      updated[quizIdx].questions[qIdx].correct_option = newKey;
      return updated;
    });
  };

  const handleUpdateExplanation = (quizIdx: number, qIdx: number, text: string) => {
    setQuizzes((prev) => {
      const updated = structuredClone(prev);
      updated[quizIdx].questions[qIdx].explanation = text;
      return updated;
    });
  };

  const handleRemoveQuiz = async (quizIdx: number) => {
    if (!await confirmAction('Xóa đề “' + quizzes[quizIdx].title + '” khỏi bản soạn?')) return;
    setQuizzes((prev) => prev.filter((_, i) => i !== quizIdx));
  };

  const handleRemoveQuestion = (quizIdx: number, qIdx: number) => {
    setQuizzes((prev) => {
      const updated = structuredClone(prev);
      updated[quizIdx].questions = updated[quizIdx].questions
        .filter((_, i) => i !== qIdx)
        .map((q, idx) => ({ ...q, question_number: idx + 1 }));
      return updated;
    });
  };

  function appendQuestion(quizIndex: number) {
    if (!quizLesson && quizIndex < 0) return
    const current = quizzes[quizIndex]
    const target = current ? quizIndex : quizzes.length
    const number = (current?.questions.length ?? 0) + 1
    const question: QuizQuestionDraft = {
      question_number:number, question_text:'', explanation:'', correct_option:'',
      options: Array.from('ABCD', key => ({key, text:''})),
    }
    if (current) {
      setQuizzes(items => items.map((item,i) => i === target
        ? {...item,questions:[...item.questions,question]} : item))
    } else {
      setQuizzes(items => [...items, {
        lessonIndex:selectedLessonForQuiz, lessonTitle:quizLesson.title,
        title:('Trắc nghiệm: ' + quizLesson.title).slice(0,512),
        passScore:0.6, questions:[question]
      }])
    }
    setErrorMsg('')
    goToStep(3, 'quiz-' + target + '-' + (number-1) + '-text')
  }

  // Chuyển bài học đang soạn trong form thành bản nháp để không bị mất khi lưu khóa học
  const buildPendingLesson = (): LessonDraft | null => {
    if (!showAddLessonForm || !newLessonTitle.trim()) return null;
    return {
      id: `lesson-${Date.now()}`,
      title: newLessonTitle.trim(),
      duration: Number(newLessonDuration),
      videoUrl: videoSource==='url' ? newLessonVideoUrl.trim() : '',
      resourcesUrl: newLessonResourcesUrl.trim(),
      description: newLessonBody.trim(),
      transcript: newLessonTranscript.trim(),
      documentFiles: newLessonDocumentFiles,
      videoFile: videoSource==='file' ? newLessonVideoFile : undefined,
    };
  };

  // Kiểm tra dữ liệu đề trắc nghiệm trước khi ghi để tránh tạo khóa học dở dang
  function firstQuizIssue() {
    for (let index = 0; index < quizzes.length; index++) {
      const quiz = quizzes[index]
      if (!quiz.questions.length) return {field:'add-question-'+index, message:'Thêm câu hỏi hoặc xóa đề trống trước khi lưu.'}
      for (let number = 0; number < quiz.questions.length; number++) {
        const question = quiz.questions[number]
        const issue = questionIssue(question)
        if (issue) return {
          field:'quiz-'+index+'-'+number+'-'+issue.field,
          message:'Bài '+(quiz.lessonIndex+1)+' · Câu '+(number+1)+' · '+issue.message,
        }
      }
    }
    return null
  }

  const quizIssue = firstQuizIssue()

  function checkLessonInput() {
    if (!showAddLessonForm) return true
    const invalid = (field:string,message:string) => {
      setErrorMsg(message)
      goToStep(2,field)
      return false
    }
    if (!newLessonTitle.trim()) {
      return !(newLessonBody || newLessonVideoUrl || newLessonVideoFile || newLessonResourcesUrl ||
        newLessonTranscript || newLessonDocumentFiles.length || editingDraftLessonIndex !== null) ||
        invalid('lesson-title','Nhập tên bài đang soạn hoặc hủy bài trước khi tiếp tục.')
    }
    if (!draftVideoId && (!Number.isSafeInteger(Number(newLessonDuration)) || Number(newLessonDuration)<1))
      return invalid('lesson-duration','Nhập thời lượng bài học theo số phút nguyên dương.')
    for (const [field,value] of [['lesson-video',videoSource==='url' ? newLessonVideoUrl : ''],['lesson-resources',newLessonResourcesUrl]]) {
      if (!value.trim()) continue
      try {
        if (['https:', 'http:'].includes(new URL(value.trim()).protocol)) continue
      } catch {}
      return invalid(field,'Nhập liên kết đầy đủ bắt đầu bằng https:// hoặc http://.')
    }
    return true
  }

  function goToStep(step: 1 | 2 | 3, field?: string) {
    if (step===3 && showAddLessonForm && viewMode==='wizard') {
      if (!checkLessonInput()) return
      if (newLessonTitle.trim()) commitLesson()
    }
    setActiveStep(step)
    if (step===2 && lessons.length===0 && activeStep!==2) setShowAddLessonForm(true)
    requestAnimationFrame(() => {
      const target = (field && document.getElementById(field)) || document.getElementById('section-step-' + step)
      if (!target) return
      if (field) target.focus({preventScroll:true})
      target.scrollIntoView({block:field?'center':'start'})
    })
  }

  const saveLabel = isSubmitting ? 'Đang lưu…' : savedCourseId ? 'Mở khóa học đã tạo'
    : statusVal === 'draft' ? 'Lưu bản nháp' : 'Gửi xuất bản'
  const busy = isSubmitting || isGeneratingQuiz || isUploadingCover

  const handleMasterSubmit = async () => {
    if (busy) return;
    setSuccessMsg('')
    if (savedCourseId) {
      router.push('/courses/' + savedCourseId + '/manage');
      return;
    }

    if (!title.trim()) {
      goToStep(1, 'course-title');
      setErrorMsg('Nhập tên khóa học để lưu bản nháp.');
      return;
    }

    if (statusVal === 'published') {
      const missing = !description.trim() ? ['course-description','Bổ sung mô tả trước khi gửi xuất bản.']
        : !categoryId ? ['course-category','Chọn lĩnh vực khóa học trước khi gửi xuất bản.']
        : !educationLevelId ? ['education-level','Chọn cấp học trước khi gửi xuất bản.'] : null
      if (missing) {
        goToStep(1, missing[0])
        setErrorMsg(missing[1])
        return
      }
    }

    if (!checkLessonInput()) return
    const pendingLesson = buildPendingLesson()
    const lessonsToSave = !pendingLesson ? lessons : editingDraftLessonIndex === null
      ? [...lessons, pendingLesson]
      : lessons.map((lesson, index) => index === editingDraftLessonIndex ? { ...pendingLesson, id: lesson.id } : lesson);

    if (quizIssue) {
      goToStep(3,quizIssue.field)
      setErrorMsg(quizIssue.message)
      return
    }

    if (lessonsToSave.length === 0 && statusVal === 'published') {
      setShowAddLessonForm(true)
      goToStep(2, 'lesson-title')
      setErrorMsg('Thêm ít nhất một bài để gửi xuất bản. Bạn có thể lưu bản nháp trước.')
      return
    }
    if (statusVal === 'published' && !await confirmAction(
      'Gửi “'+title.trim()+'” để kiểm tra điều kiện xuất bản? Khóa học đủ điều kiện sẽ được chuyển duyệt hoặc xuất bản theo cấu hình.'
    )) return

    if (pendingLesson) {
      setLessons(lessonsToSave);
      clearLessonForm();
    }

    setIsSubmitting(true);
    setErrorMsg('');
    setSuccessMsg('Đang tạo khóa học…');

    let createdCourseId: number | null = null;
    let queuedUploads = 0;

    // fetch không báo được tiến độ multipart. XHR chỉ dùng cho tệp học liệu để
    // giảng viên biết trình duyệt còn đang gửi bao nhiêu phần trăm lên backend/R2.
    const uploadWithProgress = (url: string, formData: FormData, label: string, token: string | null) =>
      new Promise<any>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('POST', url);
        if (token) request.setRequestHeader('Authorization', `Bearer ${token}`);
        request.upload.onprogress = (event) => {
          if (!event.lengthComputable) return;
          setSuccessMsg(`${label} · đã gửi ${Math.round((event.loaded / event.total) * 100)}%`);
        };
        request.onerror = () => reject(new Error('Mất kết nối trong khi tải tệp.'));
        request.onload = () => {
          let data: any = null;
          try { data = request.responseText ? JSON.parse(request.responseText) : null; } catch { /* phản hồi không phải JSON */ }
          if (request.status >= 200 && request.status < 300) resolve(data);
          else reject(new Error(data?.detail || `Tải tệp thất bại (${request.status})`));
        };
        request.send(formData);
      });

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

      // 1. Lưu Khóa học (Course)
      // Mục tiêu/chuẩn đầu ra và yêu cầu tiên quyết được gửi thành trường riêng
      // để lưu vào cột JSON, KHÔNG nối vào description nữa.
      const coursePayload = {
        title: title.trim(),
        slug: slug.trim() || undefined,
        description: description.trim(),
        category: category || undefined,
        level,
        category_id: categoryId,
        education_level_id: educationLevelId,
        grade_label: gradeLabel.trim() || undefined,
        proficiency_level: proficiencyLevel.trim() || undefined,
        target_audience: targetAudience.trim() || undefined,
        language: language || 'vi',
        is_internal: isInternal,
        thumbnail: thumbnail.trim(),
        // Khóa học luôn được tạo ở trạng thái nháp: backend chỉ cho xuất bản
        // khi bài học và học liệu đã được lưu/trích xuất xong.
        status: 'draft' as const,
        outcomes: Array.from(new Set([...outcomes, newOutcome.trim()].filter(Boolean))),
        prerequisites: Array.from(new Set([...prerequisites, newPrereq.trim()].filter(Boolean))),
      };

      const courseRes = await coursesApi.createCourse(coursePayload);
      const newCourseId = courseRes.data?.data?.id || courseRes.data?.id;

      if (!newCourseId) {
        throw new Error('Không nhận được mã ID khóa học từ máy chủ');
      }
      createdCourseId = newCourseId;
      drafts.delete(client)
      setSavedCourseId(Number(newCourseId));
      setSuccessMsg(`Đã tạo khóa học #${newCourseId}. Đang lưu ${lessonsToSave.length} bài học...`);

      // 2. Lưu danh sách Bài học (Lessons) kèm Video & Slide
      const createdLessonIds: number[] = [];
      for (let i = 0; i < lessonsToSave.length; i++) {
        const les = lessonsToSave[i];
        setSuccessMsg(`Đã tạo khóa học #${newCourseId}. Đang lưu bài ${i + 1}/${lessonsToSave.length}: ${les.title}`);
        const lessonResponse = await lmsFetch(`${apiUrl}/api/v1/courses/${newCourseId}/lessons`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            title: les.title,
            order_index: i + 1,
            duration: getYouTubeVideoId(les.videoUrl) ? 0 : les.duration * 60,
            description: les.description,
            video_url: les.videoFile ? undefined : les.videoUrl,
            transcript: les.transcript,
            resources_url: les.resourcesUrl,
          }),
        });
        const lessonData = await lessonResponse.json().catch(() => null);
        if (!lessonResponse.ok) {
          throw new Error(lessonData?.detail || `Không thể tạo bài học "${les.title}"`);
        }
        const lessonId = lessonData?.id || lessonData?.data?.id;
        if (!lessonId) throw new Error('Máy chủ chưa trả về mã bài học.');
        createdLessonIds[i] = Number(lessonId);
        if (les.videoFile && lessonId) {
          setSuccessMsg(`Đang tải video cho bài ${i + 1}/${lessonsToSave.length}: ${les.videoFile.name}`);
          const formData = new FormData();
          formData.append('file', les.videoFile);
          if (les.transcript) formData.append('transcript', les.transcript);
          const uploadResult = await uploadWithProgress(
            `${apiUrl}/api/v1/courses/${newCourseId}/lessons/${lessonId}/documents/video`,
            formData,
            `Đang tải video “${les.videoFile.name}” lên Cloud`,
            token,
          );
          if (uploadResult?.queued) queuedUploads += 1;
        }
        const documents = les.documentFiles || [];
        for (let documentIndex = 0; documentIndex < documents.length; documentIndex++) {
          const documentFile = documents[documentIndex];
          if (!lessonId) break;
          setSuccessMsg(
            `Đang nạp học liệu AI cho bài ${i + 1}/${lessonsToSave.length} · tệp ${documentIndex + 1}/${documents.length}: ${documentFile.name}`,
          );
          const formData = new FormData();
          formData.append('file', documentFile);
          formData.append('run_in_background', String(processUploadsInBackground));
          const uploadResult = await uploadWithProgress(
            `${apiUrl}/api/v1/courses/${newCourseId}/lessons/${lessonId}/documents/upload`,
            formData,
            `Đang gửi tài liệu “${documentFile.name}” để nạp AI`,
            token,
          );
          if (uploadResult?.queued) queuedUploads += 1;
        }
      }

      // 3. Lưu danh sách Quizzes đã được Giảng viên duyệt
      for (const quiz of quizzes) {
        if (quiz.questions && quiz.questions.length > 0) {
          setSuccessMsg(`Đang lưu bộ đề: ${quiz.title}`);
          const quizResponse = await lmsFetch(`${apiUrl}/api/v1/courses/${newCourseId}/quizzes`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              lesson_id: createdLessonIds[quiz.lessonIndex] ?? null,
              title: quiz.title,
              description: `Bộ đề củng cố kiến thức cho ${lessonsToSave[quiz.lessonIndex]?.title ?? quiz.lessonTitle}`,
              time_limit: 600,
              pass_score: quiz.passScore || 0.6,
              questions: quiz.questions.map((q) => ({
                question_text: q.question_text,
                options: q.options,
                correct_answer: q.correct_option,
                explanation: q.explanation,
                order_index: q.question_number,
              })),
            }),
          });

          if (!quizResponse.ok) {
            const quizErrorData = await quizResponse.json().catch(() => null);
            const detail =
              typeof quizErrorData?.detail === 'string'
                ? quizErrorData.detail
                : quizErrorData?.detail?.[0]?.msg || `Không thể lưu bộ đề "${quiz.title}"`;
            throw new Error(detail);
          }
        }
      }

      // Không xuất bản khi còn tác vụ nền: lúc đó backend chưa thể xác nhận
      // RAG/học liệu đã sẵn sàng. Giảng viên có thể xuất bản ở trang quản lý
      // sau khi các tệp hoàn tất.
      let finalStatus = 'draft';
      if (statusVal === 'published' && queuedUploads === 0) {
        setSuccessMsg('Đang kiểm tra điều kiện xuất bản khóa học...');
        const publishResponse = await lmsFetch(`${apiUrl}/api/v1/courses/${newCourseId}/publish`, {
          method: 'PATCH',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!publishResponse.ok) {
          const publishError = await publishResponse.json().catch(() => null);
          const details = publishError?.detail?.errors;
          throw new Error(
            Array.isArray(details)
              ? details.join(' ')
              : publishError?.detail?.message || publishError?.detail || 'Khóa học chưa đủ điều kiện để xuất bản.',
          );
        }
        finalStatus = (await publishResponse.json()).status;
      }

      setSuccessMsg(
        queuedUploads > 0
          ? `Khóa học đang ở bản nháp. ${queuedUploads} tệp đang được máy chủ xử lý; vào Quản lý khóa học để theo dõi và xuất bản khi hoàn tất.`
          : finalStatus === 'published'
            ? 'Đã xuất bản khóa học.'
            : finalStatus === 'in_review'
              ? 'Đã gửi khóa học để quản trị viên duyệt.'
              : 'Đã lưu bản nháp. Bạn có thể tiếp tục soạn trong phần quản lý khóa học.',
      );
      if (mounted.current) redirect.current = window.setTimeout(() => {
        router.push(`/courses/${newCourseId}/manage`);
      }, 1200);
    } catch (err: any) {
      console.error('Lỗi khi lưu khóa học:', err);
      const rawDetail = err.response?.data?.detail;
      const detail =
        typeof rawDetail === 'string'
          ? rawDetail
          : Array.isArray(rawDetail)
          ? rawDetail.map((d: any) => d?.msg || '').filter(Boolean).join('; ')
          : err.message || 'Vui lòng thử lại.';
      setSuccessMsg('');
      if (createdCourseId) {
        setErrorMsg(
          `Đã tạo khóa học #${createdCourseId} nhưng chưa hoàn tất. ${detail} Chọn “Mở khóa học đã tạo” để kiểm tra phần đã lưu.`,
        );
      } else {
        setErrorMsg('Lỗi lưu dữ liệu: ' + detail);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const previewIndex = showAddLessonForm ? editingDraftLessonIndex ?? lessons.length : activeLessonIndex;
  const currentLessonPreview = showAddLessonForm ? {
    title: newLessonTitle.trim(), description: newLessonBody.trim(), duration: Number(newLessonDuration),
    videoFile: videoSource==='file' ? newLessonVideoFile : undefined, videoUrl: videoSource==='url' ? newLessonVideoUrl.trim() : '', resourcesUrl: newLessonResourcesUrl.trim(),
    transcript: newLessonTranscript.trim(), documentFiles: newLessonDocumentFiles,
  } : lessons[previewIndex];
  const activeYoutubeEmbed = currentLessonPreview && !currentLessonPreview.videoFile ? getYouTubeEmbedUrl(currentLessonPreview.videoUrl) : '';

  return (
    <div className="course-editor pb-12 font-sans text-foreground">
      <div className="border-b bg-card lg:sticky lg:top-16 lg:z-20">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-6">
          <h1 className="text-lg font-bold tracking-tight lg:sr-only xl:not-sr-only">Tạo khóa học</h1>
          <nav aria-label="Các bước soạn khóa học" className="flex flex-wrap items-center gap-1">
            {(['Thông tin','Bài giảng','Kiểm tra'] as const).map((label,i)=>{
              const step = (i+1) as 1|2|3
              const done = step===1 ? title.trim() && description.trim() && categoryId && educationLevelId
                : step===2 ? lessons.length>0 : quizzes.length>0 && !quizIssue
              return <button type="button" key={label} disabled={busy} onClick={()=>goToStep(step)}
                aria-current={activeStep===step?'step':undefined}
                className="flex min-h-10 items-center gap-2 rounded-xl px-2.5 text-[13px] font-semibold text-muted-foreground transition-colors hover:bg-muted aria-[current=step]:bg-accent aria-[current=step]:text-accent-foreground">
                <span className={cn('grid h-6 w-6 place-items-center rounded-full text-xs',activeStep===step?'bg-primary text-primary-foreground':'bg-muted text-foreground')}>
                  {activeStep!==step && done ? <Check size={14} aria-label="Đã nhập"/> : step}
                </span>{label}
              </button>
            })}
          </nav>
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-0.5 rounded-lg bg-muted p-0.5" role="group" aria-label="Chế độ hiển thị">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={viewMode === 'wizard'}
                disabled={busy} onClick={() => {setViewMode('wizard');goToStep(activeStep)}}
                className={cn(
                  'h-7 rounded-md px-2.5',
                  viewMode === 'wizard' ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground',
                )}
              >
                Từng bước
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-pressed={viewMode === 'all-in-one'}
                disabled={busy} onClick={() => {setViewMode('all-in-one');goToStep(activeStep)}}
                className={cn(
                  'h-7 rounded-md px-2.5',
                  viewMode === 'all-in-one' ? 'bg-background text-primary shadow-sm' : 'text-muted-foreground',
                )}
              >
                Tất cả
              </Button>
            </div>

            <Button
              size="sm"
              onClick={handleMasterSubmit}
              disabled={busy}
              variant="success"
              className="shrink-0"
            >
              <CheckCircle2 />
              {saveLabel}
            </Button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 pt-5 sm:px-6">
        {/* ── BĂNG BANNER TIẾN TRÌNH 3 BƯỚC (WIZARD PIPELINE HERO) ── */}


        {showRecovery && dirty && !isSubmitting && <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-primary/25 bg-accent p-3 text-[13px] text-accent-foreground">
          <span className="flex-1">Đã khôi phục nội dung trong thẻ này. Hãy lưu bản nháp trước khi tải lại hoặc đóng thẻ.</span>
          <button type="button" className="font-semibold underline" onClick={()=>setShowRecovery(false)}>Tiếp tục soạn</button>
          <Button type="button" size="sm" variant="outline" onClick={async()=>{
            if (await confirmAction('Bỏ nội dung đang soạn trong thẻ này và bắt đầu khóa học mới?')) {
              drafts.delete(client)
              reset()
            }
          }}>Soạn mới</Button>
        </div>}
        {errorMsg && <ActionFeedback error message={errorMsg} />}
        {isSubmitting && successMsg && <ActionFeedback key={successMsg} message={successMsg} />}
        {errorMsg && (
          <div className="mb-6 flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-xs text-destructive">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div className="mb-6 flex items-center gap-3 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 p-4 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-300" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(260px,28%)]">
          {/* ================= CỘT TRÁI: NỘI DUNG 3 BƯỚC (8 COLS) ================= */}
          <fieldset className="min-w-0 space-y-5" disabled={isSubmitting || isGeneratingQuiz || !!savedCourseId}>
            {(viewMode === 'all-in-one' || activeStep === 1) && (
              <section id="section-step-1" className="scroll-mt-36 space-y-4">
                <Card className="rounded-lg">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-border pb-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/10 font-bold text-primary">
                        1
                      </div>
                      <div>
                        <CardTitle>Thông tin khóa học</CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Nhập tên để lưu nháp. Bổ sung mô tả, lĩnh vực, cấp học và bài giảng trước khi gửi xuất bản.
                        </p>
                      </div>
                    </div>

                  </CardHeader>

                  <CardContent className="space-y-5 pt-5">
                    <div className="space-y-1.5">
                      <Label htmlFor="course-title">
                        Tên khóa học <span className="text-destructive">*</span>
                      </Label>
                      <Input
                        id="course-title" maxLength={512}
                        required
                        value={title}
                        onChange={(e) => handleTitleChange(e.target.value)}
                        placeholder="Ví dụ: Python cho người mới bắt đầu"
                        className="font-semibold"
                      />
                    </div>

                    {slug && <p className="break-all text-xs text-muted-foreground">Đường dẫn dự kiến · /courses/{slug}</p>}

                    <div className="space-y-1.5">
                      <Label htmlFor="course-description">Mô tả khóa học</Label>
                      <Textarea
                        id="course-description"
                        rows={3}
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Nhập mô tả mục tiêu tổng quát, chuẩn đầu ra và nội dung đào tạo..."
                      />
                    </div>

                    <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="course-category">Lĩnh vực khóa học</Label>
                        <select
                          id="course-category"
                          value={categoryId ?? ''}
                          onChange={e=>setCategoryId(Number(e.target.value)||null)}
                          className="w-full rounded-lg border border-input bg-card px-2 text-sm h-10"
                        >
                          {categoryOptions}
                        </select>

                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="education-level">Cấp học / Trình độ</Label>
                        <select
                          id="education-level"
                          value={educationLevelId ?? ''}
                          onChange={(e) => setEducationLevelId(e.target.value ? Number(e.target.value) : null)}
                          className="w-full rounded-lg border border-input bg-card px-2 text-sm h-10"
                        >
                          {levelOptions}
                        </select>

                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="grade-label">Lớp / Mức năng lực</Label>
                        <Input
                          id="grade-label"
                          value={gradeLabel}
                          onChange={(e) => setGradeLabel(e.target.value)}
                          placeholder="Ví dụ: Năm 1, B1"
                          className="font-semibold text-xs h-10"
                        />

                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 pt-1 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="target-audience">Đối tượng người học</Label>
                        <Input
                          id="target-audience"
                          value={targetAudience}
                          onChange={(e) => setTargetAudience(e.target.value)}
                          placeholder="Sinh viên năm 1-2, Sinh viên chuyên ngành CNTT, Sinh viên làm đồ án..."
                          className="text-sm h-10"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="course-level">Cấp độ</Label>
                        <Select value={level} onValueChange={setLevel}>
                          <SelectTrigger id="course-level">
                            <SelectValue placeholder="Chọn cấp độ" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="beginner">Cơ bản</SelectItem>
                            <SelectItem value="intermediate">Trung cấp</SelectItem>
                            <SelectItem value="advanced">Nâng cao</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="enrollment-type">Ghi danh</Label>
                        <select id="enrollment-type" className="block h-10 w-full rounded-lg border border-input px-3" value={isInternal?'internal':'open'} onChange={event=>setIsInternal(event.target.value==='internal')}>
                          <option value="open">Mở ghi danh</option>
                          <option value="internal">Chỉ theo lớp</option>
                        </select>
                        {isInternal && <p className="text-xs text-muted-foreground">Giảng viên ghi danh học viên theo lớp.</p>}
                      </div>
                    </div>

                    <div className="flex flex-col justify-between gap-3 rounded-lg border border-border bg-muted/30 p-3 sm:flex-row sm:items-center">
                      <div>
                        <p className="text-xs font-bold text-foreground">Trạng thái xuất bản</p>
                        <p className="text-xs text-muted-foreground">
                          {statusVal === 'published'
                            ? 'Hệ thống sẽ kiểm tra học liệu trước khi công khai khóa học.'
                            : 'Bản nháp chưa hiển thị cho học viên.'}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={statusVal === 'published' ? 'success' : 'outline'}
                          aria-pressed={statusVal === 'published'}
                          onClick={() => setStatusVal('published')}
                        >
                          Gửi duyệt hoặc xuất bản
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant={statusVal === 'draft' ? 'default' : 'outline'}
                          aria-pressed={statusVal === 'draft'}
                          onClick={() => setStatusVal('draft')}
                        >
                          Bản nháp
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Chọn Ảnh Thumbnail */}
                <Card className="rounded-lg">
                  <CardContent className="space-y-4 p-6 sm:p-5">
                    <div className="flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-foreground">
                        Ảnh bìa khóa học
                      </h3>
                      <span className="text-xs text-muted-foreground">Chọn mẫu hoặc tải ảnh từ thiết bị</span>
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        ref={coverInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="hidden"
                        onChange={(e) => handleCoverUpload(e.target.files?.[0])}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        disabled={isUploadingCover}
                        onClick={() => coverInputRef.current?.click()}
                        className="shrink-0"
                      >
                        {isUploadingCover ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <UploadCloud className="h-4 w-4" />
                        )}
                        {isUploadingCover ? 'Đang tải…' : 'Tải ảnh lên'}
                      </Button>
                    </div>
                    {coverError && (
                      <p className="text-xs text-destructive" role="alert">
                        {coverError}
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      JPG, PNG hoặc WebP · tối đa 8 MB.
                    </p>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      {PRESET_THUMBNAILS.map((preset) => (
                        <Button
                          key={preset.name} aria-pressed={thumbnail===preset.url} title={preset.name}
                          type="button"
                          variant="outline"
                          onClick={() => setThumbnail(preset.url)}
                          className={cn(
                            'h-auto min-w-0 w-full flex-col items-stretch gap-0 whitespace-normal rounded-xl p-1.5 text-left font-normal',
                            thumbnail === preset.url && 'border-primary bg-primary/5 ring-2 ring-primary/20',
                          )}
                        >
                          <div className="relative mb-1.5 aspect-video w-full shrink-0 overflow-hidden rounded-lg bg-muted">
                            <Image
                              src={preset.url}
                              alt={preset.name}
                              fill
                              sizes="160px"
                              className="object-cover"
                            />
                            {thumbnail === preset.url && (
                              <div className="absolute right-1.5 top-1.5 rounded-full bg-primary p-1 text-primary-foreground">
                                <Check className="h-3 w-3" />
                              </div>
                            )}
                          </div>
                          <p className="px-1 pb-1 text-xs font-semibold leading-5 text-foreground">{preset.category}</p>
                        </Button>
                      ))}
                    </div>
                  </CardContent>
                </Card>

                {/* Chuẩn đầu ra & Tiên quyết */}
                <Card className="rounded-lg">
                  <CardContent className="space-y-6 p-6 sm:p-5">
                    <div>
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-foreground">
                        Học viên sẽ đạt được gì?
                      </h3>
                      <div className="space-y-2">
                        {outcomes.length === 0 ? (
                          <p className="py-1 text-xs italic text-muted-foreground">
                            Chưa có chuẩn đầu ra nào. Hãy nhập nội dung và bấm &quot;Thêm&quot; bên dưới.
                          </p>
                        ) : (
                          outcomes.map((item, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-2 text-xs"
                            >
                              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
                              <span className="flex-1 font-medium text-foreground">{item}</span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleRemoveOutcome(idx)}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Input
                          aria-label="Chuẩn đầu ra"
                          onKeyDown={e => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              handleAddOutcome()
                            }
                          }}
                          value={newOutcome}
                          onChange={(e) => setNewOutcome(e.target.value)}
                          placeholder="Thêm chuẩn đầu ra mới..."
                          className="h-9 flex-1"
                        />
                        <Button type="button" variant="secondary" onClick={handleAddOutcome}>
                          Thêm
                        </Button>
                      </div>
                    </div>

                    <div className="border-t border-border pt-4">
                      <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-foreground">
                        Kiến thức đầu vào
                      </h3>
                      <div className="space-y-2">
                        {prerequisites.length === 0 ? (
                          <p className="py-1 text-xs italic text-muted-foreground">
                            Chưa có yêu cầu tiên quyết nào. Hãy nhập nội dung và bấm &quot;Thêm&quot; bên dưới.
                          </p>
                        ) : (
                          prerequisites.map((item, idx) => (
                            <div
                              key={idx}
                              className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 p-2 text-xs"
                            >
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                              <span className="flex-1 font-medium text-foreground">{item}</span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleRemovePrereq(idx)}
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          ))
                        )}
                      </div>
                      <div className="mt-3 flex gap-2">
                        <Input
                          aria-label="Kiến thức đầu vào"
                          onKeyDown={e => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              handleAddPrereq()
                            }
                          }}
                          value={newPrereq}
                          onChange={(e) => setNewPrereq(e.target.value)}
                          placeholder="Thêm yêu cầu tiên quyết..."
                          className="h-9 flex-1"
                        />
                        <Button type="button" variant="secondary" onClick={handleAddPrereq}>
                          Thêm
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {viewMode === 'wizard' && (
                  <div className="flex justify-end pt-2">
                    <Button type="button" onClick={() => goToStep(2)}>
                      <span>Soạn bài giảng</span>
                      <ArrowRight />
                    </Button>
                  </div>
                )}
              </section>
            )}

            {/* ══════════════════════════════════════════════════════════════════════
                BƯỚC 2: QUẢN LÝ BÀI GIẢNG & IMPORT VIDEO/SLIDE
               ══════════════════════════════════════════════════════════════════════ */}
            {(viewMode === 'all-in-one' || activeStep === 2) && (
              <section id="section-step-2" className="scroll-mt-36 space-y-4">
                <Card className="rounded-lg">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-border pb-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/60 font-bold text-emerald-600 dark:text-emerald-300">
                        2
                      </div>
                      <div>
                        <CardTitle>Bài giảng và tài liệu</CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Thêm video, nội dung bài học và tệp đính kèm.
                        </p>
                      </div>
                    </div>

                    {!showAddLessonForm && <Button type="button" variant="success" size="sm" onClick={() => setShowAddLessonForm(true)}>
                      <Plus /> Thêm bài học
                    </Button>}
                  </CardHeader>

                  <CardContent className="space-y-5 pt-5">
                    {/* Form thêm bài học mới */}
                    {showAddLessonForm && (
                      <Reveal focus key={editingDraftLessonIndex ?? 'new'}><form
                        onSubmit={e=>{e.preventDefault();if (checkLessonInput() && commitLesson()) goToStep(2)}}
                        className="space-y-4"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-900 dark:text-emerald-300">
                            {editingDraftLessonIndex === null ? `Soạn bài học #${lessons.length + 1}` : `Sửa bài học #${editingDraftLessonIndex + 1}`}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={async () => { if (await canLeaveEditor()) clearLessonForm(); }}
                            className="text-muted-foreground"
                          >
                            Hủy
                          </Button>
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                          <div className="space-y-1.5 sm:col-span-3">
                            <Label htmlFor="lesson-title">
                              Tiêu đề bài học <span className="text-destructive">*</span>
                            </Label>
                            <Input
                              id="lesson-title" maxLength={512}
                              required
                              value={newLessonTitle}
                              onChange={(e) => setNewLessonTitle(e.target.value)}
                              placeholder="Ví dụ: Bài 3 – Thực hành lọc dữ liệu"
                              className="font-semibold"
                            />
                          </div>
                          {draftVideoId ? <VideoDuration id={draftVideoId}/> : <div className="space-y-1.5">
                            <Label htmlFor="lesson-duration">Thời lượng (phút)</Label>
                            <Input
                              id="lesson-duration" required min={1} step={1}
                              type="number"
                              value={newLessonDuration}
                              onChange={(e) => setNewLessonDuration(e.target.value)}
                              className="font-semibold"
                            />
                          </div>}
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="lesson-body">Nội dung bài đọc</Label>
                          <Textarea id="lesson-body" rows={5} value={newLessonBody} onChange={event => setNewLessonBody(event.target.value)}
                            placeholder="Viết nội dung bài học, ví dụ hoặc hướng dẫn thực hành…" />
                          <p className="text-xs text-muted-foreground">Bài đọc có thể dùng độc lập hoặc đi kèm video và tài liệu.</p>
                        </div>
                        <div className="space-y-2 rounded-xl border bg-muted/30 p-4">
                          <p className="text-[13px] font-semibold">Video bài giảng <span className="font-normal text-muted-foreground">· Tùy chọn</span></p>
                          <div className="flex flex-wrap items-center gap-2">
                            <Button type="button" variant={videoSource==='url'?'default':'outline'} size="sm" aria-pressed={videoSource==='url'} onClick={()=>setVideoSource('url')}><Video/>Dán liên kết</Button>
                            <Button type="button" variant={videoSource==='file'?'default':'outline'} size="sm" aria-pressed={videoSource==='file'} onClick={()=>setVideoSource('file')}><UploadCloud/>Tải video lên</Button>
                          </div>
                          {videoSource==='url' ?
                            <Input id="lesson-video" aria-label="Liên kết video" type="url" value={newLessonVideoUrl}
                              onChange={e=>setNewLessonVideoUrl(e.target.value)} placeholder="Dán liên kết YouTube hoặc video MP4"/> :
                            <div className="space-y-2">
                              <FilePicker id="lesson-video-file" caption="Chọn video" selectedName={newLessonVideoFile?.name ?? ''}
                                accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
                                onChange={e=>{const file=e.currentTarget.files?.[0];if(file)setNewLessonVideoFile(file);e.currentTarget.value=''}}/>
                              <div className="flex items-center justify-between text-xs text-muted-foreground">MP4, WebM hoặc MOV
                                {newLessonVideoFile && <button type="button" className="font-semibold text-destructive" onClick={()=>setNewLessonVideoFile(undefined)}>Gỡ video</button>}
                              </div>
                            </div>}
                          {(videoSource==='url'?newLessonVideoFile:newLessonVideoUrl.trim()) && <p className="text-xs text-muted-foreground">Chỉ nguồn đang chọn sẽ được lưu. Chuyển lại nguồn để dùng nội dung trước đó.</p>}
                        </div>

                        {/* Tài liệu Slide đính kèm */}
                        <div className="space-y-1.5">
                          <Label htmlFor="lesson-resources" className="flex items-center gap-1.5">
                            <FileText className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" />
                            Liên kết tham khảo (tùy chọn)
                          </Label>
                          <Input
                            id="lesson-resources" type="url"
                            value={newLessonResourcesUrl}
                            onChange={(e) => setNewLessonResourcesUrl(e.target.value)}
                            placeholder="https://docs.google.com/…"
                            className="text-sm"
                          />
                          <p className="text-xs text-muted-foreground">Học viên mở liên kết ở tab mới. Để AI đọc nội dung, đính kèm tệp bên dưới.</p>
                          <FilePicker caption="Đính kèm PDF, DOCX hoặc PPTX" multiple selectedName={newLessonDocumentFiles.length ? newLessonDocumentFiles.length+' tệp đã chọn' : ''}
                            accept=".pdf,.docx,.pptx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation"
                            onChange={event=>{
                              const added = Array.from(event.currentTarget.files ?? [])
                              setNewLessonDocumentFiles(files=>{
                                const byFile = new Map([...files,...added].map(f=>[JSON.stringify([f.name,f.size,f.lastModified]),f]))
                                return Array.from(byFile.values())
                              })
                              event.currentTarget.value=''
                            }}/>
                          {newLessonDocumentFiles.map((file,i)=><div key={i} className="flex items-center gap-2 rounded-lg bg-muted/60 px-3 py-2 text-[13px]">
                            <span className="min-w-0 flex-1 truncate" title={file.name}>{file.name}</span>
                            <button type="button" className="font-semibold text-destructive hover:underline" aria-label={'Gỡ '+file.name} onClick={()=>setNewLessonDocumentFiles(all=>all.filter((_,j)=>i!==j))}>Gỡ</button>
                          </div>)}
                          <p className="text-xs text-muted-foreground">PDF, DOCX hoặc PPTX. Gia sư AI sẽ dùng các tệp này để hỗ trợ học viên.</p>
                        </div>

                        {newLessonDocumentFiles.length > 0 && (
                          <label className="flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
                            <input type="checkbox" checked={processUploadsInBackground} onChange={(e) => setProcessUploadsInBackground(e.target.checked)} className="mt-0.5 accent-[hsl(var(--primary))]" />
                            <span><strong>Xử lý tệp dài ở máy chủ nền</strong><br /><span className="text-muted-foreground">Tài liệu được xử lý sau khi tải lên. Bạn có thể theo dõi từng tệp ở trang quản lý khóa học.</span></span>
                          </label>
                        )}

                        {/* Transcript */}
                        <div className="space-y-1.5">
                          <Label htmlFor="lesson-transcript">Phụ đề video (nếu có)</Label>
                          <Textarea
                            id="lesson-transcript"
                            rows={3}
                            value={newLessonTranscript}
                            onChange={(e) => setNewLessonTranscript(e.target.value)}
                            placeholder="[00:00 - 05:00] Khởi động nội dung..."
                            className="text-sm"
                          />
                        </div>

                        <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
                          <p className="text-xs text-muted-foreground">
                            Khi lưu khóa học, hệ thống sẽ lưu cả bài đang soạn.
                          </p>
                          <Button type="submit" variant="success" size="sm" disabled={!newLessonTitle.trim()}>
                            {editingDraftLessonIndex === null ? 'Thêm bài học' : 'Cập nhật bài học'}
                          </Button>
                        </div>
                      </form></Reveal>
                    )}

                    {/* Danh sách các bài giảng hiện tại */}
                    <div className="space-y-3">
                      {lessons.length === 0 ? (
                        showAddLessonForm ? null : <button type="button" onClick={()=>setShowAddLessonForm(true)}
                          className="flex min-h-24 w-full items-center justify-center gap-2 rounded-xl border border-dashed text-sm font-medium text-primary hover:bg-accent">
                          <Plus size={17}/> Soạn bài học đầu tiên
                        </button>
                      ) : (
                        lessons.map((les, idx) => (
                          <div
                            key={les.id}
                            className={cn(
                              'flex flex-col justify-between gap-3 rounded-lg border p-4 transition sm:flex-row sm:items-center',
                              activeLessonIndex === idx
                                ? 'border-emerald-500 bg-emerald-50/30 dark:bg-emerald-950/60'
                                : 'border-border bg-card hover:border-primary/40',
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <span
                                className={cn(
                                  'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold',
                                  activeLessonIndex === idx
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-muted text-muted-foreground',
                                )}
                              >
                                {idx + 1}
                              </span>
                              <div className="min-w-0">
                                <h4 className="truncate text-xs font-bold text-foreground sm:text-sm">{les.title}</h4>
                                <div className="mt-0.5 flex items-center gap-3 text-xs text-muted-foreground">
                                  <span className="flex items-center gap-1">
                                    <Clock className="h-3 w-3" /> {getYouTubeVideoId(les.videoUrl) ? <VideoDuration inline id={getYouTubeVideoId(les.videoUrl)!}/> : (les.duration)+' phút'}
                                  </span>
                                  <span>•</span>
                                  <span className="flex items-center gap-1 truncate font-medium text-primary">
                                    <Video className="h-3 w-3" />
                                    {les.videoFile ? 'Video MP4 đã chọn' : les.videoUrl ? 'Video liên kết' : les.description ? 'Bài đọc' : les.documentFiles?.length ? 'Tài liệu' : 'Chưa có video'}
                                  </span>
                                  <span>•</span>
                                  <span className="flex items-center gap-1 truncate font-medium text-emerald-600 dark:text-emerald-300">
                                    <FileText className="h-3 w-3" />
                                    {les.documentFiles?.length ? `${les.documentFiles.length} tài liệu đã chọn` : les.resourcesUrl || 'Chưa đính kèm tài liệu'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 self-end sm:self-center">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleEditDraftLesson(idx)}
                              >
                                Sửa
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={async () => {
                                  if (!await canLeaveEditor()) return;
                                  if (showAddLessonForm) clearLessonForm();
                                  setActiveLessonIndex(idx);
                                  document.getElementById('lesson-preview')?.scrollIntoView({block: 'nearest'});
                                }}
                              >
                                <Eye /> Xem trước
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onClick={() => handleRemoveLesson(idx)}
                                title="Xóa bài học"
                                className="text-muted-foreground hover:text-destructive"
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </CardContent>
                </Card>

                {viewMode === 'wizard' && (
                  <div className="flex items-center justify-between pt-2">
                    <Button type="button" variant="outline" onClick={() => goToStep(1)}>
                      <ArrowLeft /> Quay lại
                    </Button>

                    <Button type="button" onClick={() => goToStep(3)}>
                      <span>Soạn bài kiểm tra</span>
                      <ArrowRight />
                    </Button>
                  </div>
                )}
              </section>
            )}

            {/* ══════════════════════════════════════════════════════════════════════
                BƯỚC 3: AI QUIZ STUDIO (SINH ĐỀ & KIỂM DUYỆT)
               ══════════════════════════════════════════════════════════════════════ */}
            {(viewMode === 'all-in-one' || activeStep === 3) && (
              <section id="section-step-3" className="scroll-mt-36 space-y-4">
                <Card className="rounded-lg">
                  <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0 border-b border-border pb-4">
                    <div className="flex items-center gap-3">
                      <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-ai-50 dark:bg-ai-950/60 font-bold text-ai-600 dark:text-ai-300">
                        3
                      </div>
                      <div>
                        <CardTitle>Bài kiểm tra (tùy chọn)</CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Chọn bài học để tạo câu hỏi. Kiểm tra nội dung, đáp án và giải thích trước khi lưu.
                        </p>
                      </div>
                    </div>
                  </CardHeader>

                  <CardContent className="space-y-5 pt-5">
                    {/* Thanh điều khiển sinh đề AI */}
                    <div className="space-y-3 rounded-lg border border-ai-200 dark:border-ai-800 bg-ai-50/70 dark:bg-ai-950/60 p-4">
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <Label>Bài học</Label>
                          {lessons.length === 0 ? (
                            <div className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 px-3 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
                              Chưa có bài học nào. Hãy quay lại Bước 2 để thêm bài học trước.
                            </div>
                          ) : (
                            <Select
                              value={String(selectedLessonForQuiz)}
                              onValueChange={(v) => setSelectedLessonForQuiz(parseInt(v, 10))}
                            >
                              <SelectTrigger>
                                <SelectValue placeholder="Chọn bài học" />
                              </SelectTrigger>
                              <SelectContent>
                                {lessons.map((l, idx) => (
                                  <SelectItem key={l.id} value={String(idx)}>
                                    Bài {idx + 1}: {l.title}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        </div>

                        <div className="w-full space-y-1.5 sm:w-32">
                          <Label>Số câu hỏi</Label>
                          <Select
                            value={String(numQuizQuestions)}
                            onValueChange={(v) => setNumQuizQuestions(parseInt(v, 10))}
                          >
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="3">3 câu</SelectItem>
                              <SelectItem value="4">4 câu</SelectItem>
                              <SelectItem value="5">5 câu</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="w-full space-y-1.5 sm:w-36">
                          <Label>Mức độ</Label>
                          <Select value={quizDifficulty} onValueChange={setQuizDifficulty}>
                            <SelectTrigger>
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Easy">Nhận biết</SelectItem>
                              <SelectItem value="Medium">Thông hiểu</SelectItem>
                              <SelectItem value="Hard">Vận dụng</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <span className="flex-1 min-w-52 text-[13px] text-muted-foreground">
                           {!lessons.length ? 'Có thể bỏ qua bước này.' : quizSource
                            ? 'AI dùng bài đọc và phụ đề đã nhập. Hãy kiểm tra từng đáp án trước khi lưu.'
                            : 'Bạn có thể tự soạn đề. Để dùng AI, thêm bài đọc hoặc phụ đề ở bước 2.'}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={()=>{
                            const index=quizzes.findIndex(item=>item.lessonIndex===selectedLessonForQuiz)
                            if (index<0) appendQuestion(-1)
                            else goToStep(3,quizzes[index].questions.length ? 'quiz-'+index+'-0-text' : 'add-question-'+index)
                          }}
                          disabled={!quizLesson} className="shrink-0"
                        >
                          {replacingQuiz ? 'Xem đề của bài' : <><Plus/>Tự soạn đề</>}
                        </Button>
                        <Button type="button" variant="purple" onClick={handleAiGenerateQuizForLesson}
                          disabled={isGeneratingQuiz || !quizSource}
                          className="shrink-0"
                        >
                          <Sparkles className={cn(isGeneratingQuiz && 'animate-spin')} />
                          {isGeneratingQuiz ? 'Đang tạo đề…' : replacingQuiz ? 'Tạo lại đề' : 'Tạo đề bằng AI'}
                        </Button>
                      </div>
                    </div>

                    {/* Danh sách các bộ Quiz đã sinh */}
                    {quizzes.length === 0 ? (
                      <div className="space-y-2 rounded-lg border-2 border-dashed border-border p-8 text-center">
                        <HelpCircle className="mx-auto h-10 w-10 text-muted-foreground/50" />
                        <p className="text-xs font-bold text-foreground">Chưa có câu hỏi</p>
                        <p className="mx-auto max-w-sm text-xs text-muted-foreground">
                          {lessons.length ? 'Chọn Tự soạn đề hoặc Tạo đề bằng AI để bắt đầu.' : 'Thêm bài giảng ở bước 2 trước khi soạn đề.'}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-6">
                        {quizzes.map((quiz, quizIdx) => (
                          <div key={quizIdx} className="space-y-4 rounded-lg border border-border bg-muted/40 p-5">
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                              <div>
                                <Badge variant="purple">Bài {quiz.lessonIndex + 1} · Trắc nghiệm</Badge>
                                <h3 className="mt-1 text-sm font-bold text-foreground">{quiz.title}</h3>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-muted-foreground">
                                  {quiz.questions.length} câu hỏi
                                </span>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  size="sm"
                                  id={`add-question-${quizIdx}`}
                                  onClick={() => appendQuestion(quizIdx)}
                                >
                                  <Plus /> Thêm câu hỏi
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-sm"
                                  onClick={() => handleRemoveQuiz(quizIdx)}
                                  title="Xóa bộ đề"
                                  className="text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 />
                                </Button>
                              </div>
                            </div>

                            {/* Danh sách từng câu hỏi */}
                            <div className="space-y-4">
                              {quiz.questions.map((q, qIdx) => (
                                <div
                                  key={q.question_number}
                                  className="space-y-3 rounded-lg border border-border bg-card p-4"
                                >
                                  <div className="flex items-start justify-between gap-2">
                                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-xs font-bold text-primary">
                                      {q.question_number}
                                    </span>
                                    <Input
                                      id={`quiz-${quizIdx}-${qIdx}-text`}
                                      aria-label={`Câu hỏi ${qIdx+1}`}
                                      placeholder="Nhập nội dung câu hỏi"
                                      value={q.question_text}
                                      onChange={(e) => handleUpdateQuestionText(quizIdx, qIdx, e.target.value)}
                                      className="h-9 flex-1 font-bold"
                                    />
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-sm"
                                      onClick={async () => {
                                        if ((!q.question_text && !q.explanation && !q.options.some(opt=>opt.text)) ||
                                          await confirmAction('Xóa câu hỏi số '+(qIdx+1)+' khỏi đề?')) handleRemoveQuestion(quizIdx,qIdx)
                                      }}
                                      title="Xóa câu hỏi"
                                      className="text-muted-foreground hover:text-destructive"
                                    >
                                      <Trash2 />
                                    </Button>
                                  </div>

                                  <p className="text-[13px] text-muted-foreground">
                                    {q.correct_option ? 'Đáp án đúng · ' + q.correct_option : 'Chọn nút A, B, C hoặc D để đặt đáp án đúng.'}
                                  </p>
                                  <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-2">
                                    {q.options.map((opt) => (
                                      <div
                                        key={opt.key}
                                        className={cn(
                                          'flex items-center gap-2 rounded-lg border p-2 transition',
                                          q.correct_option === opt.key
                                            ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 ring-1 ring-emerald-400'
                                            : 'border-border bg-muted/40 text-foreground',
                                        )}
                                      >
                                        <Button
                                          type="button"
                                          variant={q.correct_option === opt.key ? 'success' : 'outline'}
                                          size="icon-sm"
                                          id={opt.key==='A' ? `quiz-${quizIdx}-${qIdx}-answer` : undefined}
                                          aria-label={'Chọn ' + opt.key + ' làm đáp án đúng'}
                                          aria-pressed={q.correct_option === opt.key}
                                          onClick={() => handleChangeCorrectOption(quizIdx, qIdx, opt.key)}
                                          title="Bấm để đặt làm đáp án đúng"
                                          className="shrink-0 p-0"
                                        >
                                          {opt.key}
                                        </Button>
                                        <Input
                                          id={`quiz-${quizIdx}-${qIdx}-${opt.key}`}
                                          aria-label={'Phương án ' + opt.key}
                                          placeholder={'Phương án ' + opt.key}
                                          value={opt.text}
                                          onChange={(e) =>
                                            handleUpdateOptionText(quizIdx, qIdx, opt.key, e.target.value)
                                          }
                                          className="h-8 flex-1 border-0 bg-transparent shadow-none focus-visible:ring-0"
                                        />
                                      </div>
                                    ))}
                                  </div>

                                  {/* Giải thích sư phạm */}
                                  <div className="space-y-1.5">
                                    <Label
                                      htmlFor={`quiz-${quizIdx}-${qIdx}-explanation`}
                                      className="text-xs text-muted-foreground"
                                    >
                                      Giải thích đáp án
                                    </Label>
                                    <Textarea
                                      id={`quiz-${quizIdx}-${qIdx}-explanation`}
                                      rows={2}
                                      value={q.explanation}
                                      onChange={(e) => handleUpdateExplanation(quizIdx, qIdx, e.target.value)}
                                      placeholder="Giải thích vì sao đáp án đúng..."
                                      className="min-h-[56px] bg-muted/50 text-xs"
                                    />
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>

                {/* Nút Hoàn tất Master Submit */}
                <div className="flex items-center justify-between pt-2">
                  {viewMode === 'wizard' ? (
                    <Button type="button" variant="outline" onClick={() => goToStep(2)}>
                      <ArrowLeft /> Quay lại
                    </Button>
                  ) : (
                    <div />
                  )}

                  <Button
                    type="button"
                    onClick={handleMasterSubmit}
                    disabled={busy}
                    variant="success"
                  >
                    <CheckCircle2 />
                    <span>{saveLabel}</span>
                  </Button>
                </div>
              </section>
            )}
          </fieldset>

          <aside aria-label="Xem trước" className="min-w-0 space-y-4 lg:sticky lg:top-36">
            {activeStep===2 && <>
            <Card id="lesson-preview" className="scroll-mt-24 rounded-lg">
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <div className="flex items-center gap-2">
                    <Eye className="h-4 w-4 text-primary" />
                    <span className="text-xs font-bold text-foreground">Xem trước bài giảng</span>
                  </div>
                  {activeYoutubeEmbed && <Badge variant="info">YouTube</Badge>}
                </div>

                {currentLessonPreview?.description && <div className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border bg-muted/40 p-3 text-sm leading-relaxed">
                  {currentLessonPreview.description}
                </div>}
                {currentLessonPreview?.videoFile ? <LocalVideoPreview file={currentLessonPreview.videoFile} />
                  : activeYoutubeEmbed ? <iframe src={activeYoutubeEmbed} title="Xem trước video bài học" allowFullScreen className="aspect-video w-full rounded-lg border-0" />
                  : currentLessonPreview?.videoUrl ? <p className="break-all text-xs">{currentLessonPreview.videoUrl}</p> : null}
                {currentLessonPreview?.documentFiles?.map((file, index) =>
                  <p key={index} className="break-all text-sm">{file.name}</p>)}
                {currentLessonPreview?.transcript && <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Phụ đề video</summary>
                  <p className="mt-2 max-h-44 overflow-auto whitespace-pre-wrap break-words">{currentLessonPreview.transcript}</p>
                </details>}
                {!currentLessonPreview && <p className="text-sm text-muted-foreground">Soạn bài ở bước 2 để xem trước nội dung tại đây.</p>}

                {/* Thông tin bài học đang xem */}
                {currentLessonPreview && (
                  <div className="space-y-1">
                    <Badge variant="info">
                      Bài {previewIndex + 1} · {getYouTubeVideoId(currentLessonPreview.videoUrl) ? <VideoDuration inline id={getYouTubeVideoId(currentLessonPreview.videoUrl)!}/> : (currentLessonPreview.duration || 0)+' phút'}
                    </Badge>
                    <p className="line-clamp-1 text-xs font-bold text-foreground">{currentLessonPreview.title || 'Bài học đang soạn'}</p>
                    {currentLessonPreview.resourcesUrl && (
                      <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                        <FileText className="h-3 w-3 text-emerald-500" /> {currentLessonPreview.resourcesUrl}
                      </p>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
            </>}
            {activeStep===3 ? <Card className="space-y-3 p-5">
              <h2 className="font-semibold">Kiểm tra trước khi lưu</h2>
              <p className="text-sm">{lessons.length} bài học · {quizzes.length} đề kiểm tra</p>
              <p className="text-[13px] leading-5 text-muted-foreground">{quizzes.length ? (quizIssue?.message || 'Đã nhập câu hỏi và đáp án. Hãy kiểm tra nội dung trước khi lưu.') : 'Có thể lưu khóa học và bổ sung bài kiểm tra sau.'}</p>
              <Button type="button" variant="outline" onClick={()=>goToStep(2)}>Xem lại bài giảng</Button>
            </Card> : activeStep===1 && (
            <Card className="rounded-lg">
              <CardContent className="space-y-4 p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                  <span className="text-xs font-bold text-foreground">Xem trước khóa học</span>
                  <Badge variant="info">{statusVal === 'published' ? 'Chờ gửi' : 'Bản nháp'}</Badge>
                </div>

                <div className="overflow-hidden rounded-lg border border-border bg-card">
                  <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-muted">
                    {thumbnail ? (
                      <Image src={thumbnail} alt="Preview" fill sizes="(max-width: 1024px) 100vw, 480px" className="object-cover" />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center bg-muted/60 p-4 text-center text-muted-foreground">
                        <BookOpen className="mb-1 h-8 w-8 text-muted-foreground/50" />
                        <span className="text-xs font-semibold">Chưa chọn ảnh thumbnail</span>
                      </div>
                    )}
                    <div className="absolute left-2.5 top-2.5">
                      <Badge variant="secondary">
                        {level === 'beginner' ? 'Cơ bản' : level === 'intermediate' ? 'Trung cấp' : 'Nâng cao'}
                      </Badge>
                    </div>
                    <div className="absolute right-2.5 top-2.5">
                      <Badge variant="default">
                        <Sparkles className="h-3 w-3" /> AI Tutor
                      </Badge>
                    </div>
                  </div>

                  <div className="space-y-2 p-4">
                    <p className="text-xs font-bold uppercase tracking-wider text-primary">
                      {category || 'Chưa chọn danh mục'}
                    </p>
                    <h4 className="line-clamp-2 text-xs font-bold leading-snug text-foreground sm:text-sm">
                      {title || 'Tên khóa học sẽ hiển thị tại đây...'}
                    </h4>
                    <div className="flex items-center justify-between border-t border-border pt-2 text-xs">
                      <span className="font-semibold text-foreground">
                        {isInternal ? 'Theo lớp' : 'Công khai'}
                      </span>
                      <span className="text-xs font-medium text-muted-foreground">
                        {lessons.length} bài học • {quizzes.length} bộ đề
                      </span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
