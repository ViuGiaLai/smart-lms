'use client'

import { ActionFeedback } from '@/components/ui/workspace-action'
import { confirmAction } from '@/components/ui/action-dialog'
import { FormEvent, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import api from '@/lib/api'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Meeting = { id: number; title: string; starts_at: string; ends_at: string }
const dateFormat = new Intl.DateTimeFormat('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' })

export function ClassMeetings({ id, userId, teaching }: { id: number; userId: string | number; teaching: boolean }) {
  const cache = useQueryClient()
  const key = ['class-meetings', userId, id]
  const path = '/api/v1/classes/' + id + '/meetings'
  const meetings = useQuery({ queryKey: key, queryFn: async () => (await api.get<{data: Meeting[]}>(path)).data.data })
  const [open, setOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const save = useMutation({
    mutationFn: async (payload: number | Omit<Meeting, 'id'>) => {
      if (typeof payload === 'number') await api.delete(path + '/' + payload)
      else await api.post(path, payload)
    },
    onSuccess: async (_, payload) => {
      setOpen(false)
      setNotice(typeof payload === 'number' ? 'Đã hủy buổi học.' : 'Đã thêm buổi học vào lịch lớp.')
      await Promise.all([cache.invalidateQueries({ queryKey: key }), cache.invalidateQueries({ queryKey: ['calendar'] })])
    },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    save.mutate({ title: String(data.get('title')), starts_at: data.get('start') + ':00+07:00', ends_at: data.get('end') + ':00+07:00' })
  }
  return <section id="meetings" className="space-y-3 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Lịch buổi học</h2>
      {teaching && <Button size="sm" variant="outline" disabled={save.isPending} onClick={() => { setOpen(!open); save.reset(); setNotice('') }}>{open ? 'Đóng' : 'Thêm buổi học'}</Button>}</div>
    {open && <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2">Nội dung buổi học<Input required minLength={2} maxLength={180} name="title" /></label>
      <label>Bắt đầu (giờ Việt Nam)<Input required type="datetime-local" name="start" /></label>
      <label>Kết thúc (giờ Việt Nam)<Input required type="datetime-local" name="end" /></label>
      <Button disabled={save.isPending}>Lưu buổi học</Button></form>}
    {save.isError && <ActionFeedback error message={apiMessage(save.error)} />}
    {notice && <ActionFeedback message={notice} />}
    {meetings.isError && <button onClick={() => meetings.refetch()}>{apiMessage(meetings.error)} · Tải lại</button>}
    {meetings.isPending && <p role="status">Đang tải lịch…</p>}
    {meetings.data?.length === 0 && <p>Chưa có buổi học được xếp lịch.</p>}
    <ul className="divide-y">{meetings.data?.map(m => <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div><p className="font-medium">{m.title}</p><p className="text-sm text-muted-foreground">{dateFormat.format(new Date(m.starts_at))} – {dateFormat.format(new Date(m.ends_at))}</p></div>
      {teaching && <Button variant="ghost" size="sm" disabled={save.isPending} onClick={async () => { if (await confirmAction('Hủy buổi học “' + m.title + '”?')) save.mutate(m.id) }}>Hủy buổi</Button>}</li>)}</ul>
  </section>
}
