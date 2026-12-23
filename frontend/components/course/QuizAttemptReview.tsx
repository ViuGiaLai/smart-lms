'use client'

import { elapsedTime } from '@/lib/course-duration'
import { useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { ArrowLeft, Sparkles, RotateCcw } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

type Question = {
  id: number
  kind: string
  text: string
  answer: string | null
  options: {key: string; text: string}[]
  expected?: string
  explanation?: string | null
  correct?: boolean
  mark?: number | null
}

type Review = {
  courseId: number
  lessonId?: number | null
  pending: boolean
  seconds: number | null
  score: number | null
  feedback: string | null
  questions: Question[]
}

function describe(q: Question, answer?: string | null) {
  if (!answer?.trim()) return 'Chưa trả lời'
  if (!q.options.length) return answer
  return answer.split(',').map(key => {
    const option = q.options.find(o => o.key === key.trim())
    return option ? option.key + '. ' + option.text : key
  }).join(' · ')
}

const ChatBox = dynamic(() => import('@/components/ai-tutor/ChatBox'), {
  loading: () => <p role="status" className="p-4">Đang mở Gia sư AI…</p>
})

function Recall({q, id, data}: {q:Question; id:number|string; data:Review}) {
  const [trying, setTrying] = useState(false)
  const [status, setStatus] = useState<'ready'|'checking'|'wrong'|'right'|'error'>('ready')
  const [tutoring, setTutoring] = useState(false)
  const [answer, setAnswer] = useState('')
  const prompt = [
    'Tôi cần ôn câu đã chấm trong bài này. Giúp tôi hiểu chỗ nhầm và hỏi một câu tương tự.',
    'Đề bài: ' + q.text.slice(0, 1100),
    'Lựa chọn: ' + q.options.map(o => o.key + '. ' + o.text).join(' | ').slice(0, 900),
    'Câu trả lời của tôi: ' + describe(q,q.answer).slice(0, 400),
    'Đáp án đã công bố: ' + describe(q,q.expected).slice(0, 400),
  ].join('\n')
  async function check(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!answer.trim() || status === 'checking') return
    setStatus('checking')
    try {
      const res = await api.post<{correct:boolean}>('/api/v1/student/results/'+id+'/practice/'+q.id, {answer})
      setStatus(res.data.correct ? 'right' : 'wrong')
    } catch { setStatus('error') }
  }
  return <>
    {!trying && <details className="rounded-xl bg-muted p-3">
      <summary className="cursor-pointer font-medium">Xem đáp án và lời giải</summary>
      <p className="mt-2 font-semibold">{describe(q,q.expected)}</p>
      {q.explanation && <p className="mt-1 whitespace-pre-wrap">{q.explanation}</p>}
    </details>}
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" aria-expanded={trying} onClick={()=>{setTrying(!trying);setAnswer('');setStatus('ready')}}>
        <RotateCcw/>{trying ? 'Đóng luyện tập' : 'Làm lại câu này'}
      </Button>
      {data.lessonId && <><Button size="sm" onClick={()=>setTutoring(true)}><Sparkles/>Cùng AI sửa lỗi</Button>
        <Link className="text-xs font-semibold text-primary underline" href={'/courses/'+data.courseId+'/learn?lessonId='+data.lessonId}>Xem lại bài giảng</Link></>}
    </div>
    {trying && <form onSubmit={check} className="space-y-3 rounded-xl border bg-card p-3">
      <fieldset disabled={status==='checking'} className="grid gap-2">
        <legend className="mb-2 text-xs text-muted-foreground">Tự kiểm tra · Không đổi điểm hoặc lượt thi</legend>
        {q.options.length ? q.options.map(o=><label key={o.key} className="flex items-center gap-2 rounded-lg bg-muted p-2">
          <input type={q.kind==='multiple'?'checkbox':'radio'} name={'recall-'+q.id} checked={answer.split(',').includes(o.key)}
            onChange={e=>{setStatus('ready');setAnswer(q.kind==='multiple'
              ? Array.from(e.target.form!.querySelectorAll<HTMLInputElement>('input:checked')).map(i=>i.value).join(',')
              : o.key)}} value={o.key}/>{o.key}. {o.text}
        </label>) : <input aria-label="Câu trả lời mới" placeholder="Nhập câu trả lời" maxLength={2000} className="border p-2" value={answer}
          onChange={e=>{setStatus('ready');setAnswer(e.target.value)}}/>}
      </fieldset>
      <Button disabled={!answer.trim()||status==='checking'} size="sm">Kiểm tra</Button>
      <p role="status">{status==='right'?'Chính xác! Bạn đã sửa được câu này.':status==='wrong'?'Chưa đúng. Hãy thử lại hoặc xem lời giải.':status==='error'?'Chưa kiểm tra được. Hãy thử lại.':''}</p>
    </form>}
    {data.lessonId && <Dialog open={tutoring} onOpenChange={setTutoring}>
      <DialogContent className="[&_.hero-surface]:pr-14 flex h-[min(760px,90dvh)] max-w-xl flex-col gap-0 overflow-hidden p-0">
        <DialogTitle className="sr-only">Ôn câu sai cùng AI</DialogTitle>
        <DialogDescription className="sr-only">Đối chiếu với bài giảng trước khi luyện lại.</DialogDescription>
        <div className="min-h-0 flex-1"><ChatBox courseId={String(data.courseId)} lessonId={String(data.lessonId)}
          initialMode="direct" initialPrompt={prompt} lessonTitle="Cùng sửa câu sai"/></div>
        <Button variant="ghost" onClick={()=>setTutoring(false)}><ArrowLeft/>Về câu hỏi</Button>
      </DialogContent>
    </Dialog>}
  </>
}

export default function QuizAttemptReview({id, title, date}: {
  id: number | string; title: string; date?: string | null
}) {
  const {user} = useAuth()
  const [open, setOpen] = useState(false)
  const [onlyMissed, filter] = useState(false)
  const review = useQuery({
    queryKey: ['student',user?.id,'attempt-review',id],
    enabled: open && user?.role === 'student', retry: 1, staleTime: 0,
    queryFn: async ({signal}) => (await api.get<Review>('/api/v1/student/results/'+id, {signal})).data,
  })
  const data = review.data
  const rows = data?.questions.map((item,i) => ({...item, number:i+1})) ?? []
  const missed = rows.filter(q => q.correct === false || (q.mark != null && q.mark < 10))
  return <Dialog open={open} onOpenChange={value => {setOpen(value); filter(false)}}>
    <DialogTrigger asChild><Button variant="outline" size="sm">Xem bài làm</Button></DialogTrigger>
    <DialogContent className="max-w-2xl gap-3 [overflow-wrap:anywhere]">
      <DialogTitle className="pr-8">{title}</DialogTitle>
      <DialogDescription>Lượt nộp {date && new Date(date).toLocaleString('vi-VN')}
        {data?.seconds != null && ' · '+elapsedTime(data.seconds)}
      </DialogDescription>
      {review.isError ? <div role="alert" className="text-sm">Chưa tải được bài làm.
        <Button variant="ghost" size="sm" onClick={() => void review.refetch()}>Thử lại</Button>
      </div> : !data ? <p role="status">Đang tải bài làm…</p> : <>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted px-3 py-2 text-sm font-semibold">
          <span>{data.score == null ? 'Chờ chấm tự luận' : 'Điểm '+Math.round(data.score*100)+'%'} · {rows.length} câu</span>
          {!data.pending && missed.length > 0 && <Button variant="outline" size="sm" aria-pressed={onlyMissed}
            onClick={() => filter(!onlyMissed)}>{onlyMissed ? 'Tất cả câu' : 'Cần ôn lại ('+missed.length+')'}</Button>}
        </div>
        {data.feedback && <p className="whitespace-pre-wrap text-sm"><b>Nhận xét của giảng viên</b>{'\n'}{data.feedback}</p>}
        <ol className="divide-y text-sm">
          {(onlyMissed ? missed : rows).map(q => <li key={q.id} className="space-y-2 py-3">
            <h3 className="whitespace-pre-wrap font-semibold">Câu {q.number}. {q.text}</h3>
            <p className="whitespace-pre-wrap text-secondary-foreground">Bạn trả lời · {describe(q,q.answer)}</p>
            {q.mark != null && <p className="font-semibold text-primary">Điểm tự luận · {q.mark}/10</p>}
            {q.correct === true && <p className="font-semibold text-emerald-700 dark:text-emerald-300">Đúng</p>}
            {q.correct === false && !data.pending && <Recall q={q} id={id} data={data}/>}
            {q.correct !== false && q.explanation && <p className="whitespace-pre-wrap rounded-lg bg-muted p-3">{q.explanation}</p>}
          </li>)}
        </ol>
      </>}
    </DialogContent>
  </Dialog>
}
