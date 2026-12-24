'use client'

import { useQuery } from '@tanstack/react-query'
import { Clock3 } from 'lucide-react'
import { youtubeApi } from '@/lib/api'
import { clock } from './video-study'

export function VideoDuration({id, stored, inline = false}: {id:string; stored?:number; inline?:boolean}) {
  const query = useQuery({
    queryKey: ['video-duration',id],
    queryFn: async ({signal}) => (await youtubeApi.duration(id,signal)).data.seconds,
    staleTime: 600000, retry: false,
  })
  const seconds = query.data || stored
  if (inline) return <span>{seconds ? clock(seconds) : query.isPending ? 'Đang đọc…' : 'Chưa rõ thời lượng'}</span>
  return <div className="space-y-1.5 text-xs font-semibold">
    <span>Thời lượng YouTube</span>
    <div aria-live="polite" className="flex min-h-10 flex-wrap items-center gap-2 rounded-lg border border-border bg-muted px-3 py-2">
      <Clock3 size={15} className="text-primary"/>
      <span className="text-sm tabular-nums">{seconds ? clock(seconds) : query.isPending ? 'Đang đọc video…' : 'Chưa xác định'}</span>
      {query.isError ? <button type="button" className="ml-auto text-primary underline" onClick={()=>void query.refetch()}>Thử lại</button>
        : <span className="font-normal text-muted-foreground">{query.data ? 'Tự động' : stored ? 'Đã lưu' : ''}</span>}
    </div>
    {query.isError && <p className="font-normal text-muted-foreground">{stored ? 'Giữ mốc đã lưu.' : 'Kiểm tra liên kết. Hệ thống sẽ thử lại khi lưu.'}</p>}
  </div>
}
