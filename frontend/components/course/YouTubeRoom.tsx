'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLocalCaptions } from './useLocalCaptions'
import { StudyPlayerSlot } from './StudyPlayer'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  CirclePlay,
  PanelsTopLeft,
  Pin,
  ChevronLeft,
  Lightbulb,
  ListChecks,
  MessageCircle,
  PanelLeft,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import VideoPlayer from './VideoPlayer'
import WrittenPractice from './WrittenPractice'
import DubbingDialog from './DubbingDialog'
import VideoNotebook from './VideoNotebook'
import { captions, clock, crossing, cueAt, practiceFor, type ReviewData } from './video-study'
import s from './YouTubeRoom.module.css'

const ChatBox = dynamic(() => import('@/components/ai-tutor/ChatBox'), {
  loading: () => (
    <p className={s.plain} role="status">
      Đang mở Gia sư AI…
    </p>
  ),
})
const toolNames = { overview: 'Nội dung', materials: 'Tài liệu', quiz: 'Kiểm tra', summary: 'Ôn tập AI' }
type Tool = keyof typeof toolNames
type Lesson = {
  id: string | number
  title: string
  duration?: number | string
  transcript?: string
  subtitleLanguage?: string | null
  captionSource?: string
  description?: string
  section_id?: number | null
  required?: boolean
}
type Props = {
  player: React.ComponentProps<typeof VideoPlayer>
  lesson: Lesson
  lessons: Lesson[]
  sections: Record<string, string>
  courseId: string
  courseTitle: string
  videoId: string
  userId: string
  student: boolean
  completed: string[]
  progress: number
  next?: string | number
  change: (id: string | number) => void
  complete: () => void
  status: string
  notices: React.ReactNode
  hasMaterials: boolean
  hasQuiz: boolean
  fetchCaptions: () => Promise<void>
  tools: React.ReactNode
  tab: Tool
  select: (tab: Tool) => void
  openTool?: boolean
  review?: ReviewData | null
  reviewMessage: string
  waiting: boolean
  chat?: boolean
  draft?: string
  selection?: { token: number; text: string }
}
type Outcome = 'ok' | 'review' | 'skip'
const layouts = { standard: 'Mặc định', coach: 'Gia sư bên trái', notes: 'Sổ tay song song', cinema: 'Tập trung' }
type Layout = keyof typeof layouts
type Modal = 'course' | 'tools' | 'recap' | null

export default function YouTubeRoom(props: Props) {
  const { lesson, player, courseId, courseTitle, review, student, completed } = props
  const id = String(lesson.id)
  const number = props.lessons.findIndex((item) => String(item.id) === id) + 1
  const done = completed.includes(id)
  const key = 'smart-lms:video:' + props.userId + ':' + courseId + ':' + id + ':' + props.videoId
  const [modal, setModal] = useState<Modal>(props.openTool && !props.chat ? 'tools' : null)
  const [chat, setChat] = useState(!!props.chat)
  const [layout, setLayout] = useState<Layout>('standard')
  const [pin, setPin] = useState<number>()
  const [fetching, setFetching] = useState(false)
  const [captionError, setCaptionError] = useState('')
  const layoutKey = 'smart-lms:video-layout:' + props.userId
  useEffect(() => {
    try {
      const saved = localStorage.getItem(layoutKey)
      if (saved && Object.prototype.hasOwnProperty.call(layouts,saved) && !(props.chat && ['notes','cinema'].includes(saved))) setLayout(saved as Layout)
    } catch {}
  }, [layoutKey, props.chat])
  function chooseLayout(value: Layout) {
    setLayout(value)
    try {localStorage.setItem(layoutKey,value)} catch {}
  }
  function revealTutor() {
    if (layout === 'notes' || layout === 'cinema') setLayout('standard')
  }
  async function loadCaptions() {
    if (fetching) return
    setFetching(true)
    setCaptionError('')
    local.start()
    try { await props.fetchCaptions() }
    catch (err: any) {
      const detail = err?.response?.data?.detail
      setCaptionError(typeof detail === 'string' ? detail : 'Không lấy được phụ đề. Vui lòng thử lại sau.')
    } finally {setFetching(false)}
  }
  const [auto, setAuto] = useState(false)
  const [pauseToken, setPause] = useState(0)
  const [seekRequest, setSeek] = useState<{ seconds: number; token: number }>()
  const [time, setTime] = useState(player.startSeconds || 0)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = useRef(time)
  const official = useMemo(() => captions(lesson.transcript), [lesson.transcript])
  const [dubbingOpen, setDubbingOpen] = useState(false)
  const local = useLocalCaptions(props.videoId, duration || Number(lesson.duration) || 0, student && !official.length, setDubbingOpen)
  const rows = official.length ? official : local.rows
  const blockedTrack = lesson.captionSource === 'invalid'
  const captionMessage = blockedTrack
    ? 'Tệp phụ đề không khớp video. Hãy báo giảng viên kiểm tra lại.'
    : lesson.captionSource === 'mismatch'
      ? 'Mốc nhập tay vượt thời lượng video. Hãy lấy phụ đề từ YouTube.'
      : lesson.captionSource === 'notes'
        ? 'Bài có dàn ý nhập tay. Lấy phụ đề YouTube để theo dõi lời giảng.'
        : 'CC lấy lời gốc. Phụ đề Dubbing lấy bản dịch và giữ tiếng gốc.'
  const questions = useMemo(() => {
    const practice = practiceFor(review, official)
    return practice[0]?.check ? [...practice, ...practiceFor(review, [])] : practice
  }, [review, official])
  const revision = useMemo(() => JSON.stringify(questions), [questions])
  const [application, setApplication] = useState<{ text: string; token: number }>()
  const points = useMemo(
    () => (review?.key_points || []).filter((p) => typeof p === 'string' && p.trim()),
    [review],
  )
  const [index, setIndex] = useState(-1)
  const [retry, setRetry] = useState(false)
  const [hint, setHint] = useState(false)
  const [answer, setAnswer] = useState<number>()
  const [results, setResults] = useState<Record<number, Outcome>>({})
  const seen = useRef(new Set<number>())
  const repeat = useRef<number>()
  const [replaying, setReplaying] = useState(false)
  useEffect(() => {
    seen.current.clear()
    repeat.current = undefined
    setReplaying(false)
    setResults({})
    setIndex(-1)
    setAnswer(undefined)
  }, [revision])
  const item = questions[index]
  const check = retry && item?.check?.retry ? item.check.retry : item?.check
  // A question is tied to the passage just finished, even if the next cue
  // begins at exactly the same second. A manual seek returns to live context.
  const questionTime = item?.end !== undefined ? Math.max(item.start ?? 0, item.end - 1) : undefined
  const focusTime = !playing && questionTime !== undefined ? questionTime : time
  const current = cueAt(rows, focusTime)
  const correct = answer !== undefined && check?.correct === answer
  const attempted = Object.values(results).filter((x) => x !== 'skip').length
  const mastered = Object.values(results).filter((x) => x === 'ok').length
  const upcoming = questions.reduce(
    (best, q, i) =>
      q.end !== undefined &&
      q.end > time &&
      !seen.current.has(i) &&
      (best < 0 || q.end < questions[best].end!)
        ? i
        : best,
    -1,
  )
  const remaining = questions.findIndex((_, i) => !results[i])
  const missed = questions.findIndex((_, i) => results[i] === 'review')
  const next =
    missed !== -1
      ? missed
      : remaining !== -1
        ? remaining
        : questions.findIndex((_, i) => results[i] === 'skip')
  const stage = useRef<HTMLDivElement>(null)
  const [wholeLesson, setWholeLesson] = useState(false)
  const askedAt = pin ?? focusTime
  const segment = !wholeLesson && askedAt <= 86400 && (pin !== undefined || current >= 0) && (!item || questionTime !== undefined)
  function askAt(at: number) {
    setIndex(-1)
    setAnswer(undefined)
    setWholeLesson(false)
    setPin(at)
    setApplication({token:Date.now(),text:'Giải thích đoạn này và cho một ví dụ áp dụng trong bài học.'})
    message()
  }
  const promptContext =
    item && !playing
      ? 'Câu đang luyện: ' +
        (check?.question || item.question) +
        (check && answer !== undefined
          ? ' Tôi đã chọn “' +
            check.options[answer] +
            '”. ' +
            (correct ? 'Vì sao lựa chọn này đúng?' : 'Tôi sai ở bước nào?')
          : ' Hãy gợi ý cách suy nghĩ, chưa cần đưa đáp án.')
      : undefined
  const pause = () => {
    setPause((n) => n + 1)
    setPlaying(false)
  }
  useEffect(() => {
    const failed = () => setDubbingOpen(true)
    document.addEventListener('smarttutor-open-failed', failed)
    return () => document.removeEventListener('smarttutor-open-failed', failed)
  }, [])
  const languageTools = useMemo(() => ({ open: () => setDubbingOpen(true) }), [])

  function open(which: Modal) {
    setModal(which)
  }
  function tools(tab: Tool) {
    props.select(tab)
    open('tools')
  }
  function message() {
    revealTutor()
    setChat(true)
  }
  useEffect(() => {
    if (props.selection) {
      setLayout(prev=>prev === "cinema" || prev === "notes" ? "standard" : prev)
      setPin(undefined)
      setModal(null)
      setApplication(undefined)
      setWholeLesson(true)
      setChat(true)
    }
  }, [props.selection])
  useEffect(() => {
    try {
      setAuto(localStorage.getItem('smart-lms:auto-pause:' + props.userId) === 'on')
    } catch {}
  }, [props.userId])
  useEffect(() => {
    if (stage.current) stage.current.scrollTop = 0
  }, [index, retry, chat])
  useEffect(() => {
    if (answer !== undefined && stage.current) stage.current.scrollTop = stage.current.scrollHeight
  }, [answer])

  function seek(at: number, replay?: number) {
    if (!Number.isFinite(at)) return
    const seconds = Math.min(duration || 86400, Math.max(0, Math.floor(at)))
    last.current = seconds
    setTime(seconds)
    if (item) {
      setIndex(-1)
      setAnswer(undefined)
    }
    repeat.current = replay
    setReplaying(replay !== undefined)
    setSeek((prev) => ({ seconds, token: (prev?.token || 0) + 1 }))
  }
  function practice(i: number, alternative = false) {
    revealTutor()
    setPin(undefined)
    setWholeLesson(false)
    setChat(false)
    setModal(null)
    repeat.current = undefined
    setReplaying(false)
    if (!questions[i]) {
      tools('summary')
      return
    }
    pause()
    seen.current.add(i)
    setIndex(i)
    setRetry(alternative)
    setAnswer(undefined)
    setHint(false)
  }
  function record(outcome: Outcome) {
    setResults((prev) => ({ ...prev, [index]: outcome }))
  }
  function resume() {
    if (!results[index]) record('skip')
    setIndex(-1)
    setChat(false)
    setAnswer(undefined)
    if (!duration || time < duration - 1) seek(last.current)
  }
  function replay(i: number) {
    const q = questions[i]
    if (q.start === undefined) return
    setModal(null)
    setIndex(-1)
    setChat(false)
    setAnswer(undefined)
    seek(q.start, i)
  }
  function progress(p: number, position: number, paused?: boolean) {
    player.onProgress?.(p, position, paused)
    if (!Number.isFinite(position)) return
    const previous = last.current
    last.current = position
    setTime(Math.floor(position))
    if (paused) {
      setPlaying(false)
      return
    }
    if (modal || chat || item) return
    if (repeat.current !== undefined) {
      const target = questions[repeat.current]?.end
      if (target === undefined || position > target + 3) {
        repeat.current = undefined
        setReplaying(false)
      } else if (position >= target) practice(repeat.current, true)
    } else if (auto && layout !== 'cinema' && layout !== 'notes') {
      const at = crossing(questions, seen.current, previous, position)
      if (at >= 0) practice(at)
    }
  }
  const gaps = attempted - mastered
  const summary = (
    <div className={s.recap}>
      <p>Vị trí phát {clock(time)}{duration > 0 && ' / ' + clock(duration)}
        {student && ` · Bài ${number} ${done ? 'đã hoàn thành' : 'chưa hoàn thành'} · ${props.progress}% bài bắt buộc của khóa`}
      </p>
      {questions.length ? <>
        <div className={s.metrics}>
          <span><b>{mastered}</b>Trả lời đúng</span>
          <span><b>{gaps}</b>Cần ôn lại</span>
          <span><b>{questions.length - attempted}</b>Chưa đánh giá</span>
        </div>
        <p>{missed >= 0
          ? 'Ưu tiên ôn ' + (questions[missed].topic || questions[missed].question)
          : next >= 0 ? 'Thử trả lời các câu còn lại để kiểm tra mức độ hiểu bài.'
          : 'Bạn đã trả lời đúng tất cả câu luyện tập. Hãy vận dụng trong bài kiểm tra.'}</p>
      </> : <p>Chưa có câu luyện tập cho bài này.</p>}
      {questions.map((q, i) => ({ q, i, rank: results[i] === 'review' ? 0 : results[i] === 'ok' ? 2 : 1 }))
        .sort((a,b) => a.rank - b.rank).map(({ q, i }) => (
        <div key={i} className={s.result}>
          <div>
            <small>
              {q.start !== undefined ? clock(q.start) + ' · ' : ''}
              {{ ok: q.check ? 'Đã trả lời đúng' : 'AI nhận xét đúng trọng tâm', review: 'Cần ôn lại', skip: 'Đã bỏ qua' }[
                results[i]
              ] || 'Chưa luyện'}
            </small>
            <p>{q.topic || q.question}</p>
          </div>
          {q.start !== undefined && (
            <button className={s.secondary} onClick={() => replay(i)}>
              <RotateCcw size={14} />
              Xem lại
            </button>
          )}
          <button className={s.secondary} onClick={() => practice(i, results[i] === 'review')}>
            Luyện
          </button>
        </div>
      ))}
      <div className={s.actions}>
        <button className={s.secondary} onClick={() => tools('summary')}>
          <Sparkles size={16} />
          Bản ôn tập AI
        </button>
        <button className={s.secondary} onClick={() => tools('quiz')}>
          Kiểm tra
        </button>
        {props.next != null && (
          <button className={s.primary} onClick={() => props.change(props.next!)}>
            Bài tiếp theo
            <ArrowRight size={15} />
          </button>
        )}
      </div>
    </div>
  )

  const guide = (
    <div className={s.stage} ref={stage} aria-live="polite">
      {item ? (
        <div className={s.enter} key={index + String(retry)}>
          <div className={s.meta}>
            <span className={s.pill}>
              <CirclePause size={15} />
              {item.end !== undefined && clock(item.end) + ' · '}
              {retry ? 'Luyện lại' : check ? 'Kiểm tra nhanh' : 'Tự ôn tập'}
            </span>
            <span>
              {index + 1} / {questions.length}
            </span>
          </div>
          <h2>{check?.question || item.question}</h2>
          {check ? (
            <>
              <div className={s.choices}>
                {check.options.map((option, i) => (
                  <button
                    key={i}
                    disabled={answer !== undefined}
                    data-state={
                      answer === undefined ? '' : i === check.correct ? 'ok' : i === answer ? 'wrong' : ''
                    }
                    onClick={() => {
                      setAnswer(i)
                      record(i === check.correct ? 'ok' : 'review')
                    }}
                  >
                    <b>{'ABCD'[i]}</b>
                    <span>{option}</span>
                    {answer !== undefined &&
                      (i === check.correct ? <Check size={17} /> : i === answer ? <X size={17} /> : null)}
                  </button>
                ))}
              </div>
              {answer === undefined && hint && (
                <p className={s.explain} role="status">
                  {check.hint}
                </p>
              )}
              {answer !== undefined && (
                <div className={s.explain} role="status">
                  <strong>{correct ? 'Chính xác!' : 'Hãy xem lại cách suy luận.'}</strong>
                  <p>{check.explanation}</p>
                </div>
              )}
            </>
          ) : (
            <WrittenPractice courseId={courseId} lessonId={id} question={item.question}
              answer={item.answer} record={record} />
          )}
          <div className={s.actions}>
            {check && answer === undefined && (
              <button className={s.secondary} onClick={() => setHint(!hint)}>
                <Lightbulb size={15} />
                {hint ? 'Ẩn gợi ý' : 'Gợi ý'}
              </button>
            )}
            {answer !== undefined && !correct && (
              <button className={s.primary} onClick={() => replay(index)}>
                <RotateCcw size={15} />
                Xem lại {clock(item.start!)}
              </button>
            )}
            {answer !== undefined && !correct && (
              <button className={s.secondary} onClick={() => practice(index, true)}>
                {!retry && item.check?.retry ? 'Thử câu tương tự' : 'Thử lại'}
              </button>
            )}
            <button className={answer !== undefined && correct ? s.primary : s.textButton} onClick={resume}>
              <SkipForward size={15} />
              {answer === undefined && !results[index] ? 'Bỏ qua và xem tiếp' : 'Xem tiếp'}
            </button>
          </div>
        </div>
      ) : (
        <div className={s.enter}>
          {(current < 0 || replaying || (upcoming >= 0 && auto)) && <div className={s.hero}>
            <strong>
              {replaying
                ? 'Xem lại để thử lần nữa'
                : playing
                  ? 'Cùng theo dõi đoạn này'
                  : time > 0
                    ? 'Học tiếp từ ' + clock(time)
                    : 'Cùng học qua video'}
            </strong>
            <p>
              {replaying
                ? 'Hết đoạn này, bạn sẽ được luyện lại.'
                : upcoming >= 0 && auto
                  ? 'Video sẽ dừng ở ' + clock(questions[upcoming].end!) + ' để bạn thử trả lời một câu hỏi.'
                  : current >= 0 || rows.length
                    ? 'Dừng ở đoạn khó và hỏi mình. Mình sẽ dựa vào phụ đề tại thời điểm bạn xem.'
                    : 'Tôi có thể giải thích nội dung bài và gợi ý cách làm. Chưa có phụ đề theo thời gian.'}
            </p>
          </div>}
          {current >= 0 && (
            <div className={s.quote} aria-live="off">
              <button onClick={() => seek(rows[current].start)}>
                <CirclePlay size={15} />
                {clock(rows[current].start)} · Đoạn đang xem
              </button>
              <p>{rows[current].text}</p>
              <button className={s.pin} onClick={()=>askAt(rows[current].start)}>
                <Pin size={14}/>Hỏi AI về đoạn này
              </button>
            </div>
          )}
          {questions.length > 0 ? (
            <>
              <div className={s.meta}>
                <strong>Luyện tập trong bài</strong>
                <span>
                  {mastered} đúng · {attempted}/{questions.length} đã luyện
                </span>
              </div>
              <div className={s.dots}>
                {questions.map((q, i) => (
                  <button
                    key={i}
                    title={q.question}
                    aria-label={'Luyện câu ' + (i + 1)}
                    data-result={results[i]}
                    onClick={() => practice(i)}
                  />
                ))}
              </div>
              {next >= 0 ? (
                <button className={s.prompt} onClick={() => practice(next, results[next] === 'review')}>
                  <div>
                    <small>
                      {results[next] === 'review'
                        ? 'Cần ôn lại'
                        : questions[next].check
                          ? 'Kiểm tra nhanh'
                          : 'Tự trả lời · AI nhận xét'}
                    </small>
                    <p>{questions[next].question}</p>
                  </div>
                  <ChevronRight size={17} />
                </button>
              ) : (
                <button className={s.secondary} onClick={() => open('recap')}>
                  Xem kết quả luyện tập
                </button>
              )}
            </>
          ) : (
            <div className={s.quote}>
              <strong>{props.waiting ? 'Đang chuẩn bị câu hỏi' : 'Học liệu của bài'}</strong>
              <p>{review?.summary || props.reviewMessage}</p>
              <button onClick={() => tools('summary')}>
                Mở ôn tập AI
                <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )

  return (
    <div className={s.room} data-layout={layout}>
      <header className={s.header}>
        <Link href={student ? '/courses/' + courseId : '/courses/' + courseId + '/manage'} className={s.secondary} aria-label="Quay lại khóa học">
          <ArrowLeft size={16}/> Quay lại
        </Link>
        <button className={s.secondary} onClick={() => open('course')}>
          <PanelLeft size={16} />
          Giáo trình
        </button>
        <label className={s.layoutPicker}>
          <PanelsTopLeft size={16}/>
          <select aria-label="Bố cục học" value={layout} onChange={e=>chooseLayout(e.target.value as Layout)}>
            {Object.entries(layouts).map(([key,title])=><option key={key} value={key}>{title}</option>)}
          </select>
        </label>
        <div className={s.crumb}>
          <Link href={'/courses/' + courseId}>{courseTitle}</Link>
          <ChevronRight size={15} />
          <h1 title={lesson.title}>{lesson.section_id && props.sections[String(lesson.section_id)] ? props.sections[String(lesson.section_id)] + ' · ' : ''}Bài {number}/{props.lessons.length} · {lesson.title.replace(/^bài\s+\d+\s*[:.–-]\s*/i,'')}</h1>
        </div>
        {student && (
          <button
            disabled={done || props.status === 'saving'}
            className={done ? s.done : s.secondary}
            onClick={props.complete}
          >
            <CheckCircle2 size={16} />
            {done
              ? 'Đã hoàn thành'
              : props.status === 'saving'
                ? 'Đang lưu…'
                : props.status === 'error'
                  ? 'Thử lưu lại'
                  : 'Hoàn thành bài'}
          </button>
        )}
        <button className={s.primary} onClick={() => open('recap')}>
          <ListChecks size={17} />
          Tổng kết
        </button>
      </header>
      <main className={s.main} id="lesson-content">
        <div className={s.left}>
          <div className={s.watch} data-video-viewport>
          <div className={s.screen}>
            <StudyPlayerSlot courseId={courseId} courseTitle={courseTitle} lessonId={id}
              videoId={props.videoId} student={student} completed={done}
              sync={(at, length, active) => {
                last.current = at
                setTime(Math.floor(at))
                setDuration(length)
                setPlaying(active)
              }}
              player={{
                ...player, languageTools, pauseToken, seekRequest, onDuration: setDuration, onProgress: progress,
                onPlayingChange: setPlaying,
                onEnded: () => { setPlaying(false); player.onEnded?.(); setModal('recap') },
              }}/>

          </div>
          <nav className={s.tools} aria-label="Công cụ bài học">
            {number > 1 && <button className={s.move} onClick={()=>props.change(props.lessons[number-2].id)}>
              <ChevronLeft size={15}/>Bài trước
            </button>}
            {(Object.keys(toolNames) as Tool[]).filter(t =>
              t === 'materials' ? props.hasMaterials : t === 'quiz' ? props.hasQuiz :
              t === 'overview' ? !!lesson.description?.trim() : true
            ).map(t => (
              <button key={t} data-tool={t} aria-pressed={modal==='tools' && props.tab===t} onClick={() => tools(t)}>
                {toolNames[t]}
              </button>
            ))}
            {(layout==='cinema' || layout==='notes') && <button data-tool="summary" onClick={message}><Sparkles size={14}/>Hỏi Gia sư AI</button>}
            {props.next != null && (
              <button className={s.next} onClick={() => props.change(props.next!)}>
                Bài tiếp
                <ChevronRight size={15} />
              </button>
            )}
          </nav>
          {props.notices}
          {layout === 'notes' && rows.length > 0 && (
            <section className={s.segment} aria-label="Điều hướng theo phụ đề">
              <div>
                <strong>{current < 0 ? 'Chọn đoạn để học' : 'Đang xem · ' + clock(rows[current].start)}</strong>
                <span>{current < 0 ? '' : (current + 1)+' / '+rows.length}</span>
              </div>
              <p>{current < 0 ? 'Bấm vào lời giảng bên phải để mở đúng mốc trong video.' : rows[current].text}</p>
              <div>
                {current > 0 && <button onClick={()=>seek(rows[current-1].start)}><ChevronLeft size={15}/>Đoạn trước</button>}
                {current >= 0 && <button onClick={()=>seek(rows[current].start)}><RotateCcw size={14}/>Xem lại đoạn</button>}
                {current >= 0 && current < rows.length-1 && <button onClick={()=>seek(rows[current+1].start)}>Đoạn sau<ChevronRight size={15}/></button>}
              </div>
            </section>
          )}
          </div>
          <VideoNotebook
            layout={layout}
            askAt={askAt}
            captionAction={!rows.length ? <div className={s.captionAction}>
              <div>
                <strong>{fetching ? 'Đang tìm phụ đề công khai…' : 'Phụ đề YouTube'}</strong>
                <p role="status">{local.notice || captionError || (fetching ? 'Bạn vẫn có thể xem video.' : captionMessage)}</p>
              </div>
              {student && (!fetching || local.live) && local.actions}
              {student && !blockedTrack && !local.live && <button disabled={fetching} className={s.primary} onClick={loadCaptions}>
                <Sparkles size={15}/>{fetching ? 'Đang lấy…' : captionError ? 'Thử lại CC' : 'Lấy phụ đề CC'}
              </button>}
            </div> : null}
            storageKey={key}
            rows={rows}
            current={current}
            seek={seek}
            captionLabel={!official.length && local.rows.length ? <button type="button" onClick={local.reset}
              title={local.live ? 'Dừng đọc và bỏ phụ đề trực tiếp' : 'Bỏ tệp phụ đề trong phiên học'}>{local.label} ×</button> : lesson.captionSource === 'manual' ? 'Nhập tay' : lesson.subtitleLanguage?.toUpperCase()}
            time={time}
            questions={questions}
            points={points}
            reviewStatus={
              props.waiting
                ? 'Đang chuẩn bị kiến thức trọng tâm…'
                : review
                  ? 'Chưa có ý chính cho bài này.'
                  : props.reviewMessage
            }
            applyPoint={(point) => {
              setWholeLesson(true)
              setApplication({
                token: Date.now(),
                text:
                  'Hãy cho tôi một tình huống thực tế để vận dụng kiến thức sau trong bài “' +
                  lesson.title +
                  '”. Chờ tôi trả lời rồi nhận xét cách làm.\n\n' +
                  point.slice(0, 1800),
              })
              message()
            }}
            onPractice={practice}
          />
        </div>
        <aside className={s.tutor} aria-label="Gia sư AI" id="lesson-ai-tutor">
          <div className={s.title}>
            <div className={s.spark}>
              <Sparkles size={20} />
            </div>
            <strong>Gia sư AI</strong>
          <div className={s.switcher}>
            <button
              aria-pressed={!chat}
              onClick={() => {
                setChat(false)
                setPin(undefined)
                setWholeLesson(false)
              }}
            >
              <BookOpen size={15} />
              {item ? 'Câu đang luyện' : 'Đồng hành'}
            </button>
            <button aria-pressed={chat} onClick={message}>
              <MessageCircle size={15} />
              Hỏi đáp
            </button>
          </div>
            {questions.some((q) => q.check) && (
              <button
                className={s.toggle}
                role="switch"
                aria-checked={auto}
                title="Tạm dừng khi tới câu hỏi trong video"
                onClick={() => {
                  setAuto(!auto)
                  try {
                    localStorage.setItem('smart-lms:auto-pause:' + props.userId, auto ? 'off' : 'on')
                  } catch {}
                }}
              >
                Tự dừng
                <span />
              </button>
            )}
          </div>
          <ChatBox
            courseId={courseId}
            lessonId={id}
            lessonTitle={lesson.title}
            draftPrompt={props.draft}
            selectionPrompt={application || props.selection}
            onSeek={(at) => seek(at)}
            initialMode="direct"
            video={{
              capture: {id:props.videoId, user:props.userId, pinned:pin, whole:wholeLesson},
              second: segment ? askedAt : undefined,
              playheadSecond: !wholeLesson && askedAt <= 86400 ? Math.floor(askedAt) : undefined,
              localCues: !official.length && !wholeLesson && local.rows.length ? local.rows : undefined,
              label: segment ? 'Hỏi về đoạn ' + clock(askedAt) + '…' : 'Hỏi về bài học…',
              explain: !wholeLesson ? promptContext : undefined,
              hasMistake: !wholeLesson && !!promptContext && answer !== undefined && !correct,
              scope:
                chat && (pin !== undefined || current >= 0) && (!item || questionTime !== undefined) ? (
                  <button
                    type="button"
                    className={s.scope}
                    aria-label={pin !== undefined ? 'Bỏ ghim đoạn ' + clock(pin) : 'Giới hạn câu hỏi theo đoạn video'}
                    aria-pressed={!wholeLesson}
                    onClick={() => pin !== undefined ? setPin(undefined) : setWholeLesson(!wholeLesson)}
                  >
                    <CirclePlay size={13} />
                    {pin !== undefined ? 'Ghim ' + clock(pin) + ' ×' : wholeLesson ? 'Cả bài' : 'Đoạn ' + clock(askedAt)}
                  </button>
                ) : null,
              canPractice: !!questions.length,
              panel: !chat ? guide : undefined,
              openChat: message,
              practice: () => (item ? setChat(false) : practice(next < 0 ? 0 : next)),
            }}
          />
        </aside>
      </main>
      <DubbingDialog videoId={props.videoId} open={dubbingOpen} onOpenChange={setDubbingOpen} />
      <Dialog
        modal={modal === 'recap'}
        open={!!modal}
        onOpenChange={(v) => {
          if (!v) setModal(null)
        }}
      >
        <DialogContent
          className={modal === 'recap' ? 'max-w-2xl' : 'study-drawer ' + (modal === 'tools' ? 'lesson-room bg-[#101918] text-zinc-100' : '')}
          onInteractOutside={event => {
            if (event.target instanceof Element && event.target.closest('.study-player')) event.preventDefault()
          }}
        >
          <DialogTitle className="pr-8">
            {modal === 'course'
              ? 'Giáo trình'
              : modal === 'recap'
                ? 'Tổng kết buổi học'
                : toolNames[props.tab]}
          </DialogTitle>
          <DialogDescription className={modal === 'tools' ? 'text-zinc-300' : ''}>
            {modal === 'course'
              ? courseTitle + (student ? ' · ' + props.progress + '% bài bắt buộc' : '')
              : modal === 'recap'
                ? 'Luyện tập trong phiên này không tính vào điểm chính thức.'
                : lesson.title}
          </DialogDescription>
          {modal === 'course' && (
            <div className={s.list}>
              {props.lessons.map((l, i) => (
                <React.Fragment key={l.id}>
                  {l.section_id && l.section_id !== props.lessons[i - 1]?.section_id && (
                    <strong>{props.sections[String(l.section_id)]}</strong>
                  )}
                  <button
                    aria-current={String(l.id) === id ? 'true' : undefined}
                    onClick={() => {
                      setModal(null)
                      if (String(l.id) !== id) props.change(l.id)
                    }}
                  >
                    {completed.includes(String(l.id)) ? <CheckCircle2 size={17} /> : <Play size={15} />}
                    Bài {i + 1}. {l.title}
                    {l.required === false ? ' · Tùy chọn' : ''}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}
          {modal === 'tools' && <div>{props.tools}</div>}
          {modal === 'recap' && summary}
        </DialogContent>
      </Dialog>
    </div>
  )
}
