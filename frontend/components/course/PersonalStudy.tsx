'use client'

import Link from 'next/link'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, NotebookPen } from 'lucide-react'
import api from '@/lib/api'

export const selfStudy = '/api/v1/student/self-study'
export type StudySummary = {
  id:number; title:string; bookmark:number|null; goal:string|null; revision:string; sections:number
  total:number; weak:number; fresh:number; learned_today:number; retained:number; new_today:number
  due:number; next_review:string|null
}
export function useSources(uid:string, q='', offset=0) {
  return useQuery({
    queryKey:['self-study',uid,'list',q,offset],
    queryFn:async ({signal}) => (await api.get(selfStudy,{params:{q,offset},signal})).data as {items:StudySummary[];more:boolean},
    staleTime:15000, refetchInterval:60000, retry:1,
  })
}
export function plan(item:StudySummary) {
  if (!item.total) return 'Đọc tài liệu và ghi chú'
  if (item.due) return 'Ôn lại '+item.due+' câu đến hạn'
  if (item.new_today) return 'Luyện '+item.new_today+' câu mới hôm nay'
  if (item.next_review) return 'Ôn tiếp '+new Date(item.next_review).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'})
  return 'Đã đạt mục tiêu hôm nay'
}
export function StudyShortcut({uid}:{uid:string}) {
  const list = useSources(uid)
  const item = list.data?.items.find(x=>x.due || x.new_today) ?? list.data?.items[0]
  return <Link href={item ? '/tutor?id='+item.id+(item.due||item.new_today?'&tab=practice':'') : '/tutor'}
    className="group flex min-w-0 items-center gap-3 py-3 text-sm">
    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-accent text-primary"><NotebookPen size={16}/></span>
    <div className="min-w-0 flex-1"><div className="truncate font-medium group-hover:text-primary">{item?.title ?? 'Tự học với tài liệu'}</div>
      <div className="text-xs text-muted-foreground">{item ? plan(item) : list.isError ? 'Mở thư viện cá nhân' : 'Thêm PDF, Word hoặc văn bản'}</div></div>
    <ArrowRight size={15} className="text-primary"/>
  </Link>
}
