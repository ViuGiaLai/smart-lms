'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  BookOpen,
  CalendarClock,
  Clock,
  Compass,
  ExternalLink,
  FolderOpen,
  Layers,
  Lock,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  User,
  Users,
} from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { EditorDialog } from '@/components/ui/workspace-action'
import { confirmAction } from '@/components/ui/action-dialog'
import { fieldClass, apiMessage } from '@/components/account/AcademicSelect'
import { StudyDeck } from './StudyCards'
import { base, CardPractice, type Deck, type DeckInfo, type Pair } from './CardPractice'

const labels = { lesson: 'AI từ bài học', class: 'Lớp học', private: 'Riêng tư' }
const scopeStyles: Record<DeckInfo['visibility'], string> = {
  lesson: 'bg-ai-500/12 text-ai-700 dark:text-ai-300 border-ai-500/25',
  class: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25',
  private: 'bg-muted text-secondary-foreground border-border',
}

const tabs = {
  discover: { label: 'Theo bài và lớp', icon: Compass },
  mine: { label: 'Thư viện của tôi', icon: FolderOpen },
  saved: { label: 'Đã lưu', icon: Bookmark },
  due: { label: 'Ôn hôm nay', icon: Clock },
  personal: { label: 'Thẻ cá nhân', icon: Sparkles },
} as const

const blank = () => ({ question: '', answer: '' })
type Audience = { kind: 'class'; id: number; name: string }
type Tab = keyof typeof tabs

function ScopeBadge({ visibility, label }: { visibility: DeckInfo['visibility']; label?: string }) {
  const Icon = visibility === 'lesson' ? Sparkles : visibility === 'class' ? Users : Lock
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${scopeStyles[visibility]}`}
    >
      <Icon className="h-3 w-3 shrink-0" />
      <span className="truncate max-w-[180px]">{label || labels[visibility]}</span>
    </span>
  )
}

function Editor({
  deck,
  close,
  saved,
  uid,
}: {
  deck?: Deck
  close: () => void
  saved: (id: number) => void
  uid: string
}) {
  const [cards, set] = useState<Pair[]>(deck?.cards || [blank(), blank()])
  const [visibility, scope] = useState(deck?.visibility || 'private')
  const [error, fail] = useState('')
  const groups = useQuery({
    queryKey: ['card-groups', uid],
    enabled: visibility === 'class',
    queryFn: async () => (await api.get<Audience[]>(base + '/groups')).data,
    staleTime: 0,
    gcTime: 0,
  })
  const write = useMutation({
    mutationFn: async (body: object) =>
      (deck
        ? await api.put(base + '/' + deck.id, body, { params: { version: deck.version } })
        : await api.post(base, body)
      ).data.id as number,
    onSuccess: saved,
  })

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const fields = new FormData(e.currentTarget)
    const pairs = cards.map((c) => ({ question: c.question.trim(), answer: c.answer.trim() }))
    const title = String(fields.get('title')).trim()
    const subject = String(fields.get('subject')).trim()
    if (title.length < 3 || !subject || pairs.some((c) => !c.question || !c.answer)) {
      return fail('Nhập đủ tên, chủ đề, câu hỏi và đáp án.')
    }
    if (new Set(pairs.map((c) => c.question.toLowerCase())).size !== pairs.length) {
      return fail('Có câu hỏi trùng nhau.')
    }
    if (
      visibility !== 'private' &&
      !(await confirmAction(
        'Chia sẻ bộ thẻ với lớp đã chọn? Chỉ chia sẻ nội dung bạn có quyền sử dụng.',
      ))
    ) {
      return
    }
    fail('')
    write.mutate({ title, subject, visibility, target: Number(fields.get('target')) || null, cards: pairs })
  }

  return (
    <EditorDialog title={deck ? 'Chỉnh sửa bộ thẻ' : 'Tạo bộ thẻ'} close={close} busy={write.isPending}>
      <form className="space-y-4 text-sm" onSubmit={submit}>
        <label className="block space-y-1">
          <span className="text-xs font-semibold text-secondary-foreground">Tên bộ thẻ</span>
          <input
            required
            minLength={3}
            maxLength={150}
            className={fieldClass}
            name="title"
            defaultValue={deck?.title}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1">
            <span className="text-xs font-semibold text-secondary-foreground">Chủ đề</span>
            <input name="subject" required maxLength={80} className={fieldClass} defaultValue={deck?.subject} />
          </label>
          <label className="space-y-1">
            <span className="text-xs font-semibold text-secondary-foreground">Phạm vi</span>
            <select
              className={fieldClass}
              value={visibility}
              onChange={(e) => scope(e.target.value as Deck['visibility'])}
            >
              {(['private', 'class'] as const).map((k) => (
                <option key={k} value={k}>
                  {labels[k]}
                </option>
              ))}
            </select>
          </label>
        </div>
        {visibility === 'class' && (
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-secondary-foreground">
              Chọn {labels[visibility].toLowerCase()}
            </span>
            <select
              key={visibility + groups.dataUpdatedAt}
              required
              className={fieldClass}
              name="target"
              defaultValue={deck?.visibility === visibility ? deck.target : ''}
            >
              <option value="">
                {groups.isPending
                  ? 'Đang tải…'
                  : groups.data?.some((g) => g.kind === visibility)
                    ? 'Chọn nhóm'
                    : 'Chưa có nhóm phù hợp'}
              </option>
              {groups.data
                ?.filter((g) => g.kind === visibility)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
            </select>
            {groups.isError && (
              <button
                type="button"
                className="text-xs font-semibold text-primary hover:underline"
                onClick={() => void groups.refetch()}
              >
                Tải lại
              </button>
            )}
          </label>
        )}
        <p className="text-xs text-muted-foreground">
          {deck
            ? 'Sửa nội dung thẻ sẽ bắt đầu lại lịch ôn của bộ này.'
            : 'Tạo từ 2 đến 60 thẻ. Bộ thẻ AI từ bài học được lưu riêng theo quyền ghi danh.'}
        </p>
        <div className="space-y-2.5">
          {cards.map((pair, i) => (
            <div key={i} className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-xl border border-border/70 bg-muted/40 p-3">
              <div className="grid min-w-0 gap-2 sm:grid-cols-2">
                {(['question', 'answer'] as const).map((k) => (
                  <textarea
                    key={k}
                    rows={2}
                    required
                    maxLength={k === 'question' ? 400 : 2000}
                    value={pair[k]}
                    className={fieldClass + ' min-h-20 py-2'}
                    aria-label={(k === 'question' ? 'Câu hỏi ' : 'Đáp án ') + (i + 1)}
                    placeholder={i + 1 + (k === 'question' ? '. Câu hỏi' : '. Đáp án')}
                    onChange={(e) => set(cards.map((c, j) => (i === j ? { ...c, [k]: e.target.value } : c)))}
                  />
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={cards.length === 2}
                aria-label={'Bỏ thẻ ' + (i + 1)}
                onClick={() => set(cards.filter((_, j) => j !== i))}
              >
                <Trash2 size={15} />
              </Button>
            </div>
          ))}
        </div>
        {(error || write.isError) && (
          <p role="alert" className="text-xs font-medium text-destructive">
            {error || apiMessage(write.error)}
          </p>
        )}
        <div className="sticky bottom-0 flex flex-wrap justify-between gap-2 border-t border-border/70 bg-card py-3">
          <Button
            type="button"
            variant="outline"
            disabled={cards.length >= 60}
            onClick={() => {
              set([...cards, blank()])
              requestAnimationFrame(() =>
                document.querySelector<HTMLTextAreaElement>('[aria-label="Câu hỏi ' + (cards.length + 1) + '"]')?.focus(),
              )
            }}
          >
            + Thêm thẻ
          </Button>
          <Button disabled={write.isPending}>{write.isPending ? 'Đang lưu…' : 'Lưu bộ thẻ'}</Button>
        </div>
      </form>
    </EditorDialog>
  )
}

export function CardLibrary({ uid, student }: { uid: string; student: boolean }) {
  const [tab, change] = useState<Tab>(() =>
    student && typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('tab') === 'personal'
      ? 'personal'
      : 'discover',
  )
  const [term, type] = useState('')
  const [q, search] = useState('')
  const [scope, filter] = useState('all')
  const [offset, page] = useState(0)
  const [id, select] = useState(0)
  const [editing, edit] = useState(false)
  const cache = useQueryClient()
  const prefix = ['card-sets', uid]
  const refresh = () => cache.invalidateQueries({ queryKey: prefix })

  useEffect(() => {
    const t = setTimeout(() => {
      search(term.trim())
      page(0)
    }, 300)
    return () => clearTimeout(t)
  }, [term])

  const list = useQuery({
    queryKey: [...prefix, tab, q, scope, offset],
    enabled: !id && tab !== 'personal',
    queryFn: async () =>
      (await api.get<{ items: DeckInfo[]; more: boolean }>(base, { params: { tab, q, scope, offset } })).data,
    retry: 1,
    staleTime: 0,
    gcTime: 0,
  })
  const detail = useQuery({
    queryKey: [...prefix, id],
    enabled: !!id,
    queryFn: async () => (await api.get<Deck>(base + '/' + id)).data,
    retry: false,
    staleTime: 0,
    gcTime: 0,
    refetchInterval: 60000,
  })
  const deck = detail.isError ? undefined : detail.data

  const action = useMutation({
    mutationFn: async ({ item, remove }: { item: DeckInfo; remove?: boolean }) => {
      if (remove) await api.delete(base + '/' + item.id)
      else await api.put(base + '/' + item.id + '/save', null, { params: { saved: !item.saved } })
    },
    onSuccess: async (_, args) => {
      if (args.remove) select(0)
      await refresh()
    },
  })

  function open(value: number) {
    action.reset()
    select(value)
    window.scrollTo(0, 0)
  }

  function save(item: DeckInfo) {
    return (
      <Button
        variant={item.saved ? 'secondary' : 'outline'}
        aria-pressed={item.saved}
        aria-label={(item.saved ? 'Bỏ lưu ' : 'Lưu ') + item.title}
        size="sm"
        disabled={action.isPending}
        onClick={() => action.mutate({ item })}
        className={`rounded-xl gap-1.5 ${
          item.saved
            ? 'border border-primary/25 bg-primary/10 text-primary hover:bg-primary/15'
            : ''
        }`}
      >
        <Bookmark size={14} fill={item.saved ? 'currentColor' : 'none'} />
        {item.saved ? 'Đã lưu' : 'Lưu'}
      </Button>
    )
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 text-sm [overflow-wrap:anywhere] sm:p-7">
      {action.isError && (
        <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
          {apiMessage(action.error)}
        </p>
      )}

      {id ? (
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Thanh điều hướng quay lại & mở bài gốc */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => open(0)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 py-2 text-xs font-semibold text-foreground shadow-sm transition-colors hover:border-primary/50 hover:text-primary"
            >
              <ArrowLeft size={15} />
              Thư viện thẻ
            </button>

            {deck?.lessonId && (
              <Link
                href={'/courses/' + deck.courseId + '/learn?lessonId=' + deck.lessonId}
                className="inline-flex items-center gap-1.5 rounded-xl border border-primary/25 bg-primary/10 px-3.5 py-2 text-xs font-semibold text-primary transition-colors hover:bg-primary/15"
              >
                <BookOpen size={14} />
                <span>Mở bài học gốc</span>
                <ExternalLink size={13} />
              </Link>
            )}
          </div>

          {detail.isPending ? (
            <div role="status" className="space-y-4 animate-pulse">
              <span className="sr-only">Đang mở bộ thẻ…</span>
              <div className="h-32 rounded-2xl border bg-card" />
              <div className="h-12 rounded-2xl bg-muted" />
              <div className="h-72 rounded-2xl border bg-card" />
            </div>
          ) : !deck ? (
            <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50/70 p-6 text-center text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              {apiMessage(detail.error)}
            </div>
          ) : (
            <>
              {/* Header chi tiết bộ thẻ */}
              <header className="relative overflow-hidden rounded-2xl border border-border/90 bg-card p-5 shadow-sm sm:p-6">
                <div
                  aria-hidden
                  className="pointer-events-none -right-16 -top-16 absolute h-48 w-48 rounded-full bg-gradient-to-br from-brand-500/15 via-ai-500/10 to-transparent blur-2xl"
                />
                <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-2.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ScopeBadge visibility={deck.visibility} />
                      <span className="inline-flex items-center rounded-full bg-muted px-2.5 py-1 text-[11px] font-medium text-secondary-foreground">
                        {deck.subject}
                      </span>
                    </div>

                    <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                      {deck.title}
                    </h1>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-medium text-secondary-foreground">
                        <User className="h-3.5 w-3.5 text-muted-foreground" />
                        {deck.author}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-primary" />
                        {deck.size} thẻ
                      </span>
                      {(deck.mine || deck.saved) && deck.due > 0 && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                          <Clock className="h-3 w-3" />
                          {deck.due} thẻ đến hạn
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {save(deck)}
                    {deck.mine && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => edit(true)}
                          className="gap-1.5 rounded-xl"
                        >
                          <Pencil size={14} />
                          Sửa
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={action.isPending}
                          className="gap-1.5 rounded-xl text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-300"
                          onClick={async () => {
                            if (
                              await confirmAction(
                                'Xóa bộ thẻ và lịch ôn liên quan của tất cả người đã lưu?',
                              )
                            ) {
                              action.mutate({ item: deck, remove: true })
                            }
                          }}
                        >
                          <Trash2 size={14} />
                          Xóa
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </header>

              <CardPractice key={deck.id + '-' + deck.version} deck={deck} due={tab === 'due'} />
            </>
          )}
        </div>
      ) : (
        <>
          {/* Header trang thư viện ôn tập */}
          <header className="relative overflow-hidden rounded-2xl border border-border/90 bg-gradient-to-br from-card via-card to-primary/5 p-5 shadow-sm sm:p-7">
            <div
              aria-hidden
              className="pointer-events-none -right-20 -top-20 absolute h-60 w-60 rounded-full bg-brand-500/10 blur-3xl"
            />
            <div className="relative flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 rounded-full border border-brand-500/20 bg-brand-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700 dark:text-brand-300">
                  <Sparkles className="h-3 w-3" />
                  Ôn tập cách quãng cùng AI
                </div>
                <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                  Ôn tập thông minh
                </h1>
                <p className="max-w-2xl text-xs sm:text-sm text-muted-foreground">
                  Ôn tập các bộ thẻ từ bài giảng, bộ thẻ của lớp học và thẻ ghi nhớ cá nhân với 4 chế độ luyện tập trực quan.
                </p>
              </div>
              <Button
                onClick={() => edit(true)}
                className="gap-2 rounded-xl bg-gradient-to-r from-brand-600 to-ai-600 px-4 py-5 text-sm font-semibold text-white shadow-md shadow-brand-600/20 hover:opacity-95"
              >
                <Plus size={17} />
                Tạo bộ thẻ
              </Button>
            </div>
          </header>

          {/* Thanh tab điều hướng */}
          <nav
            aria-label="Phân loại thư viện thẻ"
            className="flex flex-wrap items-center gap-1.5 rounded-2xl border border-border/80 bg-card/80 p-1.5 shadow-sm"
          >
            {(Object.keys(tabs) as Tab[])
              .filter((t) => student || t !== 'personal')
              .map((t) => {
                const { label, icon: Icon } = tabs[t]
                const active = tab === t
                return (
                  <button
                    key={t}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      change(t)
                      filter('all')
                      type('')
                      search('')
                      page(0)
                      window.history.replaceState(null, '', t === 'personal' ? '/review?tab=personal' : '/review')
                    }}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-semibold transition-all ${
                      active
                        ? 'bg-primary text-primary-foreground shadow-sm'
                        : 'text-muted-foreground hover:bg-muted/70 hover:text-foreground'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </button>
                )
              })}
          </nav>

          {tab === 'personal' ? (
            <StudyDeck />
          ) : (
            <>
              {/* Thanh tìm kiếm & lọc phạm vi */}
              <div className="flex flex-col gap-2.5 rounded-2xl border border-border/80 bg-card/70 p-3 sm:flex-row">
                <label className="relative flex-1">
                  <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="search"
                    aria-label="Tìm bộ thẻ"
                    placeholder="Tìm theo tên bộ thẻ, chủ đề, giảng viên…"
                    maxLength={100}
                    value={term}
                    className={fieldClass + ' h-10 rounded-xl !pl-10'}
                    onChange={(e) => type(e.target.value)}
                  />
                </label>
                <select
                  aria-label="Phạm vi bộ thẻ"
                  value={scope}
                  className={fieldClass + ' h-10 rounded-xl sm:!w-52'}
                  onChange={(e) => {
                    filter(e.target.value)
                    page(0)
                  }}
                >
                  <option value="all">Tất cả phạm vi</option>
                  {Object.entries(labels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>

              {tab === 'due' && (
                <div className="flex items-center gap-2.5 rounded-xl border border-brand-500/20 bg-brand-500/5 px-4 py-3 text-xs sm:text-sm text-secondary-foreground">
                  <CalendarClock className="h-4 w-4 shrink-0 text-primary" />
                  <span>Chọn bộ thẻ bên dưới và dùng chế độ <strong>Lật thẻ</strong> để cập nhật lịch ôn cách quãng.</span>
                </div>
              )}

              {list.isPending ? (
                <div role="status" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  <span className="sr-only">Đang tải thư viện…</span>
                  {Array.from({ length: 6 }, (_, idx) => (
                    <div key={idx} className="animate-pulse rounded-2xl border bg-card p-5 space-y-4">
                      <div className="flex justify-between">
                        <div className="h-6 w-28 rounded-full bg-muted" />
                        <div className="h-8 w-16 rounded-xl bg-muted" />
                      </div>
                      <div className="space-y-2">
                        <div className="h-3 w-1/2 rounded bg-muted" />
                        <div className="h-5 w-full rounded bg-muted" />
                        <div className="h-4 w-2/3 rounded bg-muted" />
                      </div>
                      <div className="h-8 rounded bg-muted" />
                    </div>
                  ))}
                </div>
              ) : list.isError ? (
                <div className="rounded-2xl border bg-card p-6 text-center">
                  <Button onClick={() => void list.refetch()}>Tải lại thư viện</Button>
                </div>
              ) : !list.data?.items.length ? (
                <section className="space-y-4 rounded-2xl border border-dashed border-border bg-card/60 p-10 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                    <Layers className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold text-foreground">
                      {q || scope !== 'all'
                        ? 'Không có kết quả phù hợp'
                        : tab === 'due'
                          ? 'Không có bộ thẻ đến hạn'
                          : 'Chưa có bộ thẻ ở đây'}
                    </h2>
                    <p className="mx-auto max-w-md text-xs sm:text-sm text-muted-foreground">
                      Bạn có thể tạo bộ thẻ mới hoặc mở bài học để sử dụng bộ thẻ AI theo quyền ghi danh.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button
                      variant="outline"
                      onClick={() => {
                        change('discover')
                        filter('all')
                        type('')
                        search('')
                        page(0)
                      }}
                    >
                      Xem tất cả
                    </Button>
                    <Button asChild variant="ghost">
                      <Link href={student ? '/my-courses' : '/instructor/courses'}>Khóa học của tôi →</Link>
                    </Button>
                  </div>
                </section>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {list.data.items.map((d) => (
                    <article
                      key={d.id}
                      className="group flex min-w-0 flex-col rounded-2xl border border-border/90 bg-card p-5 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/50 hover:shadow-md"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <ScopeBadge visibility={d.visibility} label={d.audience} />
                        {save(d)}
                      </div>

                      <button
                        type="button"
                        className="flex flex-1 flex-col gap-2 py-4 text-left"
                        onClick={() => open(d.id)}
                      >
                        <span className="line-clamp-1 text-xs font-medium text-primary/80">
                          {d.subject}
                        </span>
                        <span className="line-clamp-2 text-base font-bold leading-snug text-foreground transition-colors group-hover:text-primary">
                          {d.title}
                        </span>
                        <span className="mt-auto inline-flex items-center gap-1.5 pt-1 text-xs text-muted-foreground">
                          <User className="h-3.5 w-3.5" />
                          {d.mine ? 'Bạn tạo' : d.author}
                        </span>
                      </button>

                      <div className="flex items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <span className="font-semibold text-foreground">{d.size} thẻ</span>
                          {(d.mine || d.saved) && d.due > 0 && (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-700 dark:text-amber-300">
                              {d.due} đến hạn
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => open(d.id)}
                          className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 font-semibold text-primary transition-colors hover:bg-primary/10"
                        >
                          Học ngay <ArrowRight size={14} />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {(offset > 0 || list.data?.more) && (
                <div className="flex justify-center gap-2 pt-2">
                  <Button variant="outline" disabled={!offset} onClick={() => page(offset - 12)}>
                    Trước
                  </Button>
                  <Button variant="outline" disabled={!list.data?.more} onClick={() => page(offset + 12)}>
                    Sau
                  </Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {editing && (!id || deck) && (
        <Editor
          uid={uid}
          deck={deck}
          close={() => edit(false)}
          saved={(newId) => {
            edit(false)
            open(newId)
            void refresh()
          }}
        />
      )}
    </main>
  )
}
