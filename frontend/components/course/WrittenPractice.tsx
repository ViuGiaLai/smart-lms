import { useEffect, useRef, useState } from 'react'
import api from '@/lib/api'
import s from './YouTubeRoom.module.css'

const labels = {
  correct: 'Đúng trọng tâm',
  partial: 'Còn thiếu ý',
  incorrect: 'Cần xem lại',
  uncertain: 'Chưa đủ căn cứ',
}

type Feedback = { verdict: keyof typeof labels; explanation: string }
type Props = {
  courseId: string
  lessonId: string
  question: string
  answer: string
  record: (outcome: 'review' | 'ok') => void
}

export default function WrittenPractice({ courseId, lessonId, question, answer, record }: Props) {
  const [text, setText] = useState('')
  const [feedback, setFeedback] = useState<Feedback>()
  const [reveal, setReveal] = useState(false)
  const [marked, setMarked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController>()
  const input = useRef<HTMLTextAreaElement>(null)
  const output = useRef<HTMLDivElement>(null)
  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => {
    if (feedback || reveal || error) output.current?.scrollIntoView({ block: 'nearest' })
  }, [feedback, reveal, error])

  async function submit() {
    if (!text.trim() || pending.current || feedback || reveal) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post<Feedback>(
        `/api/v1/courses/${courseId}/lessons/${lessonId}/practice`,
        { question, response: text.trim() },
        { signal: controller.signal, timeout: 40000 },
      )
      if (controller.signal.aborted) return
      if (!data?.explanation || !Object.prototype.hasOwnProperty.call(labels, data.verdict)) throw new Error()
      setFeedback(data)
      if (data.verdict !== 'uncertain') record(data.verdict === 'correct' ? 'ok' : 'review')
    } catch (err: any) {
      if (!controller.signal.aborted) {
        const detail = err?.response?.data?.detail
        setError(typeof detail === 'string' ? detail : 'Chưa nhận được phản hồi. Hãy thử lại hoặc xem đáp án.')
      }
    } finally {
      pending.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  return (
    <div className={s.written}>
      <textarea ref={input} value={text} onChange={event => setText(event.target.value)}
        rows={3} maxLength={2000} readOnly={busy || !!feedback || reveal}
        aria-label="Câu trả lời của bạn" placeholder="Trình bày theo cách hiểu của bạn…"
        onKeyDown={event => {
          if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void submit()
        }} />
      <div ref={output} role="status">
        {error && <p>{error}</p>}
        {feedback && <div className={s.explain}>
          <strong>{labels[feedback.verdict]}</strong><p>{feedback.explanation}</p>
        </div>}
        {reveal && <div className={s.explain}><strong>Đáp án tham khảo</strong><p>{answer}</p></div>}
        <div className={s.actions}>
          {feedback || reveal ? (
            <button className={s.primary} onClick={() => {
              setMarked(false)
              setReveal(false)
              setFeedback(undefined)
              setError('')
              input.current?.focus()
            }}>Thử lại</button>
          ) : (
            <button className={s.primary} disabled={busy || !text.trim()} onClick={submit}>
              {busy ? 'Đang nhận xét…' : 'Nhờ AI nhận xét'}
            </button>
          )}
          {!reveal && !busy && <button className={s.secondary} onClick={() => {
            setReveal(true)
            setError('')
          }}>Xem đáp án</button>}
          {reveal && <button disabled={marked} className={s.secondary} onClick={() => {
            setMarked(true)
            record('review')
          }}>{marked ? 'Đã đánh dấu cần ôn' : 'Đánh dấu cần ôn'}</button>}
        </div>
      </div>
    </div>
  )
}
