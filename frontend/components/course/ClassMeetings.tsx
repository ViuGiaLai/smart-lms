'use client'

import { scrollToFragment } from '@/lib/scrollToFragment'
import { ActionFeedback, EditorDialog } from '@/components/ui/workspace-action'
import { confirmAction } from '@/components/ui/action-dialog'
import { FormEvent, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Slot = { title: string; starts_at: string; ends_at: string }
type Meeting = Slot & { id: number; canEdit: boolean; attendance?: keyof typeof states }
const slotTime = (value: string) => new Date(Date.parse(value) + 7 * 3600000).toISOString().slice(0, 16)
function slotLabel(m: Meeting) {
  const [start, from] = slotTime(m.starts_at).split('T')
  const [end, to] = slotTime(m.ends_at).split('T')
  const day = (value: string) => value.split('-').reverse().join('/')
  return day(start) + ' · ' + from + ' – ' + (start === end ? '' : day(end) + ' · ') + to
}

export function ClassMeetings({ id, userId, teaching }: { id: number; userId: string | number; teaching: boolean }) {
  const cache = useQueryClient()
  const key = ['class-meetings', userId, id]
  const path = '/api/v1/classes/' + id + '/meetings'
  const [target, setTarget] = useState('')
  useEffect(() => {
    const select = () => setTarget(window.location.hash.slice(1))
    select()
    window.addEventListener('hashchange', select)
    return () => window.removeEventListener('hashchange', select)
  }, [])
  const meetings = useQuery({ queryKey: key, staleTime: 0, refetchOnWindowFocus: true, queryFn: async () => (await api.get<{data: Meeting[]}>(path)).data.data })
  const [roll, setRoll] = useState<Meeting>()
  const [editor, setEditor] = useState<Meeting | 'new'>()
  const editing = editor !== 'new' ? editor : undefined
  const [dirty, setDirty] = useState(false)
  const history = meetings.data?.filter(m => m.attendance) ?? []
  function openEditor(value: Meeting | 'new') {
    save.reset()
    setNotice('')
    setDirty(false)
    setEditor(value)
  }
  async function closeEditor() {
    if (dirty && !await confirmAction('Bỏ thay đổi lịch chưa lưu?')) return
    setEditor(undefined)
    save.reset()
    void meetings.refetch()
  }
  const [notice, setNotice] = useState('')
  const save = useMutation({
    mutationFn: async (payload: number | Slot) => {
      if (typeof payload === 'number') await api.delete(path + '/' + payload)
      else if (editing) {
        const {title, starts_at, ends_at} = editing
        await api.patch(path + '/' + editing.id, {...payload, expected: {title, starts_at, ends_at}})
      } else await api.post(path, payload)
    },
    onSuccess: async (_, payload) => {
      setEditor(undefined)
      setNotice(typeof payload === 'number' ? 'Đã hủy buổi học.' : editing ? 'Đã cập nhật lịch lớp.' : 'Đã thêm buổi học vào lịch lớp.')
      await Promise.all([cache.invalidateQueries({ queryKey: key }), cache.invalidateQueries({ queryKey: ['calendar'] })])
    },
  })
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const time = (key: string, old?: string) => {
      const value = String(data.get(key))
      return old && slotTime(old) === value ? old : value + (value.length === 16 ? ':00' : '') + '+07:00'
    }
    const payload = {title: String(data.get('title')).trim(), starts_at: time('start', editing?.starts_at), ends_at: time('end', editing?.ends_at)}
    if (editing && !await confirmAction('Cập nhật buổi học và thông báo lịch mới cho lớp?')) return
    save.mutate(payload)
  }
  return <section ref={scrollToFragment} id="meetings" className="scroll-mt-24 space-y-3 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Lịch buổi học</h2>
      {teaching && <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => openEditor('new')}>Thêm buổi học</Button>}</div>
    {roll && <Attendance url={path + '/' + roll.id + '/attendance'} user={userId} teaching={teaching} close={() => setRoll(undefined)}/>}
    {editor && <EditorDialog title={editing ? 'Đổi lịch buổi học' : 'Thêm buổi học'} close={() => void closeEditor()} busy={save.isPending}>
      <form onChange={() => setDirty(true)} onSubmit={submit} className="grid min-w-0 gap-4 text-sm sm:grid-cols-2">
        <label className="sm:col-span-2">Nội dung buổi học<Input required minLength={2} maxLength={180} name="title" defaultValue={editing?.title}/></label>
        <label className="min-w-0">Bắt đầu<Input required type="datetime-local" name="start" defaultValue={editing && slotTime(editing.starts_at)}/></label>
        <label className="min-w-0">Kết thúc<Input required type="datetime-local" name="end" defaultValue={editing && slotTime(editing.ends_at)}/></label>
        <p className="text-xs text-muted-foreground sm:col-span-2">Giờ Việt Nam (UTC+7). Học viên trong lớp sẽ nhận thông báo khi lịch thay đổi.</p>
        {save.isError && <p role="alert" className="text-destructive sm:col-span-2">{apiMessage(save.error)}</p>}
        <div className="flex justify-end gap-2 sm:col-span-2">
          <Button type="button" variant="outline" disabled={save.isPending} onClick={() => void closeEditor()}>Hủy</Button>
          <Button disabled={save.isPending || (!!editing && !dirty)}>{editing ? 'Cập nhật lịch' : 'Lưu buổi học'}</Button>
        </div>
      </form>
    </EditorDialog>}
    {!teaching && !!history.length && <div className="flex flex-wrap gap-x-4 gap-y-2 rounded-lg bg-muted px-3 py-2 text-sm">
      <strong>Đã điểm danh {history.length} buổi</strong>
      {Object.entries(states).map(([key, label]) => <span key={key}>{label} {history.filter(m => m.attendance === key).length}</span>)}
    </div>}
    {!editor && save.isError && <ActionFeedback error message={apiMessage(save.error)} />}
    {notice && <ActionFeedback message={notice} />}
    {meetings.isError && <button onClick={() => meetings.refetch()}>{apiMessage(meetings.error)} · Tải lại</button>}
    {meetings.isPending && <p role="status">Đang tải lịch…</p>}
    {meetings.data?.length === 0 && <p>Chưa có buổi học được xếp lịch.</p>}
    <ul className="divide-y">{meetings.data?.map(m => <li key={m.id} id={'meeting-' + m.id} ref={scrollToFragment}
      aria-current={target === 'meeting-' + m.id ? 'true' : undefined}
      className="flex scroll-mt-24 flex-wrap items-center gap-2 px-2 py-3 aria-[current=true]:rounded-lg aria-[current=true]:bg-accent aria-[current=true]:ring-1 aria-[current=true]:ring-primary">
      <div className="mr-auto min-w-0 break-words"><p className="font-medium">{m.title}</p><p className="text-sm text-muted-foreground">{slotLabel(m)}</p></div>
      {teaching ? <Button variant="outline" size="sm" onClick={() => setRoll(m)}>Điểm danh</Button>
        : <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-medium">{m.attendance ? states[m.attendance] :
          Date.parse(m.starts_at) > Date.now() ? 'Sắp học' : 'Chưa điểm danh'}</span>}
      {teaching && m.canEdit && <Button variant="outline" size="sm" disabled={save.isPending} onClick={() => openEditor(m)}>Đổi lịch</Button>}
      {teaching && m.canEdit && <Button variant="ghost" size="sm" disabled={save.isPending} onClick={async () => { if (await confirmAction('Hủy buổi học “' + m.title + '”?')) save.mutate(m.id) }}>Hủy buổi</Button>}</li>)}</ul>
  </section>
}

const states = {present: 'Có mặt', late: 'Đi muộn', absent: 'Vắng', excused: 'Có phép'}
type Roll = {id: number; name: string; state: keyof typeof states | null; recorded_at: string | null}
type Roster = {data: Roll[]; title: string; more: boolean; editable: boolean; counts: Record<string,number>}
function Attendance({url,user,teaching,close}: {url:string;user:string|number;teaching:boolean;close:()=>void}) {
  const cache = useQueryClient()
  const [offset, page] = useState(0)
  const [q, search] = useState('')
  const [missing, filter] = useState(false)
  const [edits, change] = useState<Record<number,{state:string; expected:string|null}>>({})
  const [note, tell] = useState('')
  const count = Object.keys(edits).length
  const key = ['attendance',user,url]
  const list = useQuery({queryKey: [...key,offset,q,missing], queryFn: async ({signal}) =>
    (await api.get<Roster>(url,{params:{offset,q,only_missing:missing},signal})).data,
    staleTime: 0, refetchOnWindowFocus: !count, refetchOnReconnect: !count})
  const save = useMutation({
    mutationFn: async () => api.put(url,{
      states: Object.fromEntries(Object.entries(edits).map(([id,e]) => [id,e.state])),
      expected: Object.fromEntries(Object.entries(edits).map(([id,e]) => [id,e.expected])),
    }),
    onSuccess: async () => {
      change({})
      if (missing) page(0)
      tell('Đã lưu điểm danh cho ' + count + ' học viên.')
      await cache.invalidateQueries({queryKey:key})
    }
  })
  const rows = list.data?.data || []
  const locked = !!count || save.isPending
  const counts = list.data?.counts
  const editable = teaching && list.data?.editable
  function reset() { change({}); tell(''); save.reset() }
  return <EditorDialog title={list.data?.title || 'Điểm danh'} busy={save.isPending} close={() => {
    if (!count) close()
    else void confirmAction('Đóng và bỏ thay đổi điểm danh?').then(ok => {if (ok) close()})
  }}>
    {teaching && <>
      {counts && <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-lg bg-muted p-3 text-sm">
        <b>Sĩ số {Object.values(counts).reduce((a,b) => a+b,0)}</b>
        {Object.entries(states).map(([k,label]) => <span key={k}>{label} {counts[k] || 0}</span>)}
        <b>Chưa điểm danh {counts.missing || 0}</b>
      </div>}
      <form className="flex gap-2" onSubmit={e => {
        e.preventDefault()
        if (!locked) {search(String(new FormData(e.currentTarget).get('q')).trim());page(0);reset()}
      }}>
        <Input name="q" maxLength={100} aria-label="Tên học viên" placeholder="Tên học viên" disabled={locked}/>
        <Button variant="outline" disabled={locked}>Tìm</Button>
      </form>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={missing} disabled={locked}
        onChange={e => {filter(e.target.checked);page(0);reset()}}/>Chỉ hiện học viên chưa điểm danh</label>
      {list.data && !editable && <p className="text-sm">Có thể điểm danh khi buổi học bắt đầu. <button className="underline" onClick={() => list.refetch()}>Cập nhật</button></p>}
    </>}
    {list.isPending && <p>Đang tải…</p>}
    {list.isError && <Button onClick={() => list.refetch()}>Tải lại</Button>}
    {list.data && !rows.length && <p>{q || missing ? 'Không có học viên phù hợp.' : 'Chưa có học viên.'}</p>}
    {rows.map(r => <label key={r.id} className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 break-words">{r.name}{teaching && <small className="block text-muted-foreground">#{r.id}</small>}</span>
      {editable ? <select className="max-w-[55%] rounded-md border bg-card p-2" disabled={save.isPending || list.isFetching} value={edits[r.id]?.state ?? r.state ?? ''}
        onChange={e => {
          const next = {...edits}
          if (!e.target.value || e.target.value === r.state) delete next[r.id]
          else next[r.id] = {state:e.target.value, expected:r.recorded_at}
          tell(''); change(next)
        }}>
        <option value="" disabled={!!r.state}>Chưa điểm danh</option>
        {Object.entries(states).map(([key,text]) => <option key={key} value={key}>{text}</option>)}
      </select> : <strong>{r.state ? states[r.state] : 'Chưa điểm danh'}</strong>}
    </label>)}
    <div className="sticky bottom-0 flex flex-wrap items-center gap-2 bg-card py-2">
      {save.isError && <p role="alert" className="w-full text-destructive">{apiMessage(save.error)}</p>}
      {note && <p role="status" className="w-full">{note}</p>}
      {editable && rows.length > 0 && <>
        <Button size="sm" disabled={!count || save.isPending} onClick={() => save.mutate()}>Lưu điểm danh{count ? ' ('+count+')' : ''}</Button>
        {rows.some(r => !r.state && !edits[r.id]) && <Button size="sm" variant="outline" disabled={save.isPending || list.isFetching}
          onClick={() => {tell('');change({...Object.fromEntries(rows.filter(r => !r.state).map(r => [r.id,{state:'present',expected:null}])), ...edits})}}>Có mặt cho dòng trống trang này</Button>}
        {!!count && <Button size="sm" variant="outline" disabled={save.isPending} onClick={async () => {
          if (await confirmAction('Bỏ thay đổi và tải lại điểm danh?')) { reset(); await list.refetch() }
        }}>Bỏ sửa và tải lại</Button>}
      </>}
      {offset > 0 && <Button size="sm" disabled={locked} onClick={() => {page(offset-50);reset()}}>Trước</Button>}
      {list.data?.more && <Button size="sm" disabled={locked} onClick={() => {page(offset+50);reset()}}>Sau</Button>}
    </div>
  </EditorDialog>
}
