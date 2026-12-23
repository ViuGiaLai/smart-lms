'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import Link from 'next/link'
import { Layers, Plus, Trash2, RotateCcw, Check } from 'lucide-react'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/ui/action-dialog'
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { ReviewLessonLink } from './ReviewLessonLink'

const path = '/api/v1/student/cards'
type Card = {
  id: number; revision: number; courseId: number; lessonId: number; course: string; lesson: string
  question: string; answer: string; dueAt: string; interval: number
}
type Deck = { total: number; due: number; next: string | null; items: Card[] }
const date = (value: string) => new Date(value).toLocaleString('vi-VN', {dateStyle:'short', timeStyle:'short'})
function message(e: unknown) {
  const detail = isAxiosError(e) && e.response?.data?.detail
  return typeof detail === 'string' ? detail : 'Chưa thể cập nhật thẻ. Vui lòng thử lại.'
}

export function useCards(due = true, offset = 0, limit = 1) {
  const {user} = useAuth()
  return useQuery({
    queryKey: ['study-cards', user?.id, due, offset, limit],
    enabled: user?.role === 'student',
    queryFn: async () => (await api.get<Deck>(path, {params:{due, offset, limit}})).data,
    refetchInterval: 60000, staleTime: 0, retry: 1,
  })
}

export function CreateStudyCard({lessonId, title, draft}: {lessonId: number; title: string; draft?: {question:string; answer:string}}) {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState(draft?.question ?? '')
  const [answer, setAnswer] = useState(draft?.answer ?? '')
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: () => api.post(path, {lessonId, question: question.trim(), answer: answer.trim()}),
    onSuccess: () => {
      void client.invalidateQueries({queryKey:['study-cards']})
      if (!draft) { setQuestion(''); setAnswer('') }
      setOpen(false)
    },
  })
  return <div className="flex flex-wrap items-center gap-3 text-sm text-teal-200">
    <Dialog open={open} onOpenChange={v => { if (!save.isPending) { save.reset(); setOpen(v) } }}>
      <DialogTrigger asChild><button className="inline-flex items-center gap-1 rounded-lg border border-teal-400/40 bg-teal-400/10 px-3 py-2 hover:bg-teal-400/20">
        <Plus size={16}/> {draft ? 'Thêm vào bộ thẻ' : 'Tạo thẻ ôn tập'}</button></DialogTrigger>
      <DialogContent aria-busy={save.isPending} className="text-foreground">
        <DialogTitle>Thẻ ôn tập cá nhân</DialogTitle>
        <DialogDescription>{title}</DialogDescription>
        <form className="space-y-4 text-sm" onSubmit={e => {e.preventDefault(); if (question.trim() && answer.trim() && !save.isPending) save.mutate()}}>
          <label className="block font-medium">Câu hỏi
            <textarea autoFocus required maxLength={400} rows={2} value={question} onChange={e => setQuestion(e.target.value)}
              placeholder="Điều gì bạn muốn nhớ sau bài học này?" className="mt-2 w-full rounded-lg border bg-background p-3"/></label>
          <label className="block font-medium">Câu trả lời
            <textarea required maxLength={2000} rows={4} value={answer} onChange={e => setAnswer(e.target.value)}
              placeholder="Diễn đạt lại bằng lời của bạn…" className="mt-2 w-full rounded-lg border bg-background p-3"/></label>
          {(question.length > 400 || answer.length > 2000) && <p role="alert">Hãy rút gọn câu hỏi còn 400 ký tự và đáp án còn 2.000 ký tự.</p>}
          {save.isError && <p role="alert" className="text-destructive">{message(save.error)}</p>}
          <Button disabled={save.isPending || !question.trim() || !answer.trim() || question.length > 400 || answer.length > 2000}>{save.isPending ? 'Đang lưu…' : 'Lưu thẻ'}</Button>
        </form>
      </DialogContent>
    </Dialog>
    <Link href="/review?tab=personal" className="hover:underline">{save.isSuccess ? 'Đã lưu · Ôn ngay' : 'Bộ thẻ của tôi'} →</Link>
  </div>
}

export function StudyDeck() {
  const [due, setDue] = useState(true)
  const [offset, setOffset] = useState(0)
  const [shown, setShown] = useState<number>()
  const [notice, setNotice] = useState('')
  const client = useQueryClient()
  const query = useCards(due, offset, due ? 1 : 10)
  const deck = query.data
  const action = useMutation({
    mutationFn: async ({card, rating}: {card: Card; rating: 'again'|'remember'|'delete'}) => {
      if (rating === 'delete') {
        await api.delete(path + '/' + card.id)
        return 'Đã xóa thẻ.'
      }
      const res = await api.post(path + '/' + card.id + '/review', {rating, revision:card.revision})
      return 'Lần ôn tiếp theo vào ' + date(res.data.dueAt)
    },
    onSuccess: async result => {
      setShown(undefined); setNotice(result)
      if (offset && deck?.items.length === 1) setOffset(offset - 10)
      await client.invalidateQueries({queryKey:['study-cards']})
    },
    onError: () => {setNotice(''); void query.refetch()},
  })
  function switchTab(next: boolean) {
    setDue(next); setOffset(0); setShown(undefined); action.reset(); setNotice('')
  }
  return <section className="mx-auto max-w-4xl space-y-5">
    <header className="space-y-2">
      <h2 className="flex items-center gap-2 text-lg font-bold"><Layers className="text-primary"/>Thẻ cá nhân từ bài học</h2>
      <p className="text-sm text-muted-foreground">Tự trả lời trước khi lật thẻ. Câu đã nhớ sẽ được nhắc lại sau khoảng thời gian dài hơn.</p>
    </header>
    <div className="inline-flex gap-1 rounded-xl bg-muted p-1 text-sm font-medium">
      {[true,false].map(tab => <button key={String(tab)} aria-pressed={due === tab} disabled={action.isPending}
        className="rounded-lg px-4 py-2 aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm" onClick={() => switchTab(tab)}>
        {tab ? 'Đến hạn' : 'Tất cả'} {deck && (tab ? deck.due : deck.total)}</button>)}
    </div>
    {notice && <p className="text-sm text-emerald-700 dark:text-emerald-300" role="status">{notice}</p>}
    {action.isError && <p className="text-destructive" role="alert">{message(action.error)}</p>}
    {query.isPending ? <p role="status">Đang tải thẻ…</p> : query.isError ? <Button onClick={() => void query.refetch()}>Không tải được thẻ · Thử lại</Button> :
    !deck?.items.length ? <section className="space-y-4 rounded-2xl border bg-card p-8 text-center">
      <h2 className="text-lg font-semibold">{!deck?.total ? 'Tạo thẻ đầu tiên trong bài học' : due ? 'Bạn đã ôn hết thẻ đến hạn' : 'Đã hết danh sách'}</h2>
      <p className="text-sm text-muted-foreground">{deck?.next ? 'Lần ôn tiếp theo vào ' + date(deck.next) : 'Mở một bài học, vào phần Nội dung và chọn Tạo thẻ ôn tập.'}</p>
      <Button asChild><Link href="/my-courses">Khóa học của tôi</Link></Button>
    </section> : deck.items.map(card => <article key={card.id} className="overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b bg-primary/5 px-5 py-3">
        <div className="min-w-0 text-sm"><p className="truncate font-semibold text-primary">{card.course}</p><p className="truncate">{card.lesson}</p></div>
        <Button size="icon" variant="ghost" aria-label="Xóa thẻ" disabled={action.isPending} onClick={async () => {
          if (await confirmAction('Xóa thẻ ôn tập này và lịch nhắc của thẻ?')) action.mutate({card,rating:'delete'})
        }}><Trash2 size={16}/></Button>
      </div>
      <div className={due ? 'space-y-6 p-6 text-center sm:p-10' : 'space-y-3 p-5'}>
        <h2 className="whitespace-pre-wrap break-words text-lg font-semibold">{card.question}</h2>
        {!due && <p className="text-xs text-muted-foreground">Lịch ôn · {date(card.dueAt)}</p>}
        {shown === card.id || !due ? <>
          <p className="whitespace-pre-wrap break-words rounded-xl bg-muted p-4 text-left leading-7">{card.answer}</p>
          {due && <div className="flex flex-wrap justify-center gap-3">
            <Button variant="outline" disabled={action.isPending} onClick={() => action.mutate({card,rating:'again'})}><RotateCcw size={16}/>Ôn lại · 10 phút</Button>
            <Button disabled={action.isPending} onClick={() => action.mutate({card,rating:'remember'})}><Check size={16}/>Đã nhớ · {card.interval} ngày</Button>
          </div>}
        </> : <Button onClick={() => setShown(card.id)}>Xem đáp án</Button>}
      </div>
      <footer className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 text-sm">
        <Link className="hover:underline" href={'/courses/'+card.courseId+'/learn?lessonId='+card.lessonId}>Mở bài gốc</Link>
        <ReviewLessonLink courseId={card.courseId} lessonId={card.lessonId}/>
      </footer>
    </article>)}
    {!due && <nav className="flex justify-between">
      <Button variant="outline" disabled={!offset || action.isPending} onClick={() => setOffset(offset-10)}>Trước</Button>
      <Button variant="outline" disabled={!deck || offset+10 >= deck.total || action.isPending} onClick={() => setOffset(offset+10)}>Sau</Button>
    </nav>}
  </section>
}
