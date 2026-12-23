'use client'

import { useEffect } from 'react'
import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { studentApi } from '@/lib/api'
import { studyAction } from '@/lib/study-action'
import type { Completion } from './CompletionChecklist'

export function LessonNextStep({courseId, userId}: {courseId: string; userId: string}) {
  const {data, isError, isFetching, refetch} = useQuery<Completion>({
    queryKey: ['student', 'course-outcome', userId, courseId],
    queryFn: async () => (await studentApi.getCertificate(courseId)).data.data,
    staleTime: 0, retry: 1, refetchOnWindowFocus: 'always',
  })
  const at = data?.nextActivity?.actionAt
  useEffect(() => {
    if (!at) return
    const delay = Date.parse(at) - Date.now()
    if (!(delay > 0 && delay < 2147482000)) return
    const timer = window.setTimeout(() => void refetch(), delay + 500)
    return () => window.clearTimeout(timer)
  }, [at, refetch])
  if (isError) return <div className="px-4 py-3 text-sm text-amber-200" role="alert">
    Chưa tải được kết quả. <button className="underline" disabled={isFetching} onClick={() => void refetch()}>Thử lại</button>
  </div>
  if (!data) return <p className="px-4 py-3 text-sm text-slate-300" role="status">Đang kiểm tra điều kiện hoàn thành…</p>
  const next = studyAction({courseId, outcome:data, progress:100})
  const summary = '/certificates/'+courseId
  return <section aria-label="Bước tiếp theo" aria-live="polite" className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-teal-500/10 px-4 py-3 text-sm">
    <div className="min-w-0 flex-1 basis-60">
      <h3 className="flex items-center gap-2 font-semibold text-white">
        <CheckCircle2 aria-hidden className="h-4 w-4 shrink-0 text-emerald-400"/>
        {data.isComplete ? 'Đã hoàn thành khóa học' : data.completedLessons === data.totalLessons ? 'Đã học xong các bài bắt buộc' : 'Tiếp tục học'}
      </h3>
      {!data.isComplete && <p className="mt-1 break-words text-xs leading-5 text-slate-300">{next.hint}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
      {next.href !== summary && <Link href={summary} className="py-2 text-slate-200 hover:underline">Xem điều kiện</Link>}
      <Link href={next.href} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-teal-600 px-3 text-white hover:bg-teal-700">
        {next.label}<ArrowRight className="h-4 w-4" aria-hidden/>
      </Link>
    </div>
  </section>
}
