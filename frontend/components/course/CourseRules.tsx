"use client"

import { useEffect, useState, type FormEvent } from 'react'
import { useSearchParams } from 'next/navigation'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ClipboardCheck, GraduationCap, Settings2, UserCheck } from 'lucide-react'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'
import { confirmAction, requestReason } from '@/components/ui/action-dialog'
import { ActionFeedback, EditorDialog } from '@/components/ui/workspace-action'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/lib/auth-context'
import api from '@/lib/api'

type Rules = {
  required_lessons: number[]
  optional_quizzes?: number[]
  minimum_grade: number
  certificate_enabled: boolean
  approval_required: boolean
  enrollment_limit?: number
  enrollment_deadline?: string
  prerequisite_id?: number
}
type Data = {
  rules: Rules
  lessons: {id: number; title: string}[]
  quizzes?: {id:number; title:string; lessonId:number|null}[]
  pendingCount: number
}
type RecordItem = {id: number; name: string} & (
  {requestedAt: string} | {code: string; issued: string; revoked?: string; reason?: string}
)
type RecordPage = {data: RecordItem[]; nextOffset: number | null}
type Essay = {id: number; title: string; student: string; submittedAt: string; quiz: number; essays: {id: number; text: string; answer: string}[]}
type EssayPage = {total: number; data: Essay[]; nextOffset: number | null}
const panels = {
  settings: ['Điều kiện khóa học', Settings2],
  admissions: ['Duyệt ghi danh', UserCheck],
  essays: ['Chấm tự luận', ClipboardCheck],
  certificates: ['Chứng nhận', GraduationCap],
} as const
type Panel = keyof typeof panels

function localDate(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function CourseRules({id, openAdmission, locked, lessonCount, onSaved}: {
  id: string; openAdmission: boolean; locked: boolean; lessonCount: number; onSaved?: () => void
}) {
  const {user} = useAuth()
  const [panel, change] = useState<Panel>()
  const [error, fail] = useState('')
  const [busy, lock] = useState(false)
  const [notice, tell] = useState('')
  const [term, search] = useState('')
  const [selected, pick] = useState<number | null>()
  const apiRoot = '/api/v1/courses/' + id
  const root = apiRoot + '/curriculum'
  const rules = useQuery({queryKey: ['course-rules', id, user?.id, lessonCount], enabled: !!user,
    queryFn: async () => (await api.get<Data>(root + '/rules?summary=true')).data, refetchOnWindowFocus: false})
  const client = useQueryClient()
  const target = useSearchParams().get('essay') || ''
  const focus = /^[1-9]\d{0,9}$/.test(target) ? Number(target) : undefined
  const [dirty, markDirty] = useState<number[]>([])
  const queuePath = apiRoot + '/quizzes/reviews/pending/list'
  const count = useQuery({queryKey: ['essay-count', id, user?.id], enabled: !!user && !locked,
    queryFn: async () => (await api.get<EssayPage>(queuePath, {params: {page_size: 0}})).data.total})
  const essays = useInfiniteQuery({
    queryKey: ['essay-queue', id, user?.id, focus], enabled: !!user && !locked && panel === 'essays',
    initialPageParam: 0, refetchOnWindowFocus: false, staleTime: 0,
    queryFn: async ({pageParam, signal}) => (await api.get<EssayPage>(queuePath,
      {params: {page_size: 10, offset: pageParam, focus}, signal})).data,
    getNextPageParam: page => page.nextOffset,
  })
  const submissions = essays.data?.pages.flatMap(page => page.data) ?? []
  async function closePanel() {
    if (dirty.length && !await confirmAction('Bỏ điểm và nhận xét chưa công bố?')) return
    markDirty([])
    change(undefined)
    if (location.hash === '#essays') {
      const url = new URL(location.href)
      url.searchParams.delete('essay')
      url.hash = ''
      window.history.replaceState(null, '', url)
    }
  }
  const [filter, setFilter] = useState('')
  const records = useInfiniteQuery({
    queryKey: ['course-records', id, user?.id, panel, filter], initialPageParam: 0, staleTime: 0,
    enabled: !!user && !locked && (panel === 'admissions' || panel === 'certificates'),
    queryFn: async ({pageParam, signal}) => (await api.get<RecordPage>(root + '/records',
      {params:{kind:panel, offset:pageParam, q:filter}, signal})).data,
    getNextPageParam: page => page.nextOffset,
  })
  const entries = records.data?.pages.flatMap(page => page.data) ?? []
  const data = rules.data
  const rule = data?.rules
  const prerequisite = selected === undefined ? rule?.prerequisite_id : selected
  const choices = useQuery({queryKey: ['prerequisite', term], enabled: panel === 'settings',
    queryFn: async () => (await api.get<{data: {id: string; title:string}[]}>('/api/v1/courses', {params:{search: term,limit:20}})).data.data})
  useEffect(() => {
    function openPanel() {
      if (locked) return
      if (location.hash === '#completion-rules') change('settings')
      if (location.hash === '#essays') change('essays')
      if (location.hash === '#rules' && openAdmission) change('admissions')
    }
    openPanel()
    window.addEventListener('hashchange', openPanel)
    return () => window.removeEventListener('hashchange', openPanel)
  }, [id, locked, openAdmission, focus])
  async function save(action: () => Promise<unknown>, message: string, close = false) {
    if (busy) return
    lock(true); fail(''); tell('')
    try {
      await action()
      if (close) onSaved?.()
      if (panel === 'essays') {
        await Promise.all([count.refetch(), essays.refetch(),
          client.invalidateQueries({queryKey: ['instructor-dashboard-stats']})])
      } else if (panel === 'admissions' || panel === 'certificates') {
        await Promise.all([records.refetch(), rules.refetch(),
          client.invalidateQueries({queryKey:['instructor-dashboard-stats']})])
      } else await rules.refetch()
      if (close) change(undefined)
      tell(message)
    } catch(err) { fail(apiMessage(err)) } finally { lock(false) }
  }
  async function settings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!data || !rule) return
    const form = new FormData(event.currentTarget)
    const selected = new Set(form.getAll('requiredQuiz').map(Number))
    const optional = data.quizzes?.filter(q => !selected.has(q.id)).map(q => q.id)
    if (optional && JSON.stringify(optional) !== JSON.stringify(rule.optional_quizzes) &&
        !await confirmAction('Thay đổi đề bắt buộc sẽ tính lại điều kiện hoàn thành và điểm tổng kết cho học viên hiện tại. Bài nộp vẫn được giữ. Lưu thay đổi?')) return
    void save(() => api.put(root + '/rules', {
      optional_quizzes: optional,
      minimum_grade: Number(form.get('minimum')), certificate_enabled: form.has('enabled'),
      required_lessons: form.getAll('lesson').map(Number), approval_required: form.has('approval'),
      enrollment_limit: Number(form.get('limit')) || null, prerequisite_id: prerequisite || null,
      enrollment_deadline: form.get('deadline') ? new Date(String(form.get('deadline'))).toISOString() : null,
    }), 'Đã cập nhật điều kiện khóa học.', true)
  }
  if (locked) return <section id="rules" aria-label="Điều kiện khóa học" className="scroll-mt-24 rounded-xl border bg-card p-4 text-sm">
    {rules.isError ? <Button variant="outline" onClick={() => rules.refetch()}>Tải lại điều kiện khóa học</Button>
    : !rule ? <p role="status">Đang tải điều kiện khóa học…</p>
    : <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 [&_dt]:text-xs [&_dt]:text-muted-foreground [&_dd]:mt-1 [&_dd]:font-medium">
      <div><dt>Đề bắt buộc</dt><dd>{(data.quizzes?.length ?? 0) - (rule.optional_quizzes?.length ?? 0)} / {data.quizzes?.length ?? 0}</dd></div>
      <div><dt>Bài bắt buộc</dt><dd>{rule.required_lessons.length} / {lessonCount}</dd></div>
      <div><dt>Điểm tối thiểu</dt><dd>{Number(rule.minimum_grade) > 0 ? rule.minimum_grade + ' / 10' : 'Không yêu cầu'}</dd></div>
      <div><dt>Chứng nhận</dt><dd>{rule.certificate_enabled ? 'Có cấp' : 'Không cấp'}</dd></div>
      <div><dt>Giới hạn ghi danh</dt><dd>{rule.enrollment_limit ? rule.enrollment_limit + ' học viên' : 'Không giới hạn'}</dd></div>
    </dl>}
  </section>
  return <section id="rules" className="scroll-mt-24 rounded-xl border bg-card p-4">
    <div className="flex flex-wrap items-center gap-2">
      {(Object.keys(panels) as Panel[]).map(key => {
        const [label, Icon] = panels[key]
        const badge = key === 'essays' ? count.data : key === 'admissions' ? data?.pendingCount : 0
        if (key === 'admissions' && !openAdmission && !badge) return null
        return <Button key={key} size="sm" variant="outline" disabled={locked} onClick={() => {
          pick(undefined); search(''); setFilter(''); change(key); tell(''); fail('')
        }}><Icon size={16}/>{label}{badge ? ` (${badge})` : ''}</Button>
      })}
    </div>
    {notice && !panel && <ActionFeedback message={notice}/>}
    {panel && <EditorDialog title={panels[panel][0]} busy={busy} close={() => void closePanel()}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-primary">{notice}</p>}
      {panel !== 'essays' && rules.isPending && <p>Đang tải…</p>}
      {panel !== 'essays' && rules.isError && <Button onClick={() => rules.refetch()}>Tải lại điều kiện</Button>}
      {panel === 'settings' && data && rule && <form onSubmit={settings} className="space-y-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Hạn ghi danh (giờ thiết bị)<input className={fieldClass} type="datetime-local" name="deadline" defaultValue={localDate(rule.enrollment_deadline)}/></label>
          <label>Số học viên tối đa<input className={fieldClass} name="limit" type="number" min={1} max={1000000} placeholder="Không giới hạn" defaultValue={rule.enrollment_limit ?? ''}/></label>
          {openAdmission && <label><input type="checkbox" name="approval" defaultChecked={rule.approval_required}/> Duyệt ghi danh trước khi học</label>}
        </div>
        <div className="space-y-2"><label>Khóa tiên quyết<input type="search" value={term} onChange={e => search(e.target.value)} placeholder="Tìm tên khóa học" className={fieldClass}/></label>
          <select className={fieldClass} aria-label="Chọn khóa tiên quyết" value={prerequisite || ''} onChange={e => pick(Number(e.target.value) || null)}>
            <option value="">Không yêu cầu</option>
            {prerequisite && !choices.data?.some(x => Number(x.id) === prerequisite) && <option value={prerequisite}>Khóa #{prerequisite}</option>}
            {choices.data?.filter(x => String(x.id) !== id).map(x => <option key={x.id} value={x.id}>{x.title}</option>)}
          </select>
          {choices.isError && <p role="alert">Không thể tải danh sách khóa học.</p>}
        </div>
        <fieldset className="space-y-2"><legend className="font-medium">Bài bắt buộc</legend>
          <p className="text-muted-foreground">Bỏ chọn những bài học thêm. Cần hoàn thành mọi bài bắt buộc, đạt từng đề bắt buộc và có điểm các bài tập chưa được miễn.</p>
          <div className="max-h-40 space-y-2 overflow-auto">{data.lessons.map(x => <label key={x.id} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" value={x.id} name="lesson" defaultChecked={rule.required_lessons.includes(x.id)}/>{x.title}
          </label>)}</div>
        </fieldset>
        {!!data.quizzes?.length && <fieldset className="space-y-2">
          <legend className="font-medium">Đề kiểm tra bắt buộc</legend>
          <p className="text-muted-foreground">Bỏ chọn để chuyển thành đề tự luyện. Đề tự luyện vẫn mở cho học viên và được loại khỏi điểm tổng kết.</p>
          <div className="max-h-48 space-y-2 overflow-auto">{data.quizzes.map(q => <label key={q.id} className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" name="requiredQuiz" value={q.id} defaultChecked={!rule.optional_quizzes?.includes(q.id)}/>
            <span>{q.title}<small className="block text-muted-foreground">{data.lessons.find(l => l.id===q.lessonId)?.title ?? 'Toàn khóa'}</small></span>
          </label>)}</div>
        </fieldset>}
        <label className="block">Điểm tổng kết tối thiểu (thang 10)<input className={fieldClass} type="number" name="minimum" required min={0} max={10} defaultValue={rule.minimum_grade}/></label>
        <p className="text-muted-foreground">Lớp có trọng số dùng điểm công bố. Các khóa còn lại lấy trung bình bài tập và đề thi. Khóa chỉ có bài học được xét theo tiến độ.</p>
        <label className="block"><input type="checkbox" name="enabled" defaultChecked={rule.certificate_enabled}/> Cấp chứng nhận khi đủ điều kiện</label>
        <p className="text-xs text-muted-foreground">Thay đổi sẽ áp dụng cho học viên hiện tại và khi xác thực chứng nhận đã cấp.</p>
        <Button disabled={busy}>Lưu điều kiện</Button>
      </form>}
      {(panel === 'admissions' || panel === 'certificates') && <>
        <form className="flex items-center gap-2" onSubmit={event => {
          event.preventDefault()
          const q = String(new FormData(event.currentTarget).get('q') || '').trim()
          if (q === filter) void records.refetch()
          else setFilter(q)
        }}>
          <input type="search" className={fieldClass} name="q" maxLength={100} disabled={busy}
            placeholder={panel === 'admissions' ? 'Tên học viên' : 'Tên học viên hoặc mã chứng nhận'} aria-label="Tìm hồ sơ"/>
          <Button variant="outline" disabled={busy}>Tìm</Button>
        </form>
        {records.isPending && <p role="status">Đang tải…</p>}
        {records.isError && <Button variant="outline" onClick={() => records.refetch()}>Tải lại danh sách</Button>}
        {records.isSuccess && !entries.length && <p className="text-sm text-muted-foreground">
          {filter ? 'Không có kết quả phù hợp.' : panel === 'admissions' ? 'Không có yêu cầu đang chờ.' : 'Chưa có chứng nhận nào được cấp.'}
        </p>}
        {entries.map(x => 'requestedAt' in x ? <div key={x.id} className="flex flex-wrap items-center gap-2 border-b pb-2">
          <div className="mr-auto min-w-0 break-words text-sm"><strong>{x.name} · #{x.id}</strong>
            <p className="text-xs text-muted-foreground">Gửi lúc {new Date(x.requestedAt).toLocaleString('vi-VN')}</p>
          </div>
          {[true,false].map(approve => <Button size="sm" key={String(approve)} variant={approve ? 'default' : 'outline'} disabled={busy || records.isFetching}
            onClick={async () => {
              if (!await confirmAction((approve ? 'Duyệt ghi danh cho ' : 'Từ chối ghi danh của ') + x.name + '?')) return
              await save(() => api.post(root + '/requests/' + x.id, {approve, requestedAt:x.requestedAt}),
                approve ? 'Đã ghi danh cho ' + x.name + '.' : 'Đã từ chối yêu cầu.')
            }}>{approve ? 'Duyệt' : 'Từ chối'}</Button>)}
        </div> : <div key={x.id} className="space-y-1 border-b pb-3 text-sm">
          <strong>{x.name} · {new Date(x.issued).toLocaleDateString('vi-VN')}</strong>
          <p className="break-all text-xs text-muted-foreground">{x.code}</p>
          {x.revoked ? <p>Đã thu hồi · {x.reason}</p> : <Button variant="outline" size="sm" disabled={busy} onClick={async () => {
            const reason = await requestReason('Nhập lý do thu hồi chứng nhận của ' + x.name)
            if (reason) await save(() => api.post(root + '/certificates/' + x.id + '/revoke', {reason}), 'Đã thu hồi chứng nhận.')
          }}>Thu hồi</Button>}
        </div>)}
        {records.hasNextPage && <Button variant="outline" disabled={busy || records.isFetching}
          onClick={() => void records.fetchNextPage()}>Xem thêm</Button>}
      </>}
      {panel === 'essays' && <>
        {essays.isPending && <p>Đang tải…</p>}
        {essays.isError && !essays.isFetchNextPageError && <Button onClick={() => essays.refetch()}>Tải lại bài nộp</Button>}
        {essays.isSuccess && !submissions.length && <p>Không còn bài tự luận chờ chấm.</p>}
        {!!submissions.length && <p className="text-xs text-muted-foreground">
          {focus && submissions[0].id !== focus && !notice && 'Bài trong thông báo không còn chờ chấm. '}
          Đang hiển thị {submissions.length} / {essays.data?.pages[0].total} bài
        </p>}
        {submissions.map(x => <details key={x.id} open={x.id === focus} className="border-b pb-3 text-sm">
          <summary className="cursor-pointer break-words font-medium">{x.student} · {x.title}
            <span className="block mt-1 text-xs text-muted-foreground">Nộp lúc {new Date(x.submittedAt).toLocaleString('vi-VN')}</span>
          </summary>
          <form className="mt-3 space-y-3" onChange={() => markDirty(ids => ids.includes(x.id) ? ids : [...ids, x.id])} onSubmit={async e => {
            e.preventDefault()
            const form = new FormData(e.currentTarget)
            if (!String(form.get('feedback') || '').trim()) {
              fail('Nhập nhận xét trước khi công bố điểm.')
              return
            }
            if (!await confirmAction('Công bố điểm và nhận xét cho ' + x.student + '?')) return
            await save(async () => {
              await api.post(`${apiRoot}/quizzes/${x.quiz}/reviews/${x.id}`, {
                marks: Object.fromEntries(x.essays.map(q => [q.id, Number(form.get(String(q.id)))])), feedback: form.get('feedback')
              })
              markDirty(ids => ids.filter(id => id !== x.id))
            }, 'Đã công bố kết quả cho ' + x.student + '.')
          }}>
            <fieldset disabled={busy} className="min-w-0 space-y-3">
            {x.essays.map(q => <div key={q.id} className="space-y-2"><strong>{q.text}</strong>
              <p className="whitespace-pre-wrap break-words rounded bg-muted p-3">{q.answer || 'Không trả lời'}</p>
              <label>Điểm câu này / 10<input className={fieldClass} type="number" name={String(q.id)} min="0" max="10" step="0.1" required/></label>
            </div>)}
            <label className="block">Nhận xét<textarea required name="feedback" className={fieldClass} maxLength={2000}/></label>
            <Button disabled={busy || essays.isFetching}>Công bố điểm</Button>
            </fieldset>
          </form>
        </details>)}
        {essays.hasNextPage && <Button variant="outline" disabled={busy || essays.isFetching}
          onClick={() => void essays.fetchNextPage()}>
          {essays.isFetchingNextPage ? 'Đang tải…' : essays.isFetchNextPageError ? 'Thử tải lại' : 'Xem thêm bài nộp'}
        </Button>}</>}
    </EditorDialog>}
  </section>
}
