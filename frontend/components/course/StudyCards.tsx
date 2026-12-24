'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { isAxiosError } from 'axios'
import Link from 'next/link'
import { BookOpen, CalendarClock, Check, CheckCircle2, Eye, Layers, Plus, RotateCcw, Trash2 } from 'lucide-react'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/ui/action-dialog'
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogTrigger } from '@/components/ui/dialog'
import { ReviewLessonLink } from './ReviewLessonLink'

const path = '/api/v1/student/cards'
type Card = {
  id: number
  revision: number
  courseId: number
  lessonId: number
  course: string
  lesson: string
  question: string
  answer: string
  dueAt: string
  interval: number
}
type Deck = { total: number; due: number; next: string | null; items: Card[] }
const date = (value: string) => new Date(value).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })

function message(e: unknown) {
  const detail = isAxiosError(e) && e.response?.data?.detail
  return typeof detail === 'string' ? detail : 'Chưa thể cập nhật thẻ. Vui lòng thử lại.'
}

export function useCards(due = true, offset = 0, limit = 1) {
  const { user } = useAuth()
  return useQuery({
    queryKey: ['study-cards', user?.id, due, offset, limit],
    enabled: user?.role === 'student',
    queryFn: async () => (await api.get<Deck>(path, { params: { due, offset, limit } })).data,
    refetchInterval: 60000,
    staleTime: 0,
    retry: 1,
  })
}

export function CreateStudyCard({
  lessonId,
  title,
  draft,
}: {
  lessonId: number
  title: string
  draft?: { question: string; answer: string }
}) {
  const [open, setOpen] = useState(false)
  const [question, setQuestion] = useState(draft?.question ?? '')
  const [answer, setAnswer] = useState(draft?.answer ?? '')
  const client = useQueryClient()
  const save = useMutation({
    mutationFn: () => api.post(path, { lessonId, question: question.trim(), answer: answer.trim() }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ['study-cards'] })
      if (!draft) {
        setQuestion('')
        setAnswer('')
      }
      setOpen(false)
    },
  })
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-teal-200">
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!save.isPending) {
            save.reset()
            setOpen(v)
          }
        }}
      >
        <DialogTrigger asChild>
          <button className="inline-flex items-center gap-1 rounded-lg border border-teal-400/40 bg-teal-400/10 px-3 py-2 hover:bg-teal-400/20">
            <Plus size={16} /> {draft ? 'Thêm vào bộ thẻ' : 'Tạo thẻ ôn tập'}
          </button>
        </DialogTrigger>
        <DialogContent aria-busy={save.isPending} className="text-foreground">
          <DialogTitle>Thẻ ôn tập cá nhân</DialogTitle>
          <DialogDescription>{title}</DialogDescription>
          <form
            className="space-y-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault()
              if (question.trim() && answer.trim() && !save.isPending) save.mutate()
            }}
          >
            <label className="block font-medium">
              Câu hỏi
              <textarea
                autoFocus
                required
                maxLength={400}
                rows={2}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Điều gì bạn muốn nhớ sau bài học này?"
                className="mt-2 w-full rounded-lg border bg-background p-3"
              />
            </label>
            <label className="block font-medium">
              Câu trả lời
              <textarea
                required
                maxLength={2000}
                rows={4}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Diễn đạt lại bằng lời của bạn…"
                className="mt-2 w-full rounded-lg border bg-background p-3"
              />
            </label>
            {(question.length > 400 || answer.length > 2000) && (
              <p role="alert">Hãy rút gọn câu hỏi còn 400 ký tự và đáp án còn 2.000 ký tự.</p>
            )}
            {save.isError && (
              <p role="alert" className="text-destructive">
                {message(save.error)}
              </p>
            )}
            <Button
              disabled={
                save.isPending ||
                !question.trim() ||
                !answer.trim() ||
                question.length > 400 ||
                answer.length > 2000
              }
            >
              {save.isPending ? 'Đang lưu…' : 'Lưu thẻ'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <Link href="/review?tab=personal" className="hover:underline">
        {save.isSuccess ? 'Đã lưu · Ôn ngay' : 'Bộ thẻ của tôi'} →
      </Link>
    </div>
  )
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
    mutationFn: async ({ card, rating }: { card: Card; rating: 'again' | 'remember' | 'delete' }) => {
      if (rating === 'delete') {
        await api.delete(path + '/' + card.id)
        return 'Đã xóa thẻ.'
      }
      const res = await api.post(path + '/' + card.id + '/review', { rating, revision: card.revision })
      return 'Lần ôn tiếp theo vào ' + date(res.data.dueAt)
    },
    onSuccess: async (result) => {
      setShown(undefined)
      setNotice(result)
      if (offset && deck?.items.length === 1) setOffset(offset - 10)
      await client.invalidateQueries({ queryKey: ['study-cards'] })
    },
    onError: () => {
      setNotice('')
      void query.refetch()
    },
  })

  function switchTab(next: boolean) {
    setDue(next)
    setOffset(0)
    setShown(undefined)
    action.reset()
    setNotice('')
  }

  return (
    <section className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border/80 bg-card/80 p-5 shadow-sm">
        <div className="space-y-1">
          <h2 className="flex items-center gap-2 text-lg font-bold text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Layers size={17} />
            </span>
            Thẻ cá nhân từ bài học
          </h2>
          <p className="text-xs sm:text-sm text-muted-foreground">
            Tự trả lời trước khi lật thẻ. Câu đã nhớ sẽ được nhắc lại sau khoảng thời gian dài hơn.
          </p>
        </div>

        <div className="inline-flex gap-1 rounded-xl border border-border/70 bg-muted/60 p-1 text-xs sm:text-sm font-semibold">
          {[true, false].map((tab) => {
            const active = due === tab
            const count = deck ? (tab ? deck.due : deck.total) : null
            return (
              <button
                key={String(tab)}
                type="button"
                aria-pressed={active}
                disabled={action.isPending}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 transition-all ${
                  active
                    ? 'bg-card text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                onClick={() => switchTab(tab)}
              >
                <span>{tab ? 'Đến hạn' : 'Tất cả'}</span>
                {count !== null && (
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[11px] tabular-nums ${
                      active ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs sm:text-sm font-medium text-emerald-700 dark:text-emerald-300"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {action.isError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs sm:text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          {message(action.error)}
        </p>
      )}

      {query.isPending ? (
        <div role="status" className="animate-pulse space-y-4">
          <span className="sr-only">Đang tải thẻ…</span>
          <div className="h-64 rounded-2xl border bg-card" />
        </div>
      ) : query.isError ? (
        <div className="rounded-2xl border bg-card p-6 text-center">
          <Button onClick={() => void query.refetch()}>Không tải được thẻ · Thử lại</Button>
        </div>
      ) : !deck?.items.length ? (
        <section className="space-y-4 rounded-2xl border border-dashed border-border bg-card/70 p-10 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <BookOpen className="h-6 w-6" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-foreground">
              {!deck?.total
                ? 'Tạo thẻ đầu tiên trong bài học'
                : due
                  ? 'Bạn đã ôn hết thẻ đến hạn'
                  : 'Đã hết danh sách'}
            </h3>
            <p className="mx-auto max-w-md text-xs sm:text-sm text-muted-foreground">
              {deck?.next
                ? 'Lần ôn tiếp theo vào ' + date(deck.next)
                : 'Mở một bài học, vào phần Nội dung và chọn Tạo thẻ ôn tập.'}
            </p>
          </div>
          <Button asChild className="rounded-xl">
            <Link href="/my-courses">Khóa học của tôi</Link>
          </Button>
        </section>
      ) : (
        <div className="space-y-4">
          {deck.items.map((card) => (
            <article key={card.id} className="overflow-hidden rounded-2xl border border-border/90 bg-card shadow-sm">
              <div className="flex items-center justify-between gap-3 border-b border-border/70 bg-gradient-to-r from-primary/5 via-ai-500/5 to-transparent px-5 py-3.5">
                <div className="min-w-0 text-xs sm:text-sm">
                  <p className="truncate font-bold text-primary">{card.course}</p>
                  <p className="truncate text-muted-foreground">{card.lesson}</p>
                </div>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Xóa thẻ"
                  disabled={action.isPending}
                  className="rounded-xl text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600"
                  onClick={async () => {
                    if (await confirmAction('Xóa thẻ ôn tập này và lịch nhắc của thẻ?')) {
                      action.mutate({ card, rating: 'delete' })
                    }
                  }}
                >
                  <Trash2 size={16} />
                </Button>
              </div>

              <div className={due ? 'space-y-6 p-6 text-center sm:p-10' : 'space-y-3 p-5'}>
                <h3 className="whitespace-pre-wrap break-words text-lg font-bold leading-relaxed text-foreground">
                  {card.question}
                </h3>
                {!due && (
                  <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Lịch ôn · {date(card.dueAt)}
                  </p>
                )}
                {shown === card.id || !due ? (
                  <>
                    <div className="mx-auto max-w-2xl rounded-xl border border-brand-500/20 bg-brand-500/5 p-4 text-left">
                      <p className="whitespace-pre-wrap break-words text-sm sm:text-base leading-relaxed text-foreground">
                        {card.answer}
                      </p>
                    </div>
                    {due && (
                      <div className="flex flex-wrap justify-center gap-3 pt-1">
                        <Button
                          variant="outline"
                          disabled={action.isPending}
                          onClick={() => action.mutate({ card, rating: 'again' })}
                          className="min-w-[155px] gap-2 rounded-xl border-amber-500/40 py-5 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
                        >
                          <RotateCcw size={16} />
                          Ôn lại · 10 phút
                        </Button>
                        <Button
                          disabled={action.isPending}
                          onClick={() => action.mutate({ card, rating: 'remember' })}
                          className="min-w-[155px] gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-5 text-white hover:opacity-95"
                        >
                          <Check size={16} />
                          Đã nhớ · {card.interval} ngày
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <Button
                    onClick={() => setShown(card.id)}
                    className="gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 px-6 py-5 text-white shadow-md shadow-brand-600/20 hover:opacity-95"
                  >
                    <Eye size={16} />
                    Xem đáp án
                  </Button>
                )}
              </div>

              <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/20 px-5 py-3 text-xs sm:text-sm">
                <Link
                  className="font-medium text-secondary-foreground hover:text-primary hover:underline"
                  href={'/courses/' + card.courseId + '/learn?lessonId=' + card.lessonId}
                >
                  Mở bài gốc →
                </Link>
                <ReviewLessonLink courseId={card.courseId} lessonId={card.lessonId} />
              </footer>
            </article>
          ))}
        </div>
      )}

      {!due && (
        <nav className="flex justify-between">
          <Button variant="outline" disabled={!offset || action.isPending} onClick={() => setOffset(offset - 10)}>
            Trước
          </Button>
          <Button
            variant="outline"
            disabled={!deck || offset + 10 >= deck.total || action.isPending}
            onClick={() => setOffset(offset + 10)}
          >
            Sau
          </Button>
        </nav>
      )}
    </section>
  )
}
