'use client'

import { ActionFeedback, EditorDialog, Reveal } from '@/components/ui/workspace-action'
import { FilterWorkspace } from '@/components/layout/FilterWorkspace'
import { useState, type FormEvent } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'
import { TeachingCourseSelect, useTeachingCurriculum, type CourseChoice } from '@/components/course/TeachingCourseSelect'
import { Button } from '@/components/ui/button'
import { ErrorState } from '@/components/ui/empty-state'
import { PageHeader } from '@/components/ui/page-header'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

const endpoint = '/api/v1/question-bank'
const keys = ['A', 'B', 'C', 'D']
const difficulties = { easy: 'Dễ', medium: 'Trung bình', hard: 'Khó' }
const levels = { remember: 'Ghi nhớ', understand: 'Hiểu', apply: 'Vận dụng', analyze: 'Phân tích',
  evaluate: 'Đánh giá', create: 'Sáng tạo' }
const statuses = { draft: 'Bản nháp', approved: 'Đã duyệt', archived: 'Lưu trữ' }
const panel = 'space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5'
const kinds = { single: 'Một đáp án', multiple: 'Nhiều đáp án', boolean: 'Đúng / Sai', fill: 'Điền khuyết', short: 'Trả lời ngắn', essay: 'Tự luận' }
type Content = { kind?: keyof typeof kinds; question_text: string; explanation: string; options: { key: string; text: string }[]; correct_answer: string }
type Question = {
  id: number; course_id: number; course_title: string; section_id?: number; difficulty: keyof typeof difficulties
  bloom: keyof typeof levels; status: keyof typeof statuses; shared: boolean; tags: string[]; version: number
  content: Content; can_edit: boolean; source: 'manual' | 'ai'
}
type Page<T> = { data: T[]; nextBefore: number | null }

export default function QuestionBank() {
  const { user } = useAuth()
  const cache = useQueryClient()
  const [edited, setEdited] = useState<Question | 'new'>()
  const [shown, setShown] = useState<number>()
  const [difficulty, setDifficulty] = useState('')
  const [bloom, setBloom] = useState('')
  const [state, setState] = useState('')
  const [filterCourse, setFilterCourse] = useState<CourseChoice>()
  const [section, setSection] = useState('')
  const [selected, setSelected] = useState<Question[]>([])
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')
  const curriculum = useTeachingCurriculum(filterCourse?.id)
  const questions = useInfiniteQuery({
    queryKey: ['question-bank', user?.id, difficulty, bloom, state, filterCourse?.id, section],
    initialPageParam: null as number | null,
    enabled: Boolean(user && user.role !== 'student'),
    queryFn: async ({ pageParam }) => (await api.get<Page<Question>>(endpoint, { params: {
      before: pageParam, difficulty: difficulty || undefined, bloom: bloom || undefined, status: state || undefined,
      course_id: filterCourse?.id, section_id: section || undefined,
    } })).data,
    getNextPageParam: (page) => page.nextBefore,
  })
  const rows = questions.data?.pages.flatMap((page) => page.data) ?? []
  async function saved(text: string) {
    setEdited(undefined); setNotice(text)
    await cache.invalidateQueries({ queryKey: ['question-bank'] })
  }
  return <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-5 lg:p-6">
    <PageHeader title="Ngân hàng câu hỏi" description="Quản lý câu hỏi và bài tự luận và tái sử dụng câu hỏi đã duyệt trong đề kiểm tra." />
    <div className="flex flex-wrap gap-2">
      <Button onClick={() => { setNotice(''); setEdited('new') }}>Thêm câu hỏi</Button>
      <Button variant="outline" disabled={!selected.length} onClick={() => { setNotice(''); setCreating(true) }}>Tạo đề từ câu đã chọn ({selected.length})</Button>
    </div>
    {notice && <ActionFeedback message={notice} />}
    {edited && <QuestionEditor key={edited === 'new' ? 'new' : edited.id} item={edited === 'new' ? undefined : edited}
      close={() => setEdited(undefined)} saved={() => saved('Đã lưu phiên bản câu hỏi.')} />}
    {creating && <QuizFromBank questions={selected} close={() => setCreating(false)} saved={async () => {
      setSelected([]); setCreating(false); await saved('Đã tạo đề kiểm tra.')
    }} />}
      <FilterWorkspace filters={<>
      <div className="grid items-end gap-3 md:grid-cols-2">
        <TeachingCourseSelect value={filterCourse} onChange={(picked) => { setFilterCourse(picked); setSection('') }} />
        <label className="self-end space-y-1 text-sm font-medium">Chương
          <select className={fieldClass} value={section} onChange={(event) => setSection(event.target.value)} disabled={!filterCourse || curriculum.isError}>
            <option value="">Tất cả chương</option>
            {curriculum.data?.sections.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
        </label>
      </div>
      <div className="grid items-end gap-3 md:grid-cols-2">
        <Filter name="Độ khó" choices={difficulties} value={difficulty} change={setDifficulty} />
        <Filter name="Bloom" choices={levels} value={bloom} change={setBloom} />
        <Filter name="Trạng thái" choices={statuses} value={state} change={setState} />
      </div>
      </>}>
      <section className={panel}>
      {questions.isPending && <p role="status">Đang tải ngân hàng câu hỏi…</p>}
      {questions.isError && <ErrorState message={apiMessage(questions.error)} actionLabel="Tải lại" onAction={() => void questions.refetch()} />}
      {questions.data && !rows.length && <p className="text-sm text-muted-foreground">Chưa có câu hỏi phù hợp.</p>}
      <ul className="divide-y divide-border">{rows.map((row) => <li className="space-y-2 py-3" key={row.id}>
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1" disabled={row.status !== 'approved' || (selected.length >= 100 && !selected.some((item) => item.id === row.id))}
            checked={selected.some((item) => item.id === row.id)} onChange={(event) => setSelected((previous) =>
              event.target.checked ? [...previous, row] : previous.filter((item) => item.id !== row.id))} />
          <span className="whitespace-pre-wrap break-words font-medium">{row.content.question_text}</span>
        </label>
        <p className="text-xs text-muted-foreground">{row.course_title} · {kinds[row.content.kind || 'single']} · {difficulties[row.difficulty]} · {levels[row.bloom]} · {statuses[row.status]} · v{row.version}{row.shared ? ' · Dùng chung' : ''}</p>
        {row.tags.length > 0 && <p className="text-xs text-muted-foreground">{row.tags.join(' · ')}</p>}
        {row.can_edit && <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => { setNotice(''); setEdited(row) }}>Chỉnh sửa</Button>
          <Button size="sm" variant="ghost" aria-expanded={shown === row.id}
            onClick={() => setShown(shown === row.id ? undefined : row.id)}>Lịch sử phiên bản</Button>
        </div>}
        {shown === row.id && <Reveal><History id={row.id} /></Reveal>}
      </li>)}</ul>
      {questions.hasNextPage && <Button variant="outline" disabled={questions.isFetchingNextPage} onClick={() => void questions.fetchNextPage()}>Tải thêm</Button>}
    </section>
      </FilterWorkspace>
  </div>
}

function Filter({ name, choices, value, change }: { name: string; choices: Record<string, string>; value: string; change: (value: string) => void }) {
  return <label className="space-y-1 text-sm font-medium">{name}
    <select className={fieldClass} value={value} onChange={(event) => change(event.target.value)}>
      <option value="">Tất cả</option>{Object.entries(choices).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select>
  </label>
}

function History({ id }: { id: number }) {
  const { user } = useAuth()
  const history = useInfiniteQuery({
    queryKey: ['question-versions', user?.id, id], initialPageParam: null as number | null,
    queryFn: async ({ pageParam }) => (await api.get<Page<{ version: number; content: Content; source: string }>>(`${endpoint}/${id}/versions`, { params: { before: pageParam } })).data,
    getNextPageParam: (page) => page.nextBefore,
    staleTime: 0,
  })
  return <div className="space-y-2 rounded-md bg-muted p-3 text-sm">
    {history.isPending && <p role="status">Đang tải lịch sử…</p>}
    {history.isError && <ErrorState message={apiMessage(history.error)} />}
    {history.data?.pages.flatMap((page) => page.data).map((version) => <details key={version.version}>
      <summary className="cursor-pointer">Phiên bản {version.version} · {version.source === 'ai' ? 'AI' : 'Giảng viên'}</summary>
      <p className="mt-1 whitespace-pre-wrap">{version.content.question_text}</p>
      <p>Đáp án {version.content.correct_answer} · {version.content.explanation}</p>
    </details>)}
    {history.hasNextPage && <Button size="sm" variant="outline" onClick={() => void history.fetchNextPage()}>Tải thêm phiên bản</Button>}
  </div>
}

function QuestionEditor({ item, close, saved }: { item?: Question; close: () => void; saved: () => Promise<void> }) {
  const [course, setCourse] = useState<CourseChoice | undefined>(item && { id: String(item.course_id), title: item.course_title })
  const [kind, setKind] = useState<keyof typeof kinds>(item?.content.kind || 'single')
  const choices = kind === 'boolean' ? ['A', 'B'] : ['single', 'multiple'].includes(kind) ? keys : []
  const [section, setSection] = useState(item?.section_id ? String(item.section_id) : '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const curriculum = useTeachingCurriculum(course?.id)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true); setError('')
    const payload = { course_id: Number(course?.id), section_id: section ? Number(section) : null,
      difficulty: form.get('difficulty'), bloom: form.get('bloom'), status: form.get('status'), shared: form.has('shared'),
      tags: Array.from(new Set(String(form.get('tags')).split(',').map((tag) => tag.trim()).filter(Boolean))),
      source: item?.source ?? 'manual',
      content: { kind, question_text: form.get('question'), explanation: form.get('explanation'), correct_answer: form.getAll('answer').join(','),
        options: choices.map((key) => ({ key, text: kind === 'boolean' ? (key === 'A' ? 'Đúng' : 'Sai') : form.get(key) })) } }
    try {
      if (item) await api.put(`${endpoint}/${item.id}`, payload)
      else await api.post(endpoint, payload)
      await saved()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }
  return <EditorDialog busy={busy} close={close} title={item ? 'Chỉnh sửa câu hỏi' : 'Câu hỏi mới'}>
    <form className="space-y-4" onSubmit={save}>
    {item ? <p className="text-sm">{item.course_title}</p> :
      <TeachingCourseSelect value={course} onChange={(chosen) => { setCourse(chosen); setSection('') }} />}
    <label className="block space-y-1 text-sm font-medium">Chương học<select className={fieldClass} value={section} disabled={!course || curriculum.isError} onChange={(event) => setSection(event.target.value)}>
      <option value="">Không gắn chương</option>{curriculum.data?.sections.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.title}</option>)}
    </select></label>
    <label className="block space-y-1 text-sm font-medium">Nội dung câu hỏi
      <textarea className={fieldClass} name="question" rows={3} required maxLength={4000} defaultValue={item?.content.question_text} />
    </label>
    <label className="block text-sm font-medium">Loại câu hỏi
      <select className={fieldClass} value={kind} onChange={e => setKind(e.target.value as keyof typeof kinds)}>
        {Object.entries(kinds).map(([k,label]) => <option key={k} value={k}>{label}</option>)}
      </select>
    </label>
    {choices.length > 0 ? <fieldset key={kind} className="space-y-2 text-sm"><legend>Chọn {kind === 'multiple' ? 'ít nhất hai phương án đúng' : 'một phương án đúng'}</legend>
      {choices.map(key => <div key={key} className="flex items-center gap-2">
        <label className="flex items-center gap-2"><input type={kind === 'multiple' ? 'checkbox' : 'radio'} name="answer" value={key}
          required={kind !== 'multiple'} defaultChecked={item?.content.correct_answer.split(',').includes(key)}/>{kind === 'boolean' ? (key === 'A' ? 'Đúng' : 'Sai') : key}</label>
        {kind !== 'boolean' && <input aria-label={'Phương án ' + key} className={fieldClass} name={key} required maxLength={1000} defaultValue={item?.content.options.find(o => o.key === key)?.text}/>}
      </div>)}</fieldset> : kind === 'essay' ? <p className="text-sm">Giảng viên chấm theo thang 10 sau khi học viên nộp bài.</p> :
        <label className="block text-sm">Đáp án mẫu (bỏ qua hoa thường và khoảng trắng thừa)
          <input className={fieldClass} name="answer" maxLength={500} required defaultValue={item?.content.correct_answer}/>
        </label>}
    <div className="grid gap-2 sm:grid-cols-3">
      {[
        ['difficulty', 'Độ khó', difficulties, item?.difficulty], ['bloom', 'Bloom', levels, item?.bloom],
        ['status', 'Trạng thái', statuses, item?.status]].map(([name, label, choices, value]) =>
        <label className="space-y-1 text-sm font-medium" key={String(name)}>{String(label)}
          <select className={fieldClass} name={String(name)} defaultValue={String(value ?? Object.keys(choices!)[0])}>
            {Object.entries(choices!).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
          </select>
        </label>)}
    </div>
    <label className="block space-y-1 text-sm font-medium">Giải thích đáp án
      <textarea className={fieldClass} name="explanation" rows={2} required maxLength={4000} defaultValue={item?.content.explanation} />
    </label>
    <label className="block space-y-1 text-sm font-medium">Thẻ (cách nhau bằng dấu phẩy)
      <input name="tags" className={fieldClass} maxLength={400} defaultValue={item?.tags.join(', ')} />
    </label>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="shared" defaultChecked={item?.shared} /> Chia sẻ câu đã duyệt với giảng viên</label>
    {error && <ErrorState message={error} />}
    <div className="flex gap-2"><Button disabled={busy || !course}>Lưu phiên bản</Button><Button type="button" variant="outline" disabled={busy} onClick={close}>Hủy</Button></div>
    </form>
  </EditorDialog>
}

function QuizFromBank({ questions, close, saved }: { questions: Question[]; close: () => void; saved: () => Promise<void> }) {
  const [course, setCourse] = useState<CourseChoice>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const curriculum = useTeachingCurriculum(course?.id)
  return <EditorDialog busy={busy} close={close} title="Tạo đề từ ngân hàng">
    <form className="space-y-4" onSubmit={async (event) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const iso = (key: string) => form.get(key) ? `${form.get(key)}:00+07:00` : null
    setBusy(true); setError('')
    try {
      await api.post(`/api/v1/courses/${course?.id}/quizzes`, { title: form.get('title'), lesson_id: Number(form.get('lesson')) || null,
        opens_at: iso('opens'), closes_at: iso('closes'), time_limit: Number(form.get('minutes')) * 60 || null,
        max_attempts: Number(form.get('attempts')) || null, shuffle: form.has('shuffle'), pass_score: Number(form.get('pass')) / 100,
        bank_question_ids: questions.map((item) => item.id) })
      await saved()
    } catch (error) { setError(apiMessage(error)) } finally { setBusy(false) }
  }}>
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-sm">Lượt thi tối đa<input type="number" name="attempts" min={1} max={100} className={fieldClass} placeholder="Không giới hạn"/></label>
      <label className="text-sm">Điểm đạt (%)<input type="number" name="pass" min={0} max={100} defaultValue={60} required className={fieldClass}/></label>
      <label className="text-sm sm:col-span-2"><input type="checkbox" name="shuffle"/> Trộn câu hỏi và phương án theo từng lượt thi</label>
    </div>
    <ul className="list-disc space-y-1 break-words pl-5 text-sm">{questions.map((question) => <li key={question.id}>{question.content.question_text}</li>)}</ul>
    <TeachingCourseSelect value={course} onChange={setCourse} />
    <label className="block space-y-1 text-sm font-medium">Bài học<select key={course?.id} className={fieldClass} name="lesson">
      <option value="">Cấp khóa học</option>{curriculum.data?.lessons.map((lesson) => <option key={lesson.id} value={lesson.id}>{lesson.title}</option>)}
    </select></label>
    <label className="block space-y-1 text-sm font-medium">Tên đề<input name="title" className={fieldClass} required maxLength={512} /></label>
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="space-y-1 text-sm font-medium">Mở đề (UTC+7)<input name="opens" type="datetime-local" className={fieldClass} /></label>
      <label className="space-y-1 text-sm font-medium">Đóng đề (UTC+7)<input name="closes" type="datetime-local" className={fieldClass} /></label>
      <label className="space-y-1 text-sm font-medium">Thời lượng (phút)<input name="minutes" type="number" min={1} className={fieldClass} /></label>
    </div>
    {error && <ErrorState message={error} />}
    <div className="flex gap-2"><Button disabled={!course || busy}>Tạo đề</Button><Button type="button" variant="outline" onClick={close} disabled={busy}>Hủy</Button></div>
    </form>
  </EditorDialog>
}
