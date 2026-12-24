'use client'

import { useCallback, useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  ArrowRight,
  Award,
  CalendarClock,
  Check,
  CheckCircle2,
  Eye,
  GitCompareArrows,
  Layers,
  ListChecks,
  PenLine,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { apiMessage } from '@/components/account/AcademicSelect'

export type Pair = { question: string; answer: string }
export type DeckInfo = {
  id: number
  title: string
  subject: string
  author: string
  mine: boolean
  saved: boolean
  version: number
  visibility: 'private' | 'lesson' | 'class'
  due: number
  size: number
  audience?: string
}
export type Deck = DeckInfo & {
  cards: Pair[]
  target?: number
  later: number[]
  lessonId?: number
  courseId?: number
}
export const base = '/api/v1/card-sets'

const modes = {
  flip: { label: 'Lật thẻ', icon: Layers },
  choice: { label: 'Trắc nghiệm', icon: ListChecks },
  write: { label: 'Viết đáp án', icon: PenLine },
  match: { label: 'Ghép cặp', icon: GitCompareArrows },
} as const

type Mode = keyof typeof modes

function shuffle<T>(values: T[]) {
  const copy = values.slice()
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi').normalize('NFC')

const optionLetters = ['A', 'B', 'C', 'D']

export function CardPractice({ deck, due }: { deck: Deck; due: boolean }) {
  const [mode, change] = useState<Mode>('flip')
  const [round, restart] = useState(0)

  return (
    <div className="space-y-5">
      {/* Thanh chọn chế độ ôn tập */}
      <div
        role="group"
        aria-label="Chế độ ôn tập"
        className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border/80 bg-muted/60 p-1.5 sm:grid-cols-4"
      >
        {(Object.keys(modes) as Mode[]).map((key) => {
          const { label, icon: Icon } = modes[key]
          const active = key === mode
          return (
            <button
              key={key}
              type="button"
              aria-pressed={active}
              onClick={() => change(key)}
              className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-xs sm:text-sm font-semibold transition-all ${
                active
                  ? 'bg-card text-foreground shadow-sm ring-1 ring-border/80'
                  : 'text-muted-foreground hover:bg-card/50 hover:text-foreground'
              }`}
            >
              <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-primary' : 'text-muted-foreground'}`} />
              <span>{label}</span>
            </button>
          )
        })}
      </div>

      <Session
        key={mode + '-' + round}
        deck={deck}
        mode={mode}
        due={due}
        restart={() => restart((r) => r + 1)}
      />
    </div>
  )
}

function Session({
  deck,
  mode,
  due,
  restart,
}: {
  deck: Deck
  mode: Mode
  due: boolean
  restart: () => void
}) {
  const client = useQueryClient()
  const [order] = useState(() =>
    deck.cards.map((_, i) => i).filter((i) => !due || !deck.later.includes(i)),
  )
  const [step, advance] = useState(0)
  const [score, count] = useState(0)
  const [shown, flip] = useState(false)
  const [input, type] = useState('')
  const [response, answer] = useState('')
  const [schedule, note] = useState('')
  const [picked, pick] = useState<number>()
  const [done, mark] = useState<number[]>([])
  const [mistake, warn] = useState(false)
  const [mixed] = useState(() =>
    order.map((_, i) => (i % 5 === 0 ? shuffle(order.slice(i, i + 5)) : [])).flat(),
  )
  const [options] = useState(() =>
    order.map((i) =>
      shuffle([
        deck.cards[i].answer,
        ...shuffle(
          Array.from(new Set(deck.cards.map((p) => p.answer))).filter(
            (a) => norm(a) !== norm(deck.cards[i].answer),
          ),
        ).slice(0, 3),
      ]),
    ),
  )

  const pos = order[step]
  const card = deck.cards[pos]
  const path = base + '/' + deck.id

  const explain = useMutation({
    mutationFn: async () =>
      (await api.post(path + '/explain', { position: pos, version: deck.version, response })).data
        .explanation as string,
  })

  const next = useCallback(
    (correct: boolean) => {
      if (correct) count((n) => n + 1)
      advance((n) => n + 1)
      flip(false)
      answer('')
      type('')
      explain.reset()
    },
    [explain],
  )

  const rate = useMutation({
    mutationFn: async (remembered: boolean) =>
      (await api.post(path + '/review', { position: pos, version: deck.version, remembered })).data,
    onSuccess: (result, remembered) => {
      note('Lần ôn tiếp theo · ' + new Date(result.dueAt).toLocaleString('vi-VN'))
      next(remembered)
      void client.invalidateQueries({ queryKey: ['card-sets'] })
    },
  })

  const canTrackSchedule = Boolean(deck.mine || deck.saved)
  const handleRateFlip = useCallback(
    (remembered: boolean) => {
      if (rate.isPending) return
      if (canTrackSchedule && !deck.later.includes(pos)) {
        rate.mutate(remembered)
      } else {
        next(remembered)
      }
    },
    [canTrackSchedule, deck.later, next, pos, rate],
  )

  const start = Math.floor(step / 5) * 5
  const finished = step >= order.length
  const correct = Boolean(card && norm(response) === norm(card.answer))
  const progressPercent = order.length ? Math.round((100 * step) / order.length) : 0
  const accuracyPercent = order.length ? Math.round((100 * score) / order.length) : 0

  // Phím tắt tiện lợi cho chế độ Lật thẻ (Space để lật, 1 = Cần ôn lại, 2 = Đã nhớ)
  useEffect(() => {
    if (mode !== 'flip' || finished || !card) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const tag = (event.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON' || tag === 'A') {
        return
      }
      if (event.code === 'Space' && !shown) {
        event.preventDefault()
        flip(true)
      } else if (shown && event.key === '1') {
        event.preventDefault()
        handleRateFlip(false)
      } else if (shown && event.key === '2') {
        event.preventDefault()
        handleRateFlip(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [mode, finished, card, shown, handleRateFlip])

  return (
    <section className="space-y-4">
      {/* Thanh trạng thái phiên ôn tập (HUD) */}
      <div className="rounded-xl border border-border/80 bg-card/80 px-4 py-3 shadow-sm space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-lg bg-primary/10 px-2.5 py-1 font-semibold tabular-nums text-primary">
              {finished ? 'Hoàn thành' : `Thẻ ${step + 1} / ${order.length}`}
            </span>
            {mode === 'match' && !finished && (
              <span className="text-muted-foreground">
                Nhóm {Math.floor(step / 5) + 1} / {Math.max(1, Math.ceil(order.length / 5))}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/10 px-2.5 py-1 font-semibold tabular-nums text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {mode === 'flip' ? 'Đã nhớ' : 'Đúng'}: {score}
            </span>
            {step > 0 && !finished && (
              <button
                type="button"
                onClick={restart}
                title="Bắt đầu lại lượt ôn"
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
              >
                <RotateCcw className="h-3 w-3" />
                <span className="hidden sm:inline">Làm lại</span>
              </button>
            )}
          </div>
        </div>

        <div
          role="progressbar"
          aria-valuenow={progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Tiến độ phiên ôn tập"
          className="h-2 w-full overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-brand-500 via-ai-500 to-emerald-400 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Nội dung chính theo chế độ */}
      {finished ? (
        <div className="relative overflow-hidden rounded-2xl border border-border bg-card p-8 text-center shadow-sm sm:p-10">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-brand-500 via-ai-500 to-emerald-400"
          />
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 ring-1 ring-emerald-500/20">
            <Award className="h-7 w-7" />
          </div>
          <h3 className="text-xl font-bold text-foreground sm:text-2xl">
            {order.length ? 'Bạn đã ôn hết lượt này!' : 'Chưa có thẻ đến hạn'}
          </h3>
          {order.length > 0 ? (
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Bạn đạt{' '}
              <span className="font-bold text-foreground">
                {score}/{order.length}
              </span>{' '}
              thẻ ({accuracyPercent}%). Lặp lại đều đặn giúp ghi nhớ kiến thức lâu hơn.
            </p>
          ) : (
            <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
              Các thẻ trong bộ này hiện chưa đến lịch ôn lại. Bạn có thể chọn ôn toàn bộ thẻ bên dưới.
            </p>
          )}
          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <Button
              onClick={restart}
              className="gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 px-5 text-white hover:opacity-95"
            >
              <RotateCcw className="h-4 w-4" />
              Ôn lại
            </Button>
          </div>
        </div>
      ) : mode === 'match' ? (
        <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-3">
            <p className="text-xs sm:text-sm font-medium text-secondary-foreground">
              Chọn câu hỏi bên trái, sau đó chọn đáp án tương ứng bên phải.
            </p>
            {mistake && (
              <p
                role="status"
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-3 py-1 text-xs font-semibold text-rose-600 dark:text-rose-300"
              >
                <XCircle className="h-3.5 w-3.5" />
                Chưa khớp, hãy chọn lại.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[order, mixed].map((list, col) => (
              <div key={col} className="space-y-2.5">
                <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                  {col === 0 ? 'Câu hỏi' : 'Đáp án'}
                </p>
                {list.slice(start, start + 5).map((i) => {
                  const isMatched = done.includes(i)
                  const isSelected = !col && picked === i
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={isMatched || (!!col && picked === undefined)}
                      aria-pressed={isSelected}
                      onClick={() => {
                        if (!col) {
                          warn(false)
                          pick(i)
                          return
                        }
                        if (picked === undefined) return
                        if (deck.cards[picked].answer !== deck.cards[i].answer) {
                          warn(true)
                          return
                        }
                        const other = order
                          .slice(start, start + 5)
                          .find((k) => !done.includes(k) && deck.cards[k].answer === deck.cards[i].answer)
                        const right = mixed
                          .slice(start, start + 5)
                          .find(
                            (k) => !done.includes(k) && deck.cards[k].answer === deck.cards[picked].answer,
                          )
                        if (other !== undefined && right !== undefined) {
                          mark([...done, picked])
                          pick(undefined)
                          next(!mistake)
                          warn(false)
                        }
                      }}
                      className={`flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border p-3.5 text-left text-xs sm:text-sm font-medium transition-all ${
                        isMatched
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 opacity-65'
                          : isSelected
                            ? 'border-primary bg-primary/10 text-primary ring-2 ring-primary/25 shadow-sm'
                            : 'border-border bg-background/60 text-foreground hover:border-primary/50 hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-60'
                      }`}
                    >
                      <span className="leading-snug">{col ? deck.cards[i].answer : deck.cards[i].question}</span>
                      {isMatched && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />}
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Sân khấu Thẻ học chính */}
          <div className="relative overflow-hidden rounded-2xl border border-border/90 bg-card shadow-md">
            <div
              aria-hidden
              className="h-1.5 w-full bg-gradient-to-r from-brand-500 via-ai-500 to-emerald-400"
            />
            <div
              aria-hidden
              className="pointer-events-none -right-20 -top-20 absolute h-56 w-56 rounded-full bg-primary/5 blur-2xl"
            />

            {/* Thanh meta phía trên mặt thẻ */}
            <div className="relative flex items-center justify-between border-b border-border/60 bg-muted/30 px-5 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 rounded-full ${shown || response ? 'bg-emerald-500' : 'bg-brand-500'}`} />
                {mode === 'flip'
                  ? shown
                    ? 'Mặt sau · Đáp án'
                    : 'Mặt trước · Câu hỏi'
                  : 'Câu hỏi'}
              </span>
              {mode === 'flip' && !shown && (
                <span className="hidden sm:inline-flex items-center gap-1 font-normal normal-case tracking-normal text-muted-foreground/80">
                  Nhấn <kbd className="rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px]">Space</kbd> để lật thẻ
                </span>
              )}
            </div>

            {/* Nội dung câu hỏi & đáp án */}
            <div className="relative flex min-h-[260px] sm:min-h-[300px] flex-col items-center justify-center gap-6 p-6 text-center sm:p-10">
              <h3 className="max-w-2xl whitespace-pre-wrap text-lg font-bold leading-relaxed text-foreground sm:text-xl">
                {card.question}
              </h3>

              {(shown || response) && (
                <div className="w-full max-w-2xl rounded-xl border border-brand-500/20 bg-gradient-to-br from-brand-500/10 via-ai-500/5 to-card p-5 text-left shadow-sm">
                  <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-primary">
                    Đáp án chuẩn
                  </p>
                  <p className="whitespace-pre-wrap text-sm sm:text-base leading-relaxed text-foreground">
                    {card.answer}
                  </p>
                </div>
              )}

              {mode === 'flip' && !shown && (
                <Button
                  type="button"
                  onClick={() => flip(true)}
                  className="gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 px-6 py-5 text-sm font-semibold text-white shadow-md shadow-brand-600/20 hover:opacity-95"
                >
                  <Eye className="h-4 w-4" />
                  Xem đáp án
                </Button>
              )}
            </div>
          </div>

          {/* Điều khiển đánh giá ở chế độ Lật thẻ */}
          {mode === 'flip' && shown && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={rate.isPending}
                onClick={() => handleRateFlip(false)}
                className="min-w-[155px] gap-2 rounded-xl border-amber-500/40 bg-card py-5 text-sm font-semibold text-amber-700 hover:bg-amber-500/10 hover:text-amber-800 dark:text-amber-300 dark:hover:text-amber-200"
              >
                <RotateCcw className="h-4 w-4" />
                Cần ôn lại
              </Button>
              <Button
                type="button"
                disabled={rate.isPending}
                onClick={() => handleRateFlip(true)}
                className="min-w-[155px] gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 py-5 text-sm font-semibold text-white shadow-md shadow-emerald-600/20 hover:opacity-95"
              >
                <Check className="h-4 w-4" />
                Đã nhớ
              </Button>
            </div>
          )}

          {/* Chế độ Trắc nghiệm */}
          {!response && mode === 'choice' && (
            <div className="grid gap-3 sm:grid-cols-2">
              {options[step].map((option, optIdx) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => answer(option)}
                  className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/60 hover:shadow-md"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-muted text-xs font-bold text-secondary-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                    {optionLetters[optIdx] ?? optIdx + 1}
                  </span>
                  <span className="pt-0.5 text-sm font-medium leading-snug text-foreground">{option}</span>
                </button>
              ))}
            </div>
          )}

          {/* Chế độ Viết đáp án */}
          {!response && mode === 'write' && (
            <form
              className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault()
                answer(input.trim())
              }}
            >
              <input
                required
                maxLength={2000}
                aria-label="Đáp án của bạn"
                value={input}
                onChange={(e) => type(e.target.value)}
                placeholder="Nhập câu trả lời của bạn..."
                className="h-11 flex-1 rounded-xl border border-input bg-background px-4 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
              />
              <Button
                type="submit"
                disabled={!input.trim()}
                className="h-11 gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 px-5 text-white hover:opacity-95"
              >
                <span>Kiểm tra</span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          )}

          {/* Phản hồi sau khi trả lời (Trắc nghiệm / Viết đáp án) */}
          {response && (
            <div className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div
                role="status"
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-sm font-medium ${
                  correct
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                }`}
              >
                {correct ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>
                  {correct ? 'Chính xác!' : 'Chưa trùng đáp án mẫu'} · Bạn trả lời “{response}”
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {!correct && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={explain.isPending}
                    onClick={() => explain.mutate()}
                    className="gap-2 rounded-xl border-brand-500/30 text-brand-700 hover:bg-brand-500/10 dark:text-brand-300"
                  >
                    <Sparkles className="h-4 w-4" />
                    {explain.isPending ? 'Đang giải thích…' : 'Nhờ AI giải thích'}
                  </Button>
                )}
                <Button
                  type="button"
                  onClick={() => next(correct)}
                  className="ml-auto gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 px-5 text-white hover:opacity-95"
                >
                  <span>Tiếp tục</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>

              {explain.data && (
                <div className="rounded-xl border border-ai-500/20 bg-ai-500/5 p-4 text-sm leading-relaxed text-foreground">
                  <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-ai-600 dark:text-ai-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Giải thích từ Gia sư AI
                  </p>
                  <p className="whitespace-pre-wrap">{explain.data}</p>
                </div>
              )}

              {explain.isError && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {apiMessage(explain.error)}
                </p>
              )}
            </div>
          )}
        </>
      )}

      {/* Ghi chú lịch ôn cá nhân */}
      {mode === 'flip' && (
        <div className="flex items-center justify-center gap-2 text-center text-xs text-muted-foreground">
          <CalendarClock className="h-3.5 w-3.5 shrink-0 text-primary/70" />
          <span>
            {schedule ||
              (canTrackSchedule
                ? 'Đánh giá thẻ đến hạn để cập nhật lịch ôn cách quãng cá nhân.'
                : 'Lưu bộ thẻ để bật lịch ôn cá nhân thông minh.')}
          </span>
        </div>
      )}

      {rate.isError && (
        <p role="alert" className="text-center text-xs font-medium text-destructive">
          {apiMessage(rate.error)}
        </p>
      )}
    </section>
  )
}
