'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import {
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  CirclePlay,
  ExternalLink,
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
  transcript?: string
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
type Modal = 'course' | 'tools' | 'recap' | null

export default function YouTubeRoom(props: Props) {
  const { lesson, player, courseId, courseTitle, review, student, completed } = props
  const id = String(lesson.id)
  const number = props.lessons.findIndex((item) => String(item.id) === id) + 1
  const done = completed.includes(id)
  const key = 'smart-lms:video:' + props.userId + ':' + courseId + ':' + id + ':' + props.videoId
  const [modal, setModal] = useState<Modal>(props.openTool && !props.chat ? 'tools' : null)
  const [chat, setChat] = useState(!!props.chat)
  const [auto, setAuto] = useState(true)
  const [pauseToken, setPause] = useState(0)
  const [seekRequest, setSeek] = useState<{ seconds: number; token: number }>()
  const [time, setTime] = useState(player.startSeconds || 0)
  const [duration, setDuration] = useState(0)
  const [playing, setPlaying] = useState(false)
  const last = useRef(time)
  const rows = useMemo(() => captions(lesson.transcript), [lesson.transcript])
  const questions = useMemo(() => {
    const practice = practiceFor(review, rows)
    return practice[0]?.check ? [...practice, ...practiceFor(review, [])] : practice
  }, [review, rows])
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
  const segment = !wholeLesson && focusTime <= 86400 && current >= 0 && (!item || questionTime !== undefined)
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
  function open(which: Modal) {
    pause()
    setModal(which)
  }
  function tools(tab: Tool) {
    props.select(tab)
    open('tools')
  }
  function message() {
    pause()
    setChat(true)
  }
  useEffect(() => {
    if (props.selection) {
      setModal(null)
      setApplication(undefined)
      setWholeLesson(true)
      setChat(true)
    }
  }, [props.selection])
  useEffect(() => {
    try {
      setAuto(localStorage.getItem('smart-lms:auto-pause:' + props.userId) !== 'off')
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
    setWholeLesson(false)
    setChat(false)
    setModal(null)
    pause()
    repeat.current = undefined
    setReplaying(false)
    if (!questions[i]) {
      tools('summary')
      return
    }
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
    } else if (auto) {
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
          <div className={s.hero}>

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
                    : 'Bạn có thể hỏi về nội dung bài học. Video chưa có phụ đề đồng bộ.'}
            </p>
          </div>
          {current >= 0 && (
            <div className={s.quote} aria-live="off">
              <button onClick={() => seek(rows[current].start)}>
                <CirclePlay size={15} />
                {clock(rows[current].start)} · Đoạn đang xem
              </button>
              <p>
                {questions.find(
                  (q) =>
                    q.topic &&
                    q.start !== undefined &&
                    q.end !== undefined &&
                    time >= q.start &&
                    time < q.end,
                )?.topic || rows[current].text}
              </p>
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
    <div className={s.room}>
      <header className={s.header}>
        <Link href={'/courses/' + courseId} className={s.brand} aria-label="Quay lại khóa học">
          <Image src="/smarttutor-mark.svg" alt="" height={35} width={35} />
          <span>
            SmartTutor <b>LMS</b>
          </span>
        </Link>
        <button className={s.secondary} onClick={() => open('course')}>
          <PanelLeft size={16} />
          Giáo trình
        </button>
        <div className={s.crumb}>
          <Link href={'/courses/' + courseId}>{courseTitle}</Link>
          <ChevronRight size={15} />
          <h1>{lesson.title}</h1>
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
          Tổng kết buổi học
        </button>
      </header>
      <main className={s.main} id="lesson-content">
        <div className={s.left}>
          <div className={s.screen}>
            <VideoPlayer
              {...player}
              pauseToken={pauseToken}
              seekRequest={seekRequest}
              onDuration={setDuration}
              onProgress={progress}
              onPlay={() => {
                setPlaying(true)
                player.onPlay?.()
              }}
              onEnded={() => {
                setPlaying(false)
                player.onEnded?.()
                setModal('recap')
              }}
            />
          </div>
          <nav className={s.tools} aria-label="Công cụ bài học">
            <span>
              Bài {number}
              {student ? (done ? ' · Đã hoàn thành' : ' · Đang học') : ''}
            </span>
            {(Object.keys(toolNames) as Tool[]).map((t) => (
              <button key={t} onClick={() => tools(t)}>
                {toolNames[t]}
              </button>
            ))}
            <a
              href={player.videoUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Mở trên YouTube"
              title="Mở trên YouTube"
            >
              <ExternalLink size={15} />
            </a>
            {props.next != null && (
              <button onClick={() => props.change(props.next!)}>
                Bài tiếp
                <ChevronRight size={15} />
              </button>
            )}
          </nav>
          {props.notices}
          <VideoNotebook
            storageKey={key}
            rows={rows}
            current={current}
            seek={seek}
            pause={pause}
            transcript={lesson.transcript || ''}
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
          <div className={s.switcher}>
            <button
              aria-pressed={!chat}
              onClick={() => {
                setChat(false)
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
          <ChatBox
            courseId={courseId}
            lessonId={id}
            lessonTitle={lesson.title}
            draftPrompt={props.draft}
            selectionPrompt={application || props.selection}
            onSeek={(at) => seek(at)}
            initialMode="direct"
            video={{
              second: segment ? focusTime : undefined,
              label: segment ? 'Hỏi về đoạn ' + clock(focusTime) + '…' : 'Hỏi về bài học…',
              explain: !wholeLesson ? promptContext : undefined,
              hasMistake: !wholeLesson && !!promptContext && answer !== undefined && !correct,
              scope:
                chat && current >= 0 && (!item || questionTime !== undefined) ? (
                  <button
                    type="button"
                    className={s.scope}
                    aria-label="Giới hạn câu hỏi theo đoạn video"
                    aria-pressed={!wholeLesson}
                    onClick={() => setWholeLesson(!wholeLesson)}
                  >
                    <CirclePlay size={13} />
                    {wholeLesson ? 'Cả bài' : 'Đoạn ' + clock(focusTime)}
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
      <Dialog
        open={!!modal}
        onOpenChange={(v) => {
          if (!v) setModal(null)
        }}
      >
        <DialogContent
          className={modal === 'tools' ? 'lesson-room max-w-3xl bg-[#101918] text-zinc-100' : 'max-w-2xl'}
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
