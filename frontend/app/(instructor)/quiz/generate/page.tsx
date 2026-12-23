'use client';

import { quizSourceText, readQuizPreview } from '@/lib/quiz-preview'
import { lmsFetch } from '@/lib/session-request'
import { confirmAction, showNotice } from '@/components/ui/action-dialog'
import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query'
import api, { instructorApi } from '@/lib/api';
import {
  Sparkles,
  CheckCircle2,
  Copy,
  Save,
  Layers,
  Check,
  AlertCircle,
  ExternalLink,
  FileUp,
  UploadCloud,
  FileText,
  X,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';

interface QuestionOption {
  key: string;
  text: string;
}

interface GeneratedQuestion {
  question_number: number;
  question_text: string;
  options: QuestionOption[];
  correct_option: string;
  explanation: string;
  difficulty?: string;
}

interface GeneratedQuizSet {
  title: string;
  course_title: string;
  difficulty_level: string;
  total_questions: number;
  questions: GeneratedQuestion[];
}

export default function AIQuizGeneratePage() {
  const [courseId, setCourseId] = useState('');
  const [lessonId, setLessonId] = useState('');
  const [saving, setSaving] = useState(false)
  const saveLock = useRef(false)
  const [sourceAtGeneration,setSourceAtGeneration] = useState({content:'',difficulty:'',numQuestions:0})
  const [courseError,setCourseError] = useState(false)
  const [courseLoading,setCourseLoading] = useState(true)
  const [retry,setRetry] = useState(0)
  const [content, setContent] = useState('');
  const [numQuestions, setNumQuestions] = useState(3);
  const [difficulty, setDifficulty] = useState('Mixed');
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [savedQuizId, setSavedQuizId] = useState<number | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [generatedQuiz, setGeneratedQuiz] = useState<GeneratedQuizSet | null>(null);
  const [coursesList, setCoursesList] = useState<{ id: string; title: string; description: string }[]>([]);
  const [uploadState, setUploadState] = useState<'idle' | 'uploading' | 'done' | 'error'>('idle');
  const [uploadInfo, setUploadInfo] = useState<{ filename: string; pages: number; chunks: number } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const lessonQuery = useQuery({
    queryKey:['quiz-source-lessons',courseId], enabled:!!courseId, retry:1,
    queryFn:async ({signal})=>(await api.get<Array<{
      id:number; title:string; description?:string; transcript?:string
    }>>('/api/v1/courses/'+courseId+'/lessons',{signal})).data,
  })
  const lessonList = lessonQuery.data ?? []
  const chosenLesson = lessonList.find(item=>String(item.id)===lessonId)
  const chosenCourse = coursesList.find(item=>item.id===courseId)
  const source = lessonId
    ? [chosenLesson?.description,chosenLesson?.transcript].filter(Boolean).join('\n')
    : chosenCourse?.description ?? ''
  const working = saving || isLoading || uploadState==='uploading'
  const blocked = working || courseLoading || !chosenCourse || (!!lessonId && !chosenLesson)
  const changed = !!generatedQuiz && (sourceAtGeneration.content!==content.trim() ||
    sourceAtGeneration.difficulty!==difficulty || sourceAtGeneration.numQuestions!==numQuestions)

  useEffect(() => {
    let active=true
    setCourseLoading(true)
    setCourseError(false)
    instructorApi.getCourses().then(res=>{
      if (!active) return
      const rows = (res.data.data ?? []).map((row:{id:number;title:string;shortDescription?:string;description?:string})=>({
        id:String(row.id),title:row.title,description:row.shortDescription || row.description || '',
      }))
      setCoursesList(rows)
      const params = new URLSearchParams(window.location.search)
      const requested = params.get('courseId')
      const initial = rows.find((row:{id:string})=>row.id===requested)
      if (requested && !initial) {
        setErrorMessage('Khóa học được yêu cầu không còn khả dụng. Hãy chọn lại khóa học.')
        return
      }
      if (initial || rows.length===1) {
        setCourseId((initial ?? rows[0]).id)
        if (initial) setLessonId(params.get('lessonId') ?? '')
      }
    }).catch(()=>{if (active) setCourseError(true)})
      .finally(()=>{if (active) setCourseLoading(false)})
    return ()=>{active=false}
  },[retry])

  useEffect(()=>{
    if (generatedQuiz) {
      document.getElementById('quiz-preview')?.focus({preventScroll:true})
      document.getElementById('quiz-preview')?.scrollIntoView({block:'start'})
    }
  },[generatedQuiz])

  useEffect(()=>{
    if (errorMessage) document.getElementById('quiz-error')?.scrollIntoView({block:'center'})
  },[errorMessage])

  const changeTarget = async (nextCourse:string,nextLesson:string) => {
    if (working || (nextCourse===courseId && nextLesson===lessonId)) return
    if ((content.trim() || (generatedQuiz && !savedSuccess)) && !await confirmAction(
      'Đổi nơi lưu sẽ xóa nội dung nhập và bản xem trước trên trang này. Tiếp tục?')) return
    setCourseId(nextCourse)
    setLessonId(nextLesson)
    setContent('')
    setGeneratedQuiz(null)
    setSavedSuccess(false)
    setSavedQuizId(null)
    setErrorMessage(null)
    setUploadInfo(null)
    setUploadState('idle')
    setUploadError(null)
    setCopied(false)
  }

  const handleDocumentUpload = async (file: File) => {
    if (blocked) return
    if (!courseId) {
      setUploadError('Hãy chọn khóa học trước khi tải tài liệu.');
      return;
    }
    if (!lessonId) {
      setUploadError('Hãy chọn bài học để lưu tài liệu.');
      return;
    }
    if (file.size > 50 * 1024 * 1024) {
      setUploadError('Tệp vượt quá 50MB. Vui lòng chia nhỏ tài liệu.');
      return;
    }

    if (!await confirmAction('Tải “'+file.name+'” vào bài “'+chosenLesson?.title+'”? Tài liệu sẽ được lưu trong bài học và phần trích xuất sẽ thay nội dung nhập trên trang.')) return
    setUploadInfo(null)
    setUploadError(null)
    setUploadState('uploading');
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await instructorApi.uploadLessonDocument(courseId, lessonId, formData);
      const data = res.data ?? {};
      setUploadInfo({
        filename: data.filename || file.name,
        pages: Number(data.total_pages) || 1,
        chunks: Number(data.total_chunks) || 0,
      });
      if (typeof data.text_preview === 'string' && data.text_preview.trim()) {
        setContent(data.text_preview.trim());
      } else {
        setContent('')
        setUploadError('Đã lưu tệp nhưng chưa có văn bản trích xuất. Hãy nhập nội dung để tạo đề.')
      }
      setUploadState('done');
    } catch (err: any) {
      setUploadState('error');
      setUploadError(
        typeof err?.response?.data?.detail === 'string' ? err.response.data.detail : 'Không tải được tài liệu. Hãy kiểm tra tệp và thử lại.',
      );
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked || !content.trim()) return
    if (generatedQuiz && !savedSuccess && !await confirmAction('Thay bản xem trước bằng đề mới nếu AI tạo thành công?')) return
    setIsLoading(true)
    setErrorMessage(null)

    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';

      const response = await lmsFetch(`${apiUrl}/api/v1/ai-quiz-gen/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          topic: quizSourceText(content),
          lesson_id: lessonId ? Number(lessonId) : undefined,
          course_id: courseId ? parseInt(courseId, 10) : undefined,
          num_questions: numQuestions,
          difficulty: difficulty.toLowerCase(),
        }),
      });

      if (response.ok) {
        const data = await response.json();
        const mappedQuestions = readQuizPreview(data.questions)
        setSavedSuccess(false)
        setSavedQuizId(null)
        setCopied(false)
        setSourceAtGeneration({content:content.trim(),difficulty,numQuestions})
        setGeneratedQuiz({
          title: data.title || `Bộ đề trắc nghiệm AI (${difficulty})`,
          course_title:
            coursesList.find((c) => c.id === courseId)?.title || 'Khóa học đã chọn',
          difficulty_level: ({Easy:'Dễ',Medium:'Trung bình',Hard:'Khó',Mixed:'Hỗn hợp'} as Record<string,string>)[difficulty],
          total_questions: mappedQuestions.length,
          questions: mappedQuestions,
        });
        setErrorMessage(null);
      } else {
        const errJson = await response.json().catch(() => null);
        const detail = errJson?.detail || 'Không thể tạo đề trắc nghiệm qua AI service.';
        setErrorMessage(typeof detail === 'string' ? detail : 'Hãy kiểm tra nội dung và số câu hỏi rồi thử lại.');
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Lỗi kết nối khi gửi yêu cầu sinh câu hỏi trắc nghiệm.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCopy = async () => {
    if (!generatedQuiz) return;
    const text = generatedQuiz.questions
      .map(
        (q) =>
          `Câu ${q.question_number}: ${q.question_text}\n${q.options
            .map((o) => `[${o.key}] ${o.text}`)
            .join('\n')}\n=> Đáp án đúng: ${q.correct_option}\nLời giải thích: ${q.explanation}\n`
      )
      .join('\n-------------------------\n\n');

    try { await navigator.clipboard.writeText(text) }
    catch { await showNotice('Trình duyệt chưa cho phép sao chép. Hãy chọn văn bản và nhấn Ctrl+C.'); return }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveToCourse = async () => {
    if (saveLock.current || blocked || savedSuccess || changed || !generatedQuiz?.questions.length) return;
    saveLock.current=true
    setSaving(true)
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const apiUrl = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:8000';
      // Đề gắn bài học thì đặt tiêu đề theo bài để Ngân hàng đề thi đọc được ngay;
      // không gắn bài thì giữ tiêu đề AI sinh ra.
      const linkedLesson = chosenLesson
      const quizTitle = linkedLesson
        ? `Trắc nghiệm ôn tập: ${linkedLesson.title}`
        : generatedQuiz.title;
      const res = await lmsFetch(`${apiUrl}/api/v1/courses/${courseId}/quizzes`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          lesson_id: lessonId ? Number(lessonId) : null,
          title: quizTitle.slice(0,512),
          description: linkedLesson
            ? `Bộ đề củng cố kiến thức bài giảng "${linkedLesson.title}" (AI · độ khó ${generatedQuiz.difficulty_level})`
            : `Đề thi trắc nghiệm AI độ khó ${generatedQuiz.difficulty_level}`,
          time_limit: 600,
          pass_score: 0.6,
          questions: generatedQuiz.questions.map((q, idx) => ({
            question_text: q.question_text,
            options: q.options,
            correct_answer: q.correct_option,
            explanation: q.explanation,
            order_index: idx + 1,
          })),
        }),
      });
      if (res.ok) {
        const savedData = await res.json().catch(() => null);
        if (savedData?.id) {
          setSavedQuizId(savedData.id);
        }
        setSavedSuccess(true);
      } else {
        const errJson = await res.json().catch(() => null);
        await showNotice(typeof errJson?.detail==='string' ? errJson.detail : 'Chưa lưu được đề. Hãy kiểm tra lại khóa học.');
      }
    } catch (err: any) {
      await showNotice('Mất kết nối trong lúc lưu. Kiểm tra ngân hàng đề trước khi thử lại.')
    } finally {
      saveLock.current=false
      setSaving(false)
    }
  };

  return (
    <div className="pb-16 font-sans">
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5 sm:px-6 lg:px-8">
        {/* ── Form Section ── */}
        <div className={generatedQuiz ? "grid items-start gap-5 2xl:grid-cols-2" : "mx-auto max-w-5xl"}>
        <Card className="rounded-lg">
          <CardContent className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-center">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                  <Sparkles className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    Tạo đề trắc nghiệm bằng AI
                  </h1>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Chọn nơi lưu, nhập học liệu và kiểm tra đáp án trước khi lưu đề.
                  </p>
                </div>
              </div>

            </div>

            {errorMessage && (
              <div id="quiz-error" role="alert" className="flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-xs font-medium text-destructive">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <fieldset disabled={working || courseLoading} className="min-w-0 space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="space-y-1.5 text-sm font-semibold">Khóa học
                  <select className="block h-10 w-full min-w-0 rounded-lg border bg-background px-3 font-normal"
                    value={courseId} onChange={e=>void changeTarget(e.target.value,'')}>
                    <option value="" disabled>{courseLoading ? 'Đang tải…' : 'Chọn khóa học'}</option>
                    {coursesList.map(c=><option key={c.id} value={c.id}>{c.title} · #{c.id}</option>)}
                  </select>
                </label>
                <label className="space-y-1.5 text-sm font-semibold">Phạm vi bài kiểm tra
                  <select className="block h-10 w-full min-w-0 rounded-lg border bg-background px-3 font-normal"
                    disabled={!courseId || lessonQuery.isLoading} value={lessonId}
                    onChange={e=>void changeTarget(courseId,e.target.value)}>
                    <option value="">{lessonQuery.isLoading ? 'Đang tải bài học…' : 'Toàn khóa học'}</option>
                    {lessonId && !chosenLesson && <option disabled value={lessonId}>{lessonQuery.isLoading ? 'Đang tải…' : 'Bài học không khả dụng'}</option>}
                    {lessonList.map((lesson,index)=><option key={lesson.id} value={lesson.id}>{index+1}. {lesson.title}</option>)}
                  </select>
                </label>
              </div>
              {courseError && <p role="alert">Chưa tải được khóa học. <button className="underline" onClick={()=>setRetry(n=>n+1)}>Thử lại</button></p>}
              {!courseError && !courseLoading && !coursesList.length && <Link className="block text-sm font-medium text-primary underline" href="/courses/create">Soạn khóa học đầu tiên để tạo đề</Link>}
              {lessonQuery.isError && <p role="alert">Chưa tải được bài học. <button className="underline" onClick={()=>void lessonQuery.refetch()}>Thử lại</button></p>}
              {source.trim() && <Button type="button" size="sm" variant="outline" onClick={async()=>{
                if (!content.trim() || await confirmAction('Thay nội dung đang nhập bằng nội dung đã lưu?')) setContent(source)
              }}>{lessonId ? 'Dùng bài đọc và phụ đề' : 'Dùng mô tả khóa học'}</Button>}
            {/* Tải tài liệu bài giảng → AI bóc tách & nhúng pgvector */}
            <div className="rounded-lg border border-dashed border-brand-200 dark:border-brand-800 bg-brand-50/50 dark:bg-brand-950/60 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-brand-100 dark:border-brand-800 bg-card text-brand-600 dark:text-brand-300 shadow-sm">
                    <FileUp className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground">
                      Tải tài liệu bài giảng (PDF / DOCX / PPTX)
                    </p>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      Tệp sẽ được lưu trong bài học. Hãy kiểm tra phần văn bản trích xuất bên dưới trước khi tạo đề.
                    </p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.docx,.pptx"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleDocumentUpload(file);
                      e.target.value = '';
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={blocked || !chosenLesson}
                    title={lessonId ? 'Chọn tệp PDF/DOCX/PPTX' : 'Chọn Bài học liên kết trước'}
                  >
                    {uploadState === 'uploading' ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Đang số hóa...
                      </>
                    ) : (
                      <>
                        <UploadCloud className="h-3.5 w-3.5" /> Chọn tệp
                      </>
                    )}
                  </Button>
                  {uploadInfo && (
                    <button
                      type="button"
                      onClick={() => {
                        setUploadInfo(null);
                        setUploadState('idle');
                      }}
                      className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-card hover:text-secondary-foreground"
                      aria-label="Bỏ thông tin tệp vừa tải"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {uploadInfo && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-300" />
                  <span className="min-w-0 break-all">
                    <FileText className="mr-1 inline h-3 w-3 align-text-bottom" />
                    <strong>{uploadInfo.filename}</strong> · {uploadInfo.pages} trang ·{' '}
                    {uploadInfo.chunks} đoạn nội dung đã xử lý.
                  </span>
                </div>
              )}

              {uploadError && (
                <div className="mt-3 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{uploadError}</span>
                </div>
              )}

              {!lessonId && (
                <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                  Chọn một bài học ở trên để tải tệp. Bạn cũng có thể nhập nội dung trực tiếp.
                </p>
              )}
            </div>

            <form onSubmit={handleGenerate} className="space-y-5">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-sm font-semibold text-foreground" htmlFor="quiz-source">
                    Nội dung dùng để tạo đề
                  </label>
                  <span className="text-xs text-muted-foreground">{content.length} ký tự{content.length > 30000 && " · AI lấy mẫu từ đầu đến cuối, tối đa 30.000 ký tự"}</span>
                </div>
                <Textarea
                  id="quiz-source" rows={5}
                  required
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Dán nội dung giáo trình, bài giảng, hoặc bản tóm tắt bài học vào đây..."
                  className="text-xs leading-relaxed sm:text-sm"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="numQuestions" className="mb-1.5 block text-sm font-semibold text-foreground">
                    Số câu hỏi
                  </label>
                  <select
                    id="numQuestions" value={numQuestions}
                    onChange={(e) => setNumQuestions(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-input bg-background px-3.5 text-xs font-medium text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value={3}>3 câu hỏi (Khảo sát nhanh)</option>
                    <option value={5}>5 câu hỏi (Củng cố bài học)</option>
                    <option value={10}>10 câu hỏi (Kiểm tra 15 phút)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-foreground" htmlFor="difficulty">
                    Độ khó
                  </label>
                  <select
                    id="difficulty" value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="h-10 w-full rounded-lg border border-input bg-background px-3.5 text-xs font-medium text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="Mixed">Hỗn hợp (Nhận biết - Thông hiểu - Vận dụng)</option>
                    <option value="Easy">Dễ (Nhận biết &amp; Nhớ lại)</option>
                    <option value="Medium">Trung bình (Thông hiểu &amp; Áp dụng)</option>
                    <option value="Hard">Khó (Phân tích &amp; Đánh giá)</option>
                  </select>
                </div>

              </div>

              <div className="flex justify-end pt-2">
                <Button
                  type="submit"
                  variant="success"
                  size="lg"
                  disabled={blocked || !content.trim()}
                >
                  {isLoading ? (
                    <>
                      <div className="h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      Đang tạo câu hỏi…
                    </>
                  ) : (
                    <>
                      <Sparkles />
                      Tạo đề bằng AI
                    </>
                  )}
                </Button>
              </div>
            </form>
            </fieldset>
          </CardContent>
        </Card>

        {/* ── Generated Quiz Result Section ── */}
        {generatedQuiz && (
          <Card id="quiz-preview" tabIndex={-1} className="scroll-mt-24 min-w-0 space-y-6 2xl:sticky 2xl:top-20 2xl:max-h-[calc(100dvh-6rem)] 2xl:overflow-auto rounded-lg shadow-md">
            <CardContent className="space-y-4 p-4 sm:p-5">
              {/* Header Result */}
              <div className="flex flex-wrap justify-between gap-4 border-b border-border pb-5 sm:flex-row sm:items-center">
                <div>
                  <div className="mb-1 flex items-center gap-2">
                    <Badge variant="success" className="text-xs font-bold">
                      Bản xem trước
                    </Badge>
                    <span className="text-xs text-muted-foreground">• {generatedQuiz.total_questions} câu hỏi</span>
                    <span className="text-xs text-muted-foreground">• Cấp độ: {generatedQuiz.difficulty_level}</span>
                  </div>
                  <h2 className="text-lg font-semibold text-foreground">{generatedQuiz.title}</h2>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={handleCopy}>
                    {copied ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300" /> Đã sao chép!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Sao chép bộ đề
                      </>
                    )}
                  </Button>

                  <Button variant="default" size="sm" disabled={blocked || savedSuccess || changed} onClick={handleSaveToCourse}>
                    {saving ? 'Đang lưu…' : savedSuccess ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> Đã lưu vào ngân hàng!
                      </>
                    ) : (
                      <>
                        <Save className="h-3.5 w-3.5" /> Lưu vào ngân hàng đề
                      </>
                    )}
                  </Button>
                </div>
              </div>

              <p className="break-words text-sm text-muted-foreground">Nơi lưu · {chosenCourse?.title} / {chosenLesson?.title ?? 'Toàn khóa học'}</p>
              {changed && <div role="status" className="space-y-2 rounded-lg border border-amber-500/50 p-3 text-sm">
                <p>Nguồn hoặc cấu hình đã thay đổi. Hãy tạo lại đề để dùng thay đổi mới.</p>
                <Button size="sm" variant="outline" disabled={working} onClick={()=>{
                  setContent(sourceAtGeneration.content)
                  setDifficulty(sourceAtGeneration.difficulty)
                  setNumQuestions(sourceAtGeneration.numQuestions)
                }}>Khôi phục nội dung đã dùng</Button>
              </div>}
              {/* Banner Thông báo Lưu Thành Công vào Ngân Hàng Đề Thi */}
              {savedSuccess && (
                <div className="flex flex-col justify-between gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 sm:flex-row sm:items-center">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white">
                      <CheckCircle2 className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-emerald-900 dark:text-emerald-300">
                        Đã lưu thành công bộ đề vào Ngân hàng đề thi!
                      </h4>
                      <p className="text-xs text-emerald-700 dark:text-emerald-300">
                        Mở ngân hàng đề để kiểm tra thời gian và điều kiện làm bài.
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button asChild variant="success" size="sm">
                      <Link href="/quiz/bank">
                        <Layers className="h-3.5 w-3.5" />
                        <span>Xem trong Ngân hàng đề</span>
                      </Link>
                    </Button>
                    {savedQuizId && (
                      <Button asChild variant="outline" size="sm" className="text-emerald-700 dark:text-emerald-300">
                        <Link href={'/quiz/bank?try=' + savedQuizId} target="_blank">
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Làm thử đề</span>
                        </Link>
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {/* Questions List */}
              <div className="space-y-4">
                {generatedQuiz.questions.map((q) => (
                  <div
                    key={q.question_number}
                    className="space-y-3.5 rounded-lg border border-border/80 bg-muted/40 p-5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-primary text-xs font-bold text-white">
                          {q.question_number}
                        </span>
                        <h3 className="text-sm font-bold leading-snug text-foreground">
                          {q.question_text}
                        </h3>
                      </div>

                      {q.difficulty && (
                        <Badge variant="secondary" className="shrink-0 rounded-md text-xs font-semibold">
                          {q.difficulty}
                        </Badge>
                      )}
                    </div>

                    {/* 4 Options */}
                    <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isCorrect = opt.key === q.correct_option;
                        return (
                          <div
                            key={opt.key}
                            className={`flex items-center justify-between rounded-lg border p-3 text-xs transition ${
                              isCorrect
                                ? 'border-emerald-500/40 bg-emerald-500/10 font-semibold text-emerald-900 dark:text-emerald-300'
                                : 'border-border bg-card text-foreground/80'
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span
                                className={`flex h-5 w-5 items-center justify-center rounded-md text-xs font-bold ${
                                  isCorrect
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-muted text-foreground/70'
                                }`}
                              >
                                {opt.key}
                              </span>
                              <span>{opt.text}</span>
                            </div>

                            {isCorrect && (
                              <Badge
                                variant="success"
                                className="rounded px-1.5 py-0.5 text-xs font-bold uppercase"
                              >
                                Đáp án đúng
                              </Badge>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {/* Explanation */}
                    <div className="space-y-1 rounded-lg border border-border bg-card p-3 text-xs text-muted-foreground">
                      <span className="flex items-center gap-1 text-xs font-bold text-primary">
                        <CheckCircle2 className="h-3.5 w-3.5 text-primary" />
                        Giải thích sư phạm chi tiết:
                      </span>
                      <p className="leading-relaxed">{q.explanation}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}
        </div>
      </main>
    </div>
  );
}
