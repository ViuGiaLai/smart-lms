"use client"

import { scrollToFragment } from '@/lib/scrollToFragment'
import { useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

const labels = { assignments: 'Bài tập', quizzes: 'Kiểm tra', midterm: 'Giữa kỳ', final: 'Cuối khóa' } as const
type Group = keyof typeof labels
const groups = Object.keys(labels) as Group[]
type Weights = Record<Group, number>
type Policy = Weights & { midterm_quiz_id: number | null; final_quiz_id: number | null }
type Result = {
  total: number | null
  components: Record<Group, {
    score: number | null
    items: { id: number; title: string; score: number | null; reason?: string; state: 'graded' | 'missing' | 'pending' | 'exempt' }[]
  }>
}
type Row = Result & { studentId: number; name: string }
type Gradebook = { rows: Row[]; policy: Policy | null; quizzes: { id: number; title: string }[] }
type Published = { result: (Result & { weights: Weights }) | null; publishedAt: string | null }
const grade = (value: number | null) => value === null ? '—' : value.toLocaleString('vi-VN', { maximumFractionDigits: 2 })

function Breakdown({ result }: { result: Result }) {
  return <div className="grid gap-3 sm:grid-cols-2">{groups.filter(group => result.components[group]).map(group => (
    <div key={group} className="rounded-md border border-border p-3">
      <h3 className="font-semibold">{labels[group]} · {grade(result.components[group].score)}</h3>
      <ul className="mt-2 space-y-1 text-sm">
        {result.components[group].items.map(item => <li key={item.id}>
          {item.title} · {item.state === 'exempt' ? 'Được miễn · ' + item.reason : item.state === 'pending' ? 'Chờ chấm' : item.state === 'missing' ? 'Chưa nộp bài' : grade(item.score)}
        </li>)}
      </ul>
    </div>
  ))}</div>
}

function exportGrades(rows: Row[]) {
  const quote = (text: string) => '"' + (/^[\s]*[=+@-]/.test(text) ? "'" + text : text).replace(/"/g, '""') + '"'
  const data = [['Học viên', ...groups.map(group => labels[group]), 'Tổng điểm'],
    ...rows.map(row => [row.name, ...groups.map(group => row.components[group].score?.toFixed(2) ?? ''), row.total?.toFixed(2) ?? ''])]
  const url = URL.createObjectURL(new Blob(['\ufeff', data.map(row => row.map(quote).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'bang-diem-lop.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function ClassGradebook({ id, teaching, userId }: { id: number; teaching: boolean; userId: string }) {
  const url = `/api/v1/classes/${id}/gradebook`
  const query = useQuery({
    queryKey: ['class-gradebook', id, userId, teaching],
    queryFn: async () => (await api.get<Gradebook | Published>(url)).data,
  })
  type Appeal = { studentId: number; name: string; publishedAt: string; reason: string; response: string | null }
  const reviews = useQuery({queryKey: ['class-appeals', id, userId], queryFn: async () => (await api.get<Appeal[]>(url + '/appeals')).data})
  const [decision, setDecision] = useState<{ title: string; path: string; method: 'put' | 'post'; body: Record<string, unknown> } | null>(null)
  const [reason, setReason] = useState('')
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [changes, setChanges] = useState<Policy | null>(null)
  const data = query.data
  const staff = data && 'rows' in data ? data : undefined
  const published = data && 'result' in data ? data : undefined
  const policy = changes ?? staff?.policy ?? { assignments: 30, quizzes: 30, midterm: 0, midterm_quiz_id: null, final: 40, final_quiz_id: null }
  const sum = groups.reduce((total, group) => total + policy[group], 0)
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setPending(true)
    setError('')
    setMessage('')
    try {
      await api.put(url + '/policy', policy)
      await query.refetch()
      setChanges(null)
      setMessage('Đã lưu trọng số.')
    } catch (reason) { setError(apiMessage(reason)) }
    finally { setPending(false) }
  }

  async function publish() {
    setPending(true)
    setError('')
    setMessage('')
    try {
      const response = await api.post<{ published: number }>(url + '/publish')
      setMessage(response.data.published ? `Đã công bố điểm cho ${response.data.published} học viên.` : 'Điểm đã công bố khớp với kết quả hiện tại.')
      setConfirm(false)
    } catch (reason) { setError(apiMessage(reason)); setConfirm(false) }
    finally { setPending(false) }
  }

  return <section ref={scrollToFragment} id="gradebook" className="scroll-mt-24 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-5">
    <h2 className="text-lg font-semibold">Bảng điểm lớp</h2>
    {query.isPending && <p role="status">Đang tải bảng điểm…</p>}
    {query.isError && <div role="alert"><p>{apiMessage(query.error)}</p><Button variant="outline" onClick={() => void query.refetch()}>Tải lại</Button></div>}
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {message && <p role="status">{message}</p>}
    {published && (published.result ? <>
      <p className="font-semibold">Điểm tổng kết {grade(published.result.total)}/10</p>
      <p className="text-sm">{groups.map(group => `${labels[group]} ${published.result?.weights[group] ?? 0}%`).join(' · ')}</p>
      {published.publishedAt && <p className="text-sm text-muted-foreground">Công bố lúc {new Date(published.publishedAt).toLocaleString('vi-VN')}</p>}
      <Breakdown result={published.result} />
      {published.publishedAt && reviews.data && !reviews.data.some(entry => entry.publishedAt === published.publishedAt) &&
        <Button variant="outline" onClick={() => { setReason(''); setDecision({ title: 'Yêu cầu phúc khảo', path: '/appeals', method: 'post', body: { published_at: published.publishedAt } }) }}>Yêu cầu phúc khảo</Button>}
    </> : <p>Giảng viên chưa công bố điểm tổng kết của bạn.</p>)}
    {staff && <>
      <form onSubmit={save} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-4">{groups.map(group => <label key={group} className="text-sm">
          {labels[group]} (%) <input className={fieldClass} type="number" min="0" max="100" required value={policy[group]}
            disabled={pending} onChange={event => setChanges({ ...policy, [group]: Number(event.target.value) })} />
        </label>)}</div>
        <label className="block text-sm">Đề giữa kỳ
          <select className={fieldClass} value={policy.midterm_quiz_id ?? ''} disabled={pending}
            onChange={event => setChanges({ ...policy, midterm_quiz_id: Number(event.target.value) || null })}>
            <option value="">Không chọn</option>
            {staff.quizzes.map(quiz => <option disabled={policy.final_quiz_id === quiz.id} value={quiz.id} key={quiz.id}>{quiz.title}</option>)}
          </select>
        </label>
        <label className="block text-sm">Đề cuối khóa
          <select className={fieldClass} value={policy.final_quiz_id ?? ''} disabled={pending}
            onChange={event => setChanges({ ...policy, final_quiz_id: Number(event.target.value) || null })}>
            <option value="">Chọn đề kiểm tra</option>
            {staff.quizzes.map(quiz => <option disabled={policy.midterm_quiz_id === quiz.id} value={quiz.id} key={quiz.id}>{quiz.title}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={pending || sum !== 100 || (policy.midterm > 0 && !policy.midterm_quiz_id) || (policy.final > 0 && !policy.final_quiz_id)}>Lưu trọng số</Button>
          <span className="text-sm">Tổng {sum}%</span>
        </div>
      </form>
      <p className="text-sm text-muted-foreground">Thang điểm 10. Bài tập lấy lần nộp mới nhất, đề kiểm tra lấy lượt cao nhất. Tổng kết chỉ xuất hiện khi đủ điểm ở các nhóm có trọng số.</p>
      {staff.rows.length === 0 ? <p>Lớp chưa có học viên.</p> : <div className="space-y-2">{staff.rows.map(row => (
        <details key={row.studentId} className="rounded-md border border-border p-3">
          <summary className="cursor-pointer font-medium">{row.name} · {grade(row.total)}</summary>
          <div className="pt-3"><Breakdown result={row} /></div>
          {row.components.assignments.items.map(task => <Button key={task.id} size="sm" variant="ghost" onClick={() => {
            const title = task.state === 'exempt' ? 'Hủy miễn bài tập' : 'Miễn bài tập'
            setReason('')
            setDecision({title: title + ' · ' + row.name + ' · ' + task.title, method: 'put',
              path: `/exemptions/${row.studentId}/${task.id}`, body: {exempt: task.state !== 'exempt'}})
          }}>{task.state === 'exempt' ? 'Hủy miễn' : 'Miễn'} · {task.title}</Button>)}
        </details>
      ))}</div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={!staff.rows.length} onClick={() => exportGrades(staff.rows)}>Tải CSV</Button>
        <Button disabled={pending || !!changes || !staff.rows.some(row => row.total !== null)} onClick={() => setConfirm(true)}>Công bố bảng điểm</Button>
      </div>
      <Dialog open={confirm} onOpenChange={open => { if (!pending) setConfirm(open) }}>
        <DialogContent><DialogHeader><DialogTitle>Công bố bảng điểm lớp?</DialogTitle>
          <DialogDescription>Học viên đủ điểm thành phần sẽ thấy điểm tổng kết. Kết quả được lưu tại thời điểm công bố.</DialogDescription>
        </DialogHeader><DialogFooter>
          <Button variant="outline" disabled={pending} onClick={() => setConfirm(false)}>Hủy</Button>
          <Button disabled={pending} onClick={() => void publish()}>{pending ? 'Đang công bố…' : 'Xác nhận'}</Button>
        </DialogFooter></DialogContent>
      </Dialog>
    </>}
    {reviews.isError && <div role="alert">Chưa tải được lịch sử phúc khảo. <Button variant="outline" onClick={() => void reviews.refetch()}>Thử lại</Button></div>}
    {!!reviews.data?.length && <div ref={scrollToFragment} id="appeals" className="scroll-mt-24 space-y-3"><h3 className="font-semibold">Phúc khảo</h3>
      {[...reviews.data].sort((a,b) => Number(!!a.response) - Number(!!b.response)).map(entry => <article key={entry.studentId + entry.publishedAt} className="rounded-md border p-3 text-sm">
        <strong>{entry.name}</strong> · {new Date(entry.publishedAt).toLocaleString('vi-VN')}
        <p className="whitespace-pre-wrap">{entry.reason}</p>
        <p className="whitespace-pre-wrap">{entry.response ?? 'Chờ giảng viên xử lý'}</p>
        {teaching && !entry.response && <Button size="sm" variant="outline" onClick={() => {
          setReason(''); setDecision({title: 'Trả lời phúc khảo · ' + entry.name, method: 'put',
            path: '/appeals/' + entry.studentId, body: {published_at: entry.publishedAt}})
        }}>Trả lời phúc khảo</Button>}
      </article>)}</div>}
    <Dialog open={!!decision} onOpenChange={open => { if (!open && !pending) setDecision(null) }}>
      <DialogContent><DialogHeader><DialogTitle>{decision?.title}</DialogTitle>
        <DialogDescription>Ghi rõ căn cứ để học viên và giảng viên có thể đối chiếu.</DialogDescription></DialogHeader>
        <label>Nội dung<textarea className={fieldClass} value={reason} maxLength={2000} onChange={event => setReason(event.target.value)} /></label>
        {error && <p role="alert">{error}</p>}
        <DialogFooter><Button variant="outline" disabled={pending} onClick={() => setDecision(null)}>Hủy</Button>
          <Button disabled={pending || reason.trim().length < 3} onClick={async () => {
            if (!decision) return
            setPending(true); setError(''); setMessage('')
            try {
              await api.request({method: decision.method, url: url + decision.path, data: {...decision.body, reason: reason.trim()}})
              await Promise.all([query.refetch(), reviews.refetch()])
              setDecision(null); setMessage('Đã lưu và cập nhật bảng điểm.')
            } catch (err) { setError(apiMessage(err)) }
            finally { setPending(false) }
          }}>Xác nhận</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
}
