'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, ArrowUpRight, LoaderCircle, Search } from 'lucide-react'
import { coursesApi } from '@/lib/api'
import type { CourseListItem } from '@/types'

export function CourseLookup() {
  const router = useRouter()
  const [term, type] = useState('')
  const [keyword, request] = useState('')
  const [open, show] = useState(false)
  const [selected, select] = useState(-1)
  const [composing, compose] = useState(false)
  const query = term.trim()
  const expanded = open && !composing && query.length >= 2
  useEffect(() => {
    if (!expanded) return
    const timer = window.setTimeout(() => request(query), 240)
    return () => window.clearTimeout(timer)
  }, [expanded, query])

  const results = useQuery<CourseListItem[]>({
    queryKey: ['course-lookup', keyword],
    enabled: expanded && query === keyword,
    queryFn: async ({signal}) => (await coursesApi.list({ready:true,search:keyword,sortBy:'popularity',limit:4}, signal)).data.data,
    retry: false,
  })
  const busy = query !== keyword || results.isPending
  const matches = expanded && !busy ? results.data ?? [] : []
  const chosen = matches[selected]
  function go(course?: CourseListItem) {
    show(false)
    select(-1)
    router.push(course ? '/courses/'+(course.slug || course.id) : '/courses'+(query?'?search='+encodeURIComponent(query):''))
  }
  return <form role="search" className="relative z-20 mt-7 max-w-lg" onSubmit={e=>{e.preventDefault(); if(!composing) go(chosen)}}
    onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget)){show(false);select(-1)}}}>
    <div className="flex items-center gap-2 rounded-2xl border border-white/15 bg-white p-1.5 pl-4 text-slate-800 shadow-xl transition-shadow focus-within:ring-4 focus-within:ring-[#72efbd]/30">
      {expanded && busy?<LoaderCircle size={19} className="shrink-0 animate-spin"/>:<Search className="shrink-0" size={19}/>}
      <input type="search" role="combobox" aria-label="Tìm khóa học" autoComplete="off" aria-expanded={expanded}
        aria-controls={expanded?'course-options':undefined} aria-autocomplete="list" aria-activedescendant={chosen?'match-'+chosen.id:undefined}
        onCompositionStart={()=>compose(true)} onCompositionEnd={()=>compose(false)}
        onFocus={()=>show(true)} onChange={e=>{type(e.target.value);select(-1);show(true)}}
        onKeyDown={e=>{
          if(e.nativeEvent.isComposing) return
          if(e.key==='Escape' && expanded){e.preventDefault();show(false);select(-1)}
          if(e.key==='ArrowDown'||e.key==='ArrowUp'){
            e.preventDefault()
            show(true)
            if(matches.length) select(i=>e.key==='ArrowDown'?(i+1)%matches.length:i<=0?matches.length-1:i-1)
          }
        }}
        value={term} className="min-w-0 flex-1 !bg-white px-1 py-2 text-base text-slate-900 !outline-none placeholder:text-slate-500" placeholder="Bạn muốn học gì?" maxLength={150}/>
      <button type="button" aria-label="Tìm khóa học" onClick={()=>go()} className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-[#72efbd] px-3 font-semibold text-[#09291f] hover:bg-[#96f3d4] sm:px-4"><span className="hidden lg:inline">Tìm khóa học</span><ArrowRight size={18}/></button>
    </div>
    {expanded && <div className="soft-enter absolute inset-x-0 top-full mt-2 overflow-hidden rounded-2xl border bg-card p-1.5 text-foreground shadow-2xl">
      <div id="course-options" role="listbox" aria-label="Gợi ý khóa học" className="max-h-[36dvh] overflow-y-auto overscroll-contain">
        {matches.map((course,i)=><div id={'match-'+course.id} role="option" aria-selected={i===selected} key={course.id}
          onMouseDown={e=>e.preventDefault()} onClick={()=>go(course)}
          className="flex cursor-pointer items-center justify-between gap-2 rounded-xl p-3 text-sm hover:bg-accent aria-selected:bg-accent">
          <div className="min-w-0"><p className="line-clamp-2 font-medium">{course.title}</p>
            <p className="mt-1 truncate text-xs text-muted-foreground">{course.totalLessons} bài học · {course.instructor?.fullName}</p></div>
          <ArrowUpRight className="shrink-0" size={16}/>
        </div>)}
      </div>
      <p role="status" className={matches.length?'sr-only':'p-3 text-sm text-muted-foreground'}>{busy?'Đang tìm khóa học…':results.isError?'Chưa tải được gợi ý. Nhấn Enter để tìm.':matches.length?matches.length+' gợi ý. Dùng phím mũi tên để chọn.':'Chưa tìm thấy. Thử từ khóa ngắn hơn nhé.'}</p>
    </div>}
  </form>
}
