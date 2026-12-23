'use client'

import { activityHint, activityLink } from '@/lib/study-action'
import type { CourseActivity as Activity } from '@/types'
import Link from 'next/link'
import { useState } from 'react'
import { ArrowUpRight, BookOpen, ClipboardList, GraduationCap, ListChecks } from 'lucide-react'
import { Button } from '@/components/ui/button'

const labels = {
  missing: 'Chưa nộp', pending: 'Chờ chấm', graded: 'Đã chấm', passed: 'Đã đạt',
  failed: 'Chưa đạt', unattempted: 'Chưa làm', unfinished: 'Chưa hoàn thành',
  published: 'Đã công bố', unpublished: 'Chờ công bố',
}
const icons = {lesson: BookOpen, assignment: ClipboardList, quiz: ListChecks, class: GraduationCap}
export type Completion = {
  nextActivity?: Activity | null
  isComplete: boolean; isEligible: boolean; certificateEnabled: boolean; reasons: string[]
  grade: number | null; minimumGrade: number; official: boolean
  totalLessons: number; completedLessons: number; totalAssignments: number; gradedAssignments: number
  totalQuizzes: number; passedQuizzes: number; activities: Activity[]
}

function destination(item: Activity, course: string, teaching: boolean) {
  if (!teaching) return activityLink(item, course)?.href ?? null
  switch (item.kind) {
    case 'lesson': return '/courses/'+course+'/learn?preview=true&lessonId='+item.id
    case 'assignment': return '/courses/'+course+'/manage?assignment='+item.id+'#assignments'
    case 'class': return '/classes/'+item.id+'#gradebook'
    case 'quiz': return item.state === 'pending' ? '/courses/'+course+'/manage#essays' : '/quiz/bank?preview='+item.id
  }
}

export function CompletionChecklist({data, courseId, teaching = false}: {
  data: Completion; courseId: string; teaching?: boolean
}) {
  const [all, setAll] = useState(false)
  const [limit, setLimit] = useState(8)
  const remaining = data.activities.filter(item => !['graded','passed','published'].includes(item.state))
  const nextIndex = remaining.findIndex(item => item.id === data.nextActivity?.id && item.kind === data.nextActivity.kind)
  if (nextIndex > 0) remaining.unshift(...remaining.splice(nextIndex, 1))
  const items = all || !remaining.length ? data.activities : remaining
  const assessed = data.official || data.totalAssignments + data.totalQuizzes > 0
  return <div className="min-w-0 space-y-4 text-sm">
    <dl className="grid grid-cols-2 gap-3 rounded-xl bg-muted/60 p-4 sm:grid-cols-4">
      <div><dt className="text-muted-foreground">Bài bắt buộc</dt><dd className="font-semibold">{data.completedLessons}/{data.totalLessons}</dd></div>
      <div><dt className="text-muted-foreground">Bài tập đã chấm</dt><dd className="font-semibold">{data.gradedAssignments}/{data.totalAssignments}</dd></div>
      <div><dt className="text-muted-foreground">Đề đã đạt</dt><dd className="font-semibold">{data.passedQuizzes}/{data.totalQuizzes}</dd></div>
      <div><dt className="text-muted-foreground">{data.official ? 'Tổng kết lớp' : 'Tổng kết'}</dt><dd className="font-semibold">{data.grade == null ? assessed ? 'Chưa có điểm' : 'Không tính điểm' : data.grade+'/10'}</dd></div>
    </dl>
    {assessed && <p className="text-muted-foreground">{data.official ? 'Dùng điểm đã công bố của lớp.' : 'Các hoạt động được tính trọng số bằng nhau.'} Mức đạt {data.minimumGrade}/10.</p>}
    {data.reasons.length > 0 && <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
      <p className="break-words">{data.reasons[0]}</p>
      {data.reasons.length > 1 && <details className="mt-1"><summary className="cursor-pointer font-medium">Xem thêm {data.reasons.length-1} điều kiện</summary>
        <ul className="list-disc space-y-1 break-words pl-5">{data.reasons.slice(1).map((r,i) => <li key={i}>{r}</li>)}</ul>
      </details>}
    </div>}
    {items.length > 0 && <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{all || !remaining.length ? 'Hoạt động đánh giá và bài còn lại' : 'Cần theo dõi'} ({items.length})</h3>
        {remaining.length > 0 && remaining.length < data.activities.length &&
          <Button variant="outline" size="sm" onClick={() => {setAll(!all); setLimit(8)}}>{all ? 'Chỉ xem phần còn thiếu' : 'Xem cả phần đã xong'}</Button>}
      </div>
      <ul className="divide-y">{items.slice(0,limit).map(item => {
        const Icon = icons[item.kind]
        const href = destination(item, courseId, teaching)
        const hint = ['study','unpublished','published','pending'].includes(item.availability ?? '') ? '' : activityHint(item)
        const content = <>
          <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden/>
          <div className="min-w-0 flex-1"><div className="break-words font-medium">{item.title}</div>
            <div className="text-xs text-muted-foreground">{labels[item.state]}
              {hint && ' · '+hint}
              {item.score != null && ' · '+item.score+'/'+item.maximum}
              {item.threshold != null && ' · Đạt từ '+item.threshold+'%'}
            </div>
          </div>
        </>
        return <li key={item.kind+item.id}>
          {href ? <Link href={href} className="flex items-start gap-3 py-3 hover:text-primary">{content}<ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden/></Link>
            : <div className="flex items-start gap-3 py-3">{content}</div>}
        </li>
      })}</ul>
      {limit < items.length && <Button size="sm" variant="outline" onClick={() => setLimit(n=>n+8)}>Xem thêm</Button>}
    </>}
  </div>
}
