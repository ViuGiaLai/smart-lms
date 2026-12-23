'use client'

import Link from 'next/link'
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Clock3 } from 'lucide-react'
import { apiMessage } from '@/components/account/AcademicSelect'
import { Button } from '@/components/ui/button'
import { confirmAction } from '@/components/ui/action-dialog'
import api from '@/lib/api'
import { useAuth } from '@/lib/auth-context'

type Request = {courseId: string; title?: string; requestedAt: string; requiresApproval: boolean}
type Requests = {data: Request[]; nextOffset: number | null}

export function WithdrawRequest({courseId, requestedAt, done}: {
  courseId: string; requestedAt: string; done?: () => void
}) {
  const cache = useQueryClient()
  const withdraw = useMutation({
    mutationFn: () => api.delete('/api/v1/student/admissions/' + courseId, {params: {requested_at: requestedAt}}),
    onSuccess: () => done?.(),
    onSettled: () => cache.invalidateQueries({queryKey:['my-admissions']}),
  })
  return <div className="space-y-1">
    <Button size="sm" variant="outline" disabled={withdraw.isPending} onClick={async () => {
      if (await confirmAction('Rút yêu cầu ghi danh? Bạn có thể gửi lại khi khóa học còn mở.')) withdraw.mutate()
    }}>{withdraw.isPending ? 'Đang rút…' : 'Rút yêu cầu'}</Button>
    {withdraw.isError && <p role="alert" className="text-xs text-destructive">{apiMessage(withdraw.error)}</p>}
  </div>
}

export function AdmissionRequests() {
  const {user} = useAuth()
  const requests = useInfiniteQuery({
    queryKey: ['my-admissions', user?.id], enabled: user?.role === 'student',
    initialPageParam: 0, staleTime: 0, refetchOnWindowFocus: true,
    queryFn: async ({pageParam, signal}) => (await api.get<Requests>('/api/v1/student/admissions',
      {params:{offset:pageParam}, signal})).data,
    getNextPageParam: page => page.nextOffset,
  })
  const rows = requests.data?.pages.flatMap(p => p.data) ?? []
  if (!rows.length && !requests.isError) return null
  return <section className="space-y-2 rounded-xl border bg-card p-4 text-sm">
    <h2 className="flex items-center gap-2 font-semibold"><Clock3 className="h-4 w-4 text-primary"/>Yêu cầu ghi danh</h2>
    <ul className="divide-y">{rows.map(row => <li key={row.courseId} className="flex flex-wrap items-center justify-between gap-2 py-2">
      <div className="min-w-0 break-words">
        {row.title ? <Link href={'/courses/' + row.courseId + '#enrollment'} className="font-medium text-primary hover:underline">{row.title}</Link> : 'Khóa học đã ẩn'}
        <p className="mt-1 text-xs text-muted-foreground">{row.requiresApproval ? 'Chờ duyệt' : 'Điều kiện ghi danh đã thay đổi'} · Gửi ngày {new Date(row.requestedAt).toLocaleDateString('vi-VN')}</p>
      </div>
      <WithdrawRequest {...row}/>
    </li>)}</ul>
    {requests.isError && <Button variant="outline" size="sm" onClick={() => void requests.refetch()}>Tải lại yêu cầu ghi danh</Button>}
    {requests.hasNextPage && <Button variant="outline" size="sm" disabled={requests.isFetching}
      onClick={() => void requests.fetchNextPage()}>Xem thêm yêu cầu</Button>}
  </section>
}
