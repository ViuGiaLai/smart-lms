'use client'

import { useActiveVideo } from './StudyPlayer'
import { studyAction, lastStudy, videoTime } from '@/lib/study-action'
import React, { useState } from 'react'
import dynamic from 'next/dynamic'
import Link from 'next/link'
import { Check, Play, ChevronDown, ArrowUp, ArrowUpRight, BookOpen, Layers, Sparkles, Timer } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import type { Enrollment, TutorMode } from '@/types'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useCards } from './StudyCards'

const ChatBox = dynamic(() => import('@/components/ai-tutor/ChatBox'), {
  loading: () => <p role="status" className="p-5">Đang mở Gia sư AI…</p>,
})
type Lesson = { id:number; title:string; completed:boolean; required?:boolean }
type Deadline = {kind:string; title:string; dueAt:string; href:string}
type Mastery = { courseId:number; topics:{ topicName:string; lessonId?:number; masteryScore:number }[] }
const prompts = [
  ['Tóm tắt bài', 'Tóm tắt ba ý chính trong bài và dẫn nguồn cho từng ý.'],
  ['Cho ví dụ', 'Giải thích khái niệm trọng tâm của bài bằng một ví dụ thực tế.'],
  ['Luyện tập', 'Dựa vào nội dung bài, hỏi tôi từng câu một và đợi tôi trả lời trước khi giải thích.'],
]

export function StudyWorkspace({userId, name, enrollments, preferred, deadlines, mastery}: {
  userId:string; name:string; enrollments:Enrollment[]; preferred?:Enrollment
  deadlines: Deadline[]; mastery:Mastery[]
}) {
  const cards = useCards()
  const [selected, pick] = useState('')
  const [lessonId, choose] = useState('')
  const [drafts, saveDrafts] = useState<Record<string,string>>({})
  const [chat, open] = useState<{course:string; lesson:Lesson; prompt:string; mode:TutorMode}>()
  const video = useActiveVideo()
  const current = enrollments.find(e => String(e.courseId) === (selected || video?.courseId)) ?? preferred
  const live = video && video.courseId === current?.courseId ? video : null
  const courseId = String(current?.courseId ?? '')
  const lessons = useQuery({
    queryKey:['lesson-options',userId,courseId], enabled:!!current, retry:1,
    queryFn:async () => (await api.get<Lesson[]>('/api/v1/student/lesson-options/'+courseId)).data,
  })
  const list = lessons.data ?? []
  const lesson = list.find(l => String(l.id) === (lessonId || live?.lessonId || current?.resumeLesson?.id)) ?? list.find(l => l.required && !l.completed) ?? list.find(l => !l.completed) ?? list[0]
  const next = current && (lesson && String(lesson.id)===lessonId
    ? {label:lesson.completed?'Xem lại bài':'Học bài đã chọn',href:'/courses/'+courseId+'/learn?lessonId='+lesson.id,hint:lesson.title}
    : live && !lessonId
      ? {label:'Về bài đang xem',href:'/courses/'+courseId+'/learn?lessonId='+live.lessonId,hint:live.title+' · '+videoTime(live.position)}
      : studyAction(current))
  const draftId = courseId + '/' + lesson?.id
  const question = drafts[draftId] ?? ''
  const type = (value:string) => saveDrafts(previous=>({...previous,[draftId]:value}))
  const progress = Math.min(100, Math.max(0, current?.progress || 0))
  const deadline = deadlines.find(d => d.kind === 'live' || Date.parse(d.dueAt) > Date.now())
  const labels: Record<string,string> = {live:'Buổi học đang diễn ra', meeting:'Bắt đầu học', opens:'Mở đề', late:'Hạn nộp muộn', resume:'Đang làm · Hạn nộp'}
  const weak = mastery.flatMap(c => c.topics.filter(t => t.lessonId && t.masteryScore < 75)
    .map(t => ({...t, courseId:c.courseId}))).sort((a,b) => a.masteryScore-b.masteryScore)[0]
  const activeButton = React.useRef<HTMLButtonElement>(null)
  React.useEffect(()=>{
    const el = activeButton.current
    const strip = el?.parentElement
    if (!el || !strip) return
    const delta = el.getBoundingClientRect().left - strip.getBoundingClientRect().left
    if (delta < 0 || delta + el.offsetWidth > strip.clientWidth) {
      strip.scrollBy({left: delta - (strip.clientWidth - el.offsetWidth)/2, behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'})
    }
  }, [lesson?.id])
  function ask(prompt:string, mode:TutorMode='socratic') {
    if (!current || !lesson || prompt.trim().length < 2) return
    open({course:courseId,lesson,prompt:prompt.trim(),mode})
    if (prompt === question) type('')
  }
  return <section className="grid min-w-0 gap-4 min-[1150px]:grid-cols-[minmax(0,1.75fr)_minmax(260px,1fr)]">
    {current && next && <div className="launch min-w-0 rounded-3xl p-5 text-white sm:p-6 min-[1150px]:col-span-2">
      <div className="flex flex-wrap items-center gap-4">
        <div className="relative grid h-16 w-16 shrink-0 place-items-center">
          <svg aria-hidden viewBox="0 0 64 64" className="absolute inset-0 -rotate-90">
            <circle cx="32" cy="32" r="28" fill="none" stroke="#ffffff21" strokeWidth="5"/>
            <circle cx="32" cy="32" r="28" fill="none" stroke="#8cf6c7" strokeWidth="5" strokeLinecap="round" pathLength="100"
              strokeDasharray="100" strokeDashoffset={100-progress} className="transition-[stroke-dashoffset] duration-300"/>
          </svg>
          <span className="text-sm font-bold" title="Tiến độ học các bài bắt buộc">{Math.round(progress)}%</span>
        </div>
        <div className="min-w-0 flex-1 basis-40">
          <p className="mb-1.5 text-xs font-medium text-emerald-200">Bài học của {name}{!live && current.lastAccessedAt && ' · Lần cuối '+lastStudy(current.lastAccessedAt)}</p>
          {enrollments.length>1 ? <div className="relative w-fit max-w-full">
            <select aria-label="Khóa học" value={courseId} onChange={e=>{pick(e.target.value);choose('')}}
              className="block w-full cursor-pointer appearance-none truncate !bg-transparent py-1 pr-7 !text-base font-bold text-white sm:!text-xl">
              {enrollments.map(e=><option className="bg-card text-foreground" key={e.id} value={e.courseId}>{e.course.title}</option>)}
            </select><ChevronDown size={18} className="pointer-events-none absolute right-1 top-1/2 -translate-y-1/2"/>
          </div> : <h2 className="text-lg font-bold sm:text-xl">{current.course.title}</h2>}
          <p className="mt-1 text-xs leading-5 text-emerald-50/80">{next.hint || 'Tiến độ bài học bắt buộc'}</p>
        </div>
        <Link href={next.href} className="studio-cta inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#72efbd] px-5 py-3 font-semibold text-[#09291f] max-sm:w-full">{next.label} <ArrowUpRight size={17}/></Link>
      </div>
      {list.length>0 && <div className="mt-4 border-t border-white/10 pt-3">
        <div className="flex items-center justify-between gap-3 text-xs text-emerald-50/80">
          <span>Chọn bài để học hoặc hỏi AI</span>
          <span className="shrink-0">{list.filter(l=>l.completed).length}/{list.length} bài đã học</span>
        </div>
        <div role="group" aria-label="Chọn bài học" className="scrollbar-slim -mx-1 mt-2 flex gap-2 overflow-x-auto overscroll-x-contain p-1">
          {list.map((l,i)=><button type="button" key={l.id} ref={l.id===lesson?.id?activeButton:undefined} onClick={()=>choose(String(l.id))} aria-pressed={l.id===lesson?.id}
            title={l.title} className="group flex min-h-10 max-w-[16rem] shrink-0 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-xs text-white hover:bg-white/10 aria-pressed:border-[#8ae8c3] aria-pressed:bg-[#8ae8c3]/15">
            <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-white/10 text-xs group-aria-pressed:bg-[#9ff5ce] group-aria-pressed:text-[#09291f]">{l.completed?<Check size={14} aria-label="Đã học"/>:i+1}</span>
            <span className="truncate">{l.title}</span>
          </button>)}
        </div>
      </div>}
    </div>}
    <div id="ai-tutor" className="tutor-desk min-w-0 scroll-mt-20 sm:p-6">
      <div aria-hidden className="pointer-events-none absolute right-3 top-0 z-0 h-20 w-28 bg-[url(/lesson-star.svg)] bg-contain bg-center bg-no-repeat max-sm:hidden"/>
      <div className="flex items-center gap-2 text-xs font-semibold text-primary"><Sparkles size={16}/> Gia sư AI</div>
      <h1 className="mb-4 mt-2 break-words text-xl font-bold tracking-tight sm:pr-28 sm:text-2xl">{current ? 'Bạn cần hiểu rõ phần nào?' : 'Bắt đầu bài học đầu tiên'}</h1>
      {current ? <>
        <div className="mb-4 flex min-h-10 flex-wrap items-center justify-between gap-2">
          {lesson ? <>
            <p key={lesson.id} className="soft-enter min-w-0 flex-1 text-sm font-medium">{lesson.title}</p>
            <Link href={'/courses/'+courseId+'/learn?lessonId='+lesson.id} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-primary/10 px-3 py-2.5 text-xs font-semibold text-primary hover:bg-primary/20"><Play size={14}/>Mở bài học</Link>
          </> : <p role="status" className="text-sm text-muted-foreground">{lessons.isLoading?'Đang tải bài học…':lessons.isError?'Chưa tải được giáo trình.':'Chưa có bài học.'}</p>}
        </div>
        {lessons.isError ? <button className="text-sm underline" onClick={() => void lessons.refetch()}>Tải lại bài học</button> :
        <form onSubmit={e => {e.preventDefault(); ask(question)}} className="flex items-center studio-search gap-2 rounded-2xl border bg-card p-2 focus-within:ring-2 focus-within:ring-ring">
          <input aria-label="Câu hỏi cho Gia sư AI" placeholder="Hỏi về bài học này…" className="min-w-0 flex-1 border-0 bg-card px-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
            disabled={!lesson} value={question} maxLength={4000} onChange={e => type(e.target.value)}/>
          <button aria-label="Gửi câu hỏi" className="grid h-9 w-9 shrink-0 place-items-center studio-cta rounded-full bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-40" disabled={!lesson || question.trim().length < 2}><ArrowUp size={19}/></button>
        </form>}
        <div className="mt-3 flex flex-wrap gap-2">
          {prompts.map(([label,prompt]) => <button key={label} disabled={!lesson} onClick={() => ask(prompt, label === 'Luyện tập' ? 'practice' : 'direct')} className="rounded-full border border-primary/20 bg-card/80 px-3 py-1.5 text-xs font-medium text-accent-foreground hover:border-primary disabled:opacity-50">{label}</button>)}
        </div>
      </> : <div className="space-y-5"><p className="max-w-md text-sm leading-6 text-secondary-foreground">Ghi danh một khóa học hoặc nhập mã lớp. Gia sư AI sẽ dựa trên bài bạn đang học để giải thích và đặt câu hỏi luyện tập.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/courses" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">Tìm khóa học <ArrowUpRight size={16}/></Link>
          <Link href="/classes" className="font-semibold text-primary">Nhập mã lớp</Link>
        </div></div>}
    </div>
    <div className="studio-panel min-w-0 rounded-2xl border bg-card p-5">
      <h2 className="mb-2 font-semibold">Ưu tiên hôm nay</h2>
      <div className="divide-y">
        {deadline && <Task icon={Timer} title={deadline.title} hint={(labels[deadline.kind] || 'Đến hạn')+' · '+new Date(deadline.dueAt).toLocaleString('vi-VN',{dateStyle:'short', timeStyle:'short', timeZone:'Asia/Ho_Chi_Minh'})} href={deadline.href}/>}


        {cards.isError ? <button onClick={() => void cards.refetch()} className="py-3 text-sm text-primary">Tải lại lịch ôn tập</button> :
          <Task icon={Layers} title={cards.data?.due ? cards.data.due+' thẻ đến hạn' : 'Thẻ ôn tập'} hint={cards.isLoading ? 'Đang tải…' : cards.data?.total ? 'Ôn cách quãng' : 'Tạo thẻ từ bài học'} href={cards.data?.total?"/review?tab=personal":"/review"}/>}
        {weak && <Task icon={Sparkles} title={weak.topicName} hint={'Cần ôn lại · '+weak.masteryScore+'%'} href={'/courses/'+weak.courseId+'/learn?lessonId='+weak.lessonId+'&askAI=true'}/>}
        {!preferred && <Task icon={BookOpen} title="Lớp học của tôi" hint="Tham gia bằng mã mời" href="/classes"/>}
      </div>
    </div>
    <Dialog open={!!chat} onOpenChange={v => {if(!v) open(undefined)}}>
      {chat && <DialogContent className="grid h-[min(740px,94dvh)] max-w-2xl grid-rows-[auto_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:p-0">
        <DialogTitle className="sr-only">Gia sư AI</DialogTitle>
        <DialogDescription className="truncate py-4 pl-4 pr-14"><Link className="text-primary hover:underline" href={'/courses/'+chat.course+'/learn?lessonId='+chat.lesson.id}>Mở bài học · {chat.lesson.title}</Link></DialogDescription>
        <div className="min-h-0 min-w-0"><ChatBox key={chat.course + ':' + chat.lesson.id} lessonId={String(chat.lesson.id)} courseId={chat.course} lessonTitle={chat.lesson.title} initialPrompt={chat.prompt} initialMode={chat.mode}/></div>
      </DialogContent>}
    </Dialog>
  </section>
}

function Task({icon:Icon,title,hint,href}:{icon:typeof Layers;title:string;hint:string;href:string}) {
  return <Link href={href} className="group flex min-w-0 items-center gap-3 py-3">
    <span className="rounded-xl bg-primary/10 p-2 text-primary"><Icon size={17}/></span>
    <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium group-hover:text-primary" title={title}>{title}</span>
      <span className="block text-xs text-muted-foreground">{hint}</span></span>
    <ArrowUpRight className="shrink-0 text-muted-foreground group-hover:text-primary" size={16}/>
  </Link>
}
