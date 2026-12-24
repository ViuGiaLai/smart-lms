'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bookmark,
  BookmarkCheck,
  Captions,
  Check,
  CirclePlay,
  BookOpenCheck,
  NotebookPen,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { clock, cueAt, type Cue, type Practice } from './video-study'
import s from './YouTubeRoom.module.css'

type Mark = { at: number; note: string }
const tabs = [
  { id: 'captions', name: 'Phụ đề', icon: Captions },
  { id: 'parts', name: 'Kiến thức', icon: BookOpenCheck },
  { id: 'notes', name: 'Ghi chú', icon: NotebookPen },
  { id: 'saved', name: 'Đã lưu', icon: Bookmark },
] as const

export default function VideoNotebook({
  rows, layout, askAt, captionAction,
  current,
  captionLabel,
  storageKey,
  time,
  seek,
  questions,
  points,
  reviewStatus,
  applyPoint,
  onPractice,
}: {
  layout: string
  askAt: (at: number) => void
  captionAction: React.ReactNode
  rows: Cue[]
  current: number
  captionLabel?: string
  storageKey: string
  time: number
  seek: (seconds: number) => void
  questions: Practice[]
  points: string[]
  reviewStatus: string
  applyPoint: (point: string) => void
  onPractice: (index: number) => void
}) {
  const [tab, setTab] = useState<(typeof tabs)[number]['id']>('captions')
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState(false)
  const [marks, setMarks] = useState<Mark[]>([])
  const [failed, setFailed] = useState(false)
  const [draft, setDraft] = useState<Mark>()
  const [deleting, setDeleting] = useState<Mark>()
  const [follow, setFollow] = useState(true)
  const scroll = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  const now = Math.floor(time)
  const bookmarked = marks.some((mark) => !mark.note && mark.at === now)

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]')
      if (Array.isArray(saved))
        setMarks(saved.filter((m) => m && typeof m.note === 'string' && Number.isFinite(m.at) && m.at >= 0))
    } catch {
      setFailed(true)
    }
  }, [storageKey])

  function save(next: Mark[]) {
    next.sort((a, b) => a.at - b.at)
    setMarks(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  function edit(item: Mark) {
    setDraft(item)
    setDeleting(undefined)
    setTab('notes')
  }
  const [offset, setOffset] = useState(0)
  useEffect(() => {
    const area = scroll.current,
      item = active.current
    if (follow && !search && tab === 'captions' && area && item) {
      area.scrollTop = item.offsetTop - (area.clientHeight - item.clientHeight) / 2
    }
  }, [follow, current, tab, search, offset, layout, rows])
  const indexed = useMemo(() => rows.map((cue, i) => ({ ...cue, i })), [rows])
  const lines = useMemo(() => {
    const term = query.trim().toLocaleLowerCase()
    if (!term) return indexed
    return indexed.filter(cue =>
      cue.text.toLocaleLowerCase().includes(term))
  }, [indexed, query])
  // Limit mounted caption buttons on long videos while keeping every line searchable.
  const pageSize = 100
  useEffect(() => {
    if (!search && follow && current >= 0) setOffset(Math.floor(current / pageSize) * pageSize)
  }, [current, search, follow, tab])
  const visible = lines.slice(offset, offset + pageSize)
  function page(next: number) {
    setFollow(false)
    setOffset(next)
    if (scroll.current) scroll.current.scrollTop = 0
  }
  const filtered = marks.filter((m) => (tab === 'notes' ? m.note : !m.note))

  return (
    <section className={s.notebook} aria-label="Sổ tay video">
      <div className={s.tabs}>
        {tabs.map(({ id, name, icon: Icon }) => (
          <button
            type="button"
            key={id}
            aria-pressed={tab === id}
            onClick={() => {
              setTab(id)
              setOffset(0)
              setSearch(false)
              setQuery('')
              setDeleting(undefined)
              setFollow(true)
              if (scroll.current) scroll.current.scrollTop = 0
            }}
          >
            <Icon size={16} />
            {name}
            {id === 'notes' && draft ? ' •' : ''}
          </button>
        ))}
        <div className={s.spacer} />
        {tab === 'captions' && !!rows.length && captionLabel && (
          <span className="rounded-md bg-primary/10 px-2 py-1 text-xs font-medium text-primary" title="Nguồn hoặc ngôn ngữ phụ đề">{captionLabel}</span>
        )}
        {tab === 'captions' && !!rows.length && (
          <button
            type="button"
            aria-label="Tìm phụ đề"
            title="Tìm phụ đề"
            onClick={() => {
              setQuery('')
              setOffset(0)
              setSearch(!search)
            }}
          >
            <Search size={17} />
          </button>
        )}
        <button
          type="button"
          className={s.icon}
          aria-label={'Ghi chú tại ' + clock(now)}
          title="Thêm ghi chú"
          onClick={() => edit(draft || marks.find((m) => m.note && m.at === now) || { at: now, note: '' })}
        >
          <NotebookPen size={17} />
        </button>
        <button
          type="button"
          className={s.icon}
          aria-label={(bookmarked ? 'Bỏ lưu ' : 'Lưu mốc ') + clock(now)}
          title={(bookmarked ? 'Bỏ lưu ' : 'Lưu mốc ') + clock(now)}
          onClick={() => {
            save(bookmarked ? marks.filter((m) => m.note || m.at !== now) : [...marks, { at: now, note: '' }])
            if (!bookmarked) setTab('saved')
          }}
        >
          {bookmarked ? <BookmarkCheck size={18} /> : <Bookmark size={18} />} {clock(now)}
        </button>
      </div>
      {failed && (
        <p role="alert" className={s.notice}>
          Bộ nhớ trình duyệt không khả dụng. Ghi chú mới chỉ giữ trong phiên này.
        </p>
      )}
      {search && tab === 'captions' && (
        <div className={s.inline}>
          <input
            type="search"
            autoFocus
            placeholder="Tìm trong phụ đề…"
            aria-label="Từ khóa phụ đề"
            value={query}
            onChange={(e) => {
              setOffset(0)
              setQuery(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setQuery('')
                setOffset(0)
                setFollow(true)
                setSearch(false)
              }
            }}
          />
          <span>{lines.length} dòng</span>
          <button
            aria-label="Đóng tìm kiếm"
            onClick={() => {
              setQuery('')
              setOffset(0)
              setFollow(true)
              setSearch(false)
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {tab === 'notes' && draft && (
        <form
          className={s.inline}
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.note.trim()) return
            save([
              ...marks.filter((m) => !m.note || m.at !== draft.at),
              { at: draft.at, note: draft.note.trim() },
            ])
            setDraft(undefined)
          }}
        >
          <time>{clock(draft.at)}</time>
          <input
            key={draft.at}
            autoFocus
            maxLength={1200}
            aria-label="Nội dung ghi chú"
            value={draft.note}
            placeholder="Ghi lại ý cần nhớ…"
            onChange={(e) => setDraft({ ...draft, note: e.target.value })}
          />
          <button className={s.primary} disabled={!draft.note.trim()}>
            <Check size={15} />
            Lưu
          </button>
          <button type="button" onClick={() => setDraft(undefined)}>
            Hủy
          </button>
        </form>
      )}
      {tab === 'captions' && !search && !follow && (
        <button className={s.follow} onClick={() => setFollow(true)}>
          Theo video
        </button>
      )}
      <div
        ref={scroll}
        className={s.lines}
        onWheel={() => {
          if (tab === 'captions' && lines.length > 4) setFollow(false)
        }}
        onTouchMove={() => setFollow(false)}
      >
        {tab === 'captions' &&
          (!rows.length ? captionAction || (
            <p className={s.plain}>
              Bài này chưa có phụ đề. Bạn vẫn có thể lưu mốc và ghi chú khi xem.
            </p>
          ) : lines.length ? (
            <>
              {offset > 0 && (
                <button className={s.textButton} onClick={() => page(Math.max(0, offset - pageSize))}>
                  Phụ đề trước
                </button>
              )}
              {visible.map(({ start, text, i }) => (
                <div key={i} className={s.cueRow}>
                <button
                  className={s.line}
                  ref={i === current ? active : undefined}
                  aria-current={i === current ? 'true' : undefined}
                  onClick={() => {
                    seek(start)
                    setSearch(false)
                    setOffset(Math.floor(i / pageSize) * pageSize)
                    setQuery('')
                    setFollow(true)
                  }}
                >
                  <time>{clock(start)}</time>
                  <span>{text}</span>
                  {i === current && <CirclePlay size={16} />}
                </button>
                <button className={s.askCue} aria-label={'Hỏi AI tại '+clock(start)} onClick={()=>askAt(start)}>Hỏi AI</button>
                </div>
              ))}
              {offset + pageSize < lines.length && (
                <button className={s.textButton} onClick={() => page(offset + pageSize)}>
                  Phụ đề tiếp theo
                </button>
              )}
            </>
          ) : (
            <p className={s.plain}>Không có phụ đề khớp với từ khóa.</p>
          ))}
        {tab === 'parts' && (
          <>
            {questions.some((q) => q.check) && <small>Kiểm tra theo đoạn video</small>}
            {questions.map(
              (q, i) =>
                q.check &&
                q.start !== undefined && (
                  <div key={i} className={s.mark}>
                    <button className={s.line} onClick={() => seek(q.start!)}>
                      <time>{clock(q.start)}</time>
                      <span>{q.topic || q.question}</span>
                    </button>
                    <button className={s.secondary} onClick={() => onPractice(i)}>
                      Luyện tập
                    </button>
                  </div>
                ),
            )}
            {points.length > 0 && <small>Ý chính của bài</small>}
            {points.map((point, i) => (
              <div key={i} className={s.mark}>
                <div className={s.point}>
                  <b>{i + 1}</b>
                  <span>{point}</span>
                </div>
                <button
                  className={s.secondary}
                  title="Soạn yêu cầu luyện tập với Gia sư AI"
                  onClick={() => applyPoint(point)}
                >
                  Vận dụng
                </button>
              </div>
            ))}
            {questions.some((q) => !q.check) && <small>Trả lời bằng lời của bạn</small>}
            {questions.map(
              (q, i) =>
                !q.check && (
                  <button key={i} className={s.line} onClick={() => onPractice(i)}>
                    <BookOpenCheck size={15} />
                    <span>{q.question}</span>
                  </button>
                ),
            )}
            {!points.length && !questions.length && (
              <p role="status" className={s.plain}>
                {reviewStatus}
              </p>
            )}
          </>
        )}
        {(tab === 'notes' || tab === 'saved') && (
          <>
            {!filtered.length && !draft && (
              <p className={s.plain}>
                {tab === 'notes'
                  ? 'Ghi lại điều bạn muốn nhớ ở thời điểm đang xem.'
                  : 'Dùng biểu tượng dấu trang bên cạnh thời gian để lưu đoạn cần xem lại.'}
              </p>
            )}
            {tab === 'notes' && !draft && (
              <button
                className={s.secondary}
                onClick={() => edit(marks.find((m) => m.note && m.at === now) || { at: now, note: '' })}
              >
                Ghi chú lúc {clock(now)}
              </button>
            )}
            {filtered.map((m) => (
              <div key={m.at} className={s.mark}>
                <button className={s.line} onClick={() => seek(m.at)}>
                  <time>{clock(m.at)}</time>
                  <span>{m.note || rows[cueAt(rows, m.at)]?.text || 'Xem lại từ đây'}</span>
                </button>
                {deleting === m ? (
                  <>
                    <button
                      onClick={() => {
                        save(marks.filter((mark) => mark !== m))
                        setDeleting(undefined)
                        if (draft?.at === m.at) setDraft(undefined)
                      }}
                    >
                      Xác nhận xóa
                    </button>
                    <button onClick={() => setDeleting(undefined)}>Hủy</button>
                  </>
                ) : (
                  <>
                    {m.note && (
                      <button aria-label="Sửa ghi chú" onClick={() => edit(m)}>
                        <Pencil size={15} />
                      </button>
                    )}
                    <button aria-label="Xóa mục" onClick={() => setDeleting(m)}>
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            ))}
            <small>Lưu riêng cho tài khoản trên trình duyệt này.</small>
          </>
        )}
      </div>
    </section>
  )
}
