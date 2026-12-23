'use client'

import { FilePicker } from '@/components/ui/file-picker'
import { FormEvent, Suspense, useEffect, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import Link from 'next/link'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowUpRight, BookOpen, Bookmark, Brain, FileText, NotebookPen, Plus, Search, Sparkles, Trash2 } from 'lucide-react'
import api from '@/lib/api'
import { useRoleGuard } from '@/lib/hooks/useRoleGuard'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/ui/page-header'
import { PageSkeleton } from '@/components/ui/page-skeleton'
import { EditorDialog } from '@/components/ui/workspace-action'
import { confirmAction } from '@/components/ui/action-dialog'
import { plan, selfStudy, StudySummary, useSources } from '@/components/course/PersonalStudy'

type Source = StudySummary & {
  trouble:{position:number;mistakes:number;due_at:string}[]
  notes:string; passages:string[]; highlights:{position:number;quote:string}[]
  prompt:{position:number;question:string;version:number;mistakes:number}|null
}
type Result = {correct:boolean; answer:string; position:number; quote:string; due:string}
type Answer = {state:'answered'|'missing'|'unsupported'|'unavailable'|'matches'; positions:number[]
  answer?:string;quote?:string;position?:number}
const field='mt-1.5 block w-full rounded-lg border border-input bg-card px-3 py-2.5 text-sm font-normal'
const panel='studio-panel min-w-0 [overflow-wrap:anywhere] rounded-2xl border bg-card p-4 sm:p-5'
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date())
const displayDate=(value:string)=>value.split('-').reverse().join('/')
function Failure({error}:{error:unknown}){
  if(!error)return null
  const detail=(error as {response?:{data?:{detail?:unknown}}})?.response?.data?.detail
  return <p role="alert" className="text-sm text-destructive">{typeof detail==='string'?detail:'Không thực hiện được. Kiểm tra kết nối và thử lại.'}</p>
}

export default function StudyPage(){
  return <Suspense fallback={<PageSkeleton/>}><Workspace/></Suspense>
}
function Workspace(){
  const {isAuthorized,user}=useRoleGuard(['student'])
  const sid=useSearchParams().get('id')
  if(!isAuthorized||!user)return <PageSkeleton/>
  const uid=String(user.id)
  return <main className="mx-auto max-w-6xl space-y-4 p-4 sm:p-6">
    {sid && /^[1-9]\d*$/.test(sid) ? <Desk key={uid+'-'+sid} uid={uid} sid={sid}/> : <Library key={uid} uid={uid}/>}
  </main>
}
function Library({uid}:{uid:string}){
  const params=useSearchParams()
  const openImport=params.get('add')==='1'
  const practice=params.get('tab')==='practice'
  const router=useRouter()
  const [open,setOpen]=useState(false)
  const [term,type]=useState('')
  const [q,search]=useState('')
  const [offset,page]=useState(0)
  const list=useSources(uid,q,offset)
  const items=list.data?.items
  return <>
    <PageHeader title="Gia sư AI · Tài liệu bổ trợ" description="Hỏi về tài liệu bạn tải lên. Nguồn này chỉ dùng riêng và không tính vào điểm khóa học."
      actions={[{label:'Thêm tài liệu',icon:<Plus/>,onClick:()=>setOpen(true)}]}/>
    {(open||openImport) && <Import uid={uid} close={()=>{setOpen(false);if(openImport)router.replace("/tutor")}}/>}
    {practice&&!!items?.length&&<div className="flex items-center justify-between gap-2 text-sm"><span>Chọn tài liệu để luyện nhớ.</span><Button size="sm" variant="link" onClick={()=>router.replace("/tutor")}>Về thư viện</Button></div>}
    <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();search(term.trim());page(0)}}>
      <input type="search" className="min-w-0 flex-1 rounded-lg border bg-card px-3" maxLength={100}
        aria-label="Tìm theo tên tài liệu" placeholder="Tìm tài liệu của bạn" value={term}
        onChange={e=>{type(e.target.value);if(!e.target.value){search('');page(0)}}}/>
      <Button type="submit" variant="outline"><Search/>Tìm</Button>
    </form>
    {list.isLoading && <PageSkeleton cards={2}/>}
    {list.isError && <div className={panel}><Failure error={list.error}/><Button variant="outline" onClick={()=>list.refetch()}>Thử lại</Button></div>}
    {items && !items.length && <section className={panel+' py-10 text-center'}>
      <div aria-hidden className="mx-auto h-32 w-44 bg-[url(/book-orbit.svg)] bg-contain bg-center bg-no-repeat"/>
      <h2 className="mt-3 text-lg font-bold">{q?'Không tìm thấy tài liệu':'Bắt đầu từ một chương bạn muốn học'}</h2>
      <p className="mx-auto my-3 max-w-md text-sm leading-6 text-muted-foreground">{q?'Thử tên khác hoặc xóa từ khóa.':'Chọn PDF, Word, TXT hoặc dán ghi chép. Không cần tham gia khóa học. Chỉ bạn xem được tài liệu trong mục này.'}</p>
      {q ? <Button variant="outline" onClick={()=>{search('');type('');page(0)}}>Xóa từ khóa</Button> :
        <Button onClick={()=>setOpen(true)}>Nhập tài liệu đầu tiên <ArrowUpRight/></Button>}
    </section>}
    <div className="grid min-w-0 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {items?.map(item=><Link key={item.id} href={'/tutor?id='+item.id+(practice&&item.total?'&tab=practice':'')} className={panel+' group flex flex-col gap-3 hover:border-primary/60'}>
        <div className="flex items-center gap-2 text-xs text-muted-foreground"><FileText size={17} className="text-primary"/>{item.sections} đoạn
          {item.goal && <span className="ml-auto">Mục tiêu {displayDate(item.goal)}</span>}</div>
        <h2 className="line-clamp-2 text-base font-semibold group-hover:text-primary">{item.title}</h2>
        <div className="mt-auto text-xs text-muted-foreground">{item.total ? (item.total-item.fresh)+'/'+item.total+' câu đã thử · '+item.weak+' cần ôn lại' : 'Đọc và tra cứu'}</div>
        <div className="flex items-center justify-between gap-2 border-t pt-3 font-semibold text-primary">{plan(item)}<ArrowUpRight size={16}/></div>
      </Link>)}
    </div>
    {(!!offset||list.data?.more)&& <div className="flex items-center justify-center gap-3">
      <Button variant="outline" disabled={!offset} onClick={()=>page(offset-12)}>Trang trước</Button>{offset/12+1}
      <Button variant="outline" disabled={!list.data?.more} onClick={()=>page(offset+12)}>Trang sau</Button>
    </div>}
  </>
}
function Import({uid,close}:{uid:string;close:()=>void}){
  const [paste,setPaste]=useState(false)
  const [title,rename]=useState('')
  const [automatic,setAutomatic]=useState('')
  const [warning,warn]=useState('')
  const router=useRouter()
  const cache=useQueryClient()
  const save=useMutation({
    mutationFn:async(data:FormData)=>(await api.post(selfStudy,data,{timeout:42000,headers:{'Content-Type':'multipart/form-data'}})).data as {id:number;existing:boolean},
    onSuccess:result=>{
      void cache.invalidateQueries({queryKey:['self-study',uid]})
      cache.removeQueries({queryKey:['quick-search'],type:'inactive'})
      void cache.invalidateQueries({queryKey:['calendar']})
      router.push('/tutor?id='+result.id+(result.existing?'&existing=1':''))
    },
  })
  const submit=(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault()
    const data=new FormData(e.currentTarget)
    if(!data.get('goal'))data.delete('goal')
    const file=data.get('file')
    if(file instanceof File && file.size>6*1024*1024){warn('Tệp lớn hơn 6 MB. Hãy chia nhỏ nội dung.');return}
    warn('')
    if(!save.isPending)save.mutate(data)
  }
  return <EditorDialog title="Thêm tài liệu tự học" busy={save.isPending} close={close}>
    <form onSubmit={submit} className="space-y-4">
      <fieldset className="space-y-4" disabled={save.isPending}>
        <div className="flex w-fit rounded-xl bg-muted p-1">
          {['Chọn tệp','Dán văn bản'].map((label,i)=><Button type="button" key={label} size="sm" variant={paste===!!i?'outline':'ghost'} aria-pressed={paste===!!i}
            onClick={()=>{setPaste(!!i);if(i&&title===automatic)rename('');else if(!i&&!title)rename(automatic);warn('');save.reset()}}>{label}</Button>)}
        </div>
        <label className={paste?'block font-medium':'hidden'}>Nội dung
          <textarea name="content" disabled={!paste} required={paste} maxLength={120000} rows={6} className={field} placeholder="Dán nội dung một bài học hoặc ghi chép…"/></label>
        <label className={paste?'hidden':'block font-medium'}>PDF, DOCX hoặc TXT · Tối đa 6 MB
          <FilePicker type="file" name="file" className="mt-2" aria-label="Tài liệu ôn tập" disabled={paste} required={!paste} accept=".pdf,.docx,.txt"
            onChange={e=>{
              const name=e.target.files?.[0]?.name.replace(/\.[^.]+$/,'').slice(0,140)||''
              if(!title||title===automatic)rename(name)
              setAutomatic(name)
              warn('')
            }}/></label>
        <label className="block font-medium">Tên tài liệu<input name="title" maxLength={140} required value={title} onChange={e=>rename(e.target.value)} className={field}/></label>
        <label className="block font-medium">Ngày muốn học xong (tùy chọn)<input name="goal" type="date" min={today()} className={field}/></label>
      </fieldset>
      <p className="text-xs leading-5 text-muted-foreground">Hệ thống lưu phần chữ để học, tối đa 120.000 ký tự. Tệp gốc không được giữ lại. Không tải dữ liệu nhạy cảm hoặc tài liệu bạn không có quyền sử dụng.</p>
      {warning&&<p role="alert" className="text-destructive">{warning}</p>}<Failure error={save.error}/>
      <div className="flex justify-end gap-2"><Button type="button" disabled={save.isPending} variant="outline" onClick={close}>Hủy</Button>
        <Button type="submit" disabled={save.isPending||save.isSuccess||!title.trim()}>{save.isPending?'Đang trích nội dung…':'Lưu và bắt đầu'}</Button></div>
    </form>
  </EditorDialog>
}
const tabs=[['read','Đọc & tra cứu',BookOpen],['practice','Luyện nhớ',Brain],['notes','Ghi chú',NotebookPen]] as const
type Tab=typeof tabs[number][0]
function Desk({uid,sid}:{uid:string;sid:string}){
  const params=useSearchParams()
  const [tab,select]=useState<Tab>(params.get('tab')==='practice'?'practice':'read')
  const [position,focus]=useState<number|null>(null)
  const [dirty,changed]=useState(false)
  const existing=params.get('existing')==='1'
  const cache=useQueryClient()
  const router=useRouter()
  const url=selfStudy+'/'+sid
  const detail=useQuery({queryKey:['self-study',uid,sid], queryFn:async ({signal})=>(await api.get(url,{signal})).data as Source,
    retry:false,refetchOnWindowFocus:false,refetchInterval:query=>tab==='practice'&&!query.state.data?.prompt?60000:false})
  const item=detail.data
  const refresh=async()=>{
    cache.removeQueries({queryKey:['quick-search'],type:'inactive'})
    await Promise.all([cache.invalidateQueries({queryKey:['self-study',uid]}),cache.invalidateQueries({queryKey:['calendar']})])
  }
  const remove=useMutation({mutationFn:()=>api.delete(url),onSuccess:()=>{
    cache.removeQueries({queryKey:['quick-search'],type:'inactive'})
    void cache.invalidateQueries({queryKey:['calendar']})
    cache.removeQueries({queryKey:['self-study',uid,sid]})
    void cache.invalidateQueries({queryKey:['self-study',uid,'list']})
    router.replace('/tutor')
  }})
  useEffect(()=>{
    if(!dirty)return
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  const read=(i:number)=>{
    select('read');focus(i)
    requestAnimationFrame(()=>{
      const article=document.getElementById('source-passage')
      article?.focus({preventScroll:true})
      article?.scrollIntoView({block:'nearest'})
    })
  }
  return <>
    <div className="flex items-center justify-between">
      <Button variant="ghost" size="sm" onClick={async()=>{if(!dirty||await confirmAction('Bỏ thay đổi chưa lưu và về thư viện?'))router.push('/tutor')}}><ArrowLeft/>Tài liệu của tôi</Button>
      {item && <Button size="sm" variant="ghost" className="text-destructive" disabled={remove.isPending} onClick={async()=>{
        if(await confirmAction('Xóa “'+item.title+'” cùng ghi chú và lịch ôn cá nhân? Không thể khôi phục.'))remove.mutate()
      }}><Trash2/>Xóa</Button>}
    </div>
    <Failure error={remove.error}/>
    {existing&&<p role="status" className="text-muted-foreground">Nội dung này đã có trong thư viện. Đã mở bản lưu và giữ nguyên lịch ôn.</p>}
    {detail.isLoading&&<PageSkeleton/>}
    {detail.isError&&<div className={panel}><Failure error={detail.error}/><Button variant="outline" onClick={()=>detail.refetch()}>Thử lại</Button></div>}
    {item&&<>
      <div className="studio-title space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-primary"><FileText size={16}/>TỰ HỌC · {item.sections} ĐOẠN
          {item.goal&&<span>· <Link className="underline" href={'/calendar?date='+item.goal}>Mục tiêu {displayDate(item.goal)}</Link></span>}</div>
        <h1 className="text-xl font-bold [overflow-wrap:anywhere] sm:text-2xl">{item.title}</h1>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="font-semibold">{plan(item)}</p>
          {!!item.total&&<p className="mt-1 text-xs leading-5 text-muted-foreground">{item.learned_today} câu mới đã học hôm nay · {item.weak} câu sai gần nhất · {item.retained}/{item.total} câu đúng từ hai lần liên tiếp</p>}</div>
          {!!item.total&&tab!=='practice'&&<Button onClick={()=>select('practice')}><Brain/>{item.prompt?'Luyện ngay':'Xem lịch ôn'}</Button>}
        </div>
      </div>
      <nav aria-label="Công cụ tự học" className="flex flex-wrap gap-1.5">
        {tabs.map(([id,label,Icon])=><Button key={id} size="sm" aria-pressed={id===tab} variant={id===tab?'default':'outline'} onClick={()=>select(id)}>
          <Icon className="hidden sm:block"/>{label}{id==='notes'&&dirty?' •':''}</Button>)}
      </nav>
      <div hidden={tab!=='read'}><Reader item={item} url={url} position={position??item.bookmark??0} read={read} refresh={refresh}/></div>
      <div hidden={tab!=='practice'}><Practice item={item} url={url} read={read} refresh={refresh}/></div>
      <div hidden={tab!=='notes'}><Notes item={item} url={url} changed={changed} refresh={refresh}/></div>
    </>}
  </>
}

function Reader({item,url,position,read,refresh}:EditorProps&{position:number;read:(index:number)=>void}){
  const bookmark=useMutation({
    mutationFn:async(value:number|null)=>api.put(url+'/bookmark',{position:value}),
    onSuccess:refresh,
  })
  const [question,type]=useState('')
  const [scope,choose]=useState<number|null>(null)
  const query=useMutation({
    mutationFn:async(use_ai:boolean)=>(await api.post(url+'/ask',{question:question.trim(),use_ai,position:use_ai?scope:null},{timeout:36000})).data as Answer,
  })
  const result=query.data
  return <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[1.25fr_1fr]">
    <div className="min-w-0 space-y-4">
      <section className={panel+' space-y-3'}>
        <h2 className="flex items-center gap-2 font-semibold"><Sparkles size={17} className="text-primary"/>Tìm lời giải trong tài liệu</h2>
        <form onSubmit={e=>{e.preventDefault();if(!query.isPending&&question.trim().length>1)query.mutate(scope!==null)}} className="space-y-3">
          {scope!==null&&<div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent px-3 py-1.5 text-sm">
            <button type="button" className="text-left font-semibold text-primary" onClick={()=>read(scope)}>Chỉ hỏi AI về đoạn {scope+1} ↗</button>
            <Button variant="ghost" type="button" size="sm" disabled={query.isPending} onClick={()=>{choose(null);query.reset()}}>Bỏ chọn</Button>
          </div>}
          <textarea id="source-question" rows={2} aria-label="Câu hỏi hoặc từ khóa" placeholder="Bạn đang muốn hiểu điều gì?" minLength={2} maxLength={500}
            className={field} value={question} disabled={query.isPending} onChange={e=>{type(e.target.value);query.reset()}}/>
          <div className="flex flex-wrap gap-2">
            {scope===null&&<Button type="submit" variant="outline" disabled={question.trim().length<2||query.isPending}><Search/>Tra cứu</Button>}
            <Button type="button" disabled={question.trim().length<2||query.isPending} onClick={()=>query.mutate(true)}><Sparkles/>Hỏi AI</Button>
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{scope===null?'Tra cứu chỉ tìm trong tài liệu này. Hỏi AI sẽ gửi câu hỏi và tối đa 4 đoạn liên quan tới Gemini.':'Khi bấm Hỏi AI, chỉ câu hỏi và đoạn '+(scope+1)+' được gửi tới Gemini.'} Hãy đối chiếu câu trả lời với nguồn.</p>
        </form>
        {query.isPending&&<p role="status">Đang tìm theo nội dung tài liệu…</p>}
        <Failure error={query.error}/>
        {result&&<div aria-live="polite" className="space-y-2 border-t pt-3">
          {result.answer&&<p className="whitespace-pre-wrap text-sm leading-6">{result.answer}</p>}
          {result.quote&&result.position!==undefined&&<button className="w-full rounded-lg bg-accent p-3 text-left text-sm leading-6 text-accent-foreground" onClick={()=>read(result.position!)}>
            “{result.quote}” · Đoạn {result.position+1}</button>}
          {result.state==='missing'&&<p>Không tìm thấy đoạn phù hợp. Hãy thử thuật ngữ có trong tài liệu.</p>}
          {result.state==='unsupported'&&<p>AI chưa có đủ căn cứ. Hãy kiểm tra các đoạn dưới đây.</p>}
          {result.state==='unavailable'&&<p>AI tạm thời chưa phản hồi. Bạn vẫn có thể đọc các đoạn liên quan.</p>}
          {result.positions.map(i=><button key={i} onClick={()=>read(i)} className="block w-full rounded-lg p-2 text-left text-sm hover:bg-muted">
            <span className="text-xs font-semibold text-primary">Mở đoạn {i+1} ↗</span><span className="line-clamp-2">{item.passages[i]}</span>
          </button>)}
        </div>}
      </section>
      {!!item.highlights.length&&<section className={panel}>
        <h2 className="font-semibold">Ý chính trích từ tài liệu</h2>
        <div className="mt-2 divide-y">{item.highlights.map(h=><button key={h.position} onClick={()=>read(h.position)}
          className="flex w-full items-start gap-3 py-3 text-left text-sm leading-6 hover:text-primary">
          <span className="rounded-md bg-accent px-2 text-xs font-semibold leading-6 text-accent-foreground">{h.position+1}</span>{h.quote}
        </button>)}</div>
      </section>}
    </div>
    <article id="source-passage" tabIndex={-1} className={panel+' space-y-4 scroll-mt-20 focus:outline-none focus:ring-2 focus:ring-ring lg:sticky lg:top-20'}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-semibold">Nội dung gốc</h2>
        <select aria-label="Chọn đoạn" value={position} onChange={e=>read(+e.target.value)} className="h-9 rounded-lg border px-2">
          {item.passages.map((_,i)=><option key={i} value={i}>Đoạn {i+1} / {item.sections}</option>)}
        </select></div>
      <div className="flex flex-wrap items-center gap-1.5">
        <Button size="sm" variant="outline" disabled={bookmark.isPending} aria-pressed={item.bookmark===position}
          onClick={()=>{read(position);bookmark.mutate(item.bookmark===position?null:position)}}>
          <Bookmark size={14} fill={item.bookmark===position?'currentColor':'none'}/>
          {item.bookmark===position?'Bỏ đánh dấu':'Đánh dấu để đọc tiếp'}
        </Button>
        <Button size="sm" variant="outline" disabled={query.isPending} onClick={()=>{
          choose(position)
          query.reset()
          type('Giải thích ý chính của đoạn này bằng lời dễ hiểu.')
          requestAnimationFrame(()=>{
            const input=document.getElementById('source-question') as HTMLTextAreaElement|null
            input?.focus({preventScroll:true})
            input?.select()
            input?.scrollIntoView({block:'center'})
          })
        }}><Sparkles size={14}/>Hỏi về đoạn này</Button>
        {item.bookmark!==null&&item.bookmark!==position&&<Button size="sm" variant="link" onClick={()=>read(item.bookmark!)}>Về đoạn {item.bookmark+1}</Button>}
      </div>
      <Failure error={bookmark.error}/>
      <p key={position} className="max-h-[55dvh] overflow-auto whitespace-pre-wrap pr-2 text-[15px] leading-7">{item.passages[position]}</p>
      <div className="flex flex-wrap justify-between gap-2"><Button size="sm" variant="outline" disabled={!position} onClick={()=>read(position-1)}>Đoạn trước</Button>
        <Button size="sm" variant="outline" disabled={position+1===item.sections} onClick={()=>read(position+1)}>Đoạn sau</Button></div>
    </article>
  </div>
}

type EditorProps={item:Source;url:string;refresh:()=>Promise<void>}

function Practice({item,url,refresh,read}:EditorProps&{read:(index:number)=>void}){
  const [response,type]=useState('')
  const [shown,show]=useState(5)
  const prompt=item.prompt
  const check=useMutation({
    mutationFn:async(input:string)=>{
      if(!prompt)throw new Error()
      return (await api.post(url+'/recall',{position:prompt.position,version:prompt.version,response:input})).data as Result
    },
    onSuccess:refresh,
  })
  const result=check.data
  return <section className={panel+' mx-auto max-w-2xl space-y-4'}>
    <h2 className="font-semibold">Luyện nhớ bằng cách điền từ</h2>
    <p className="text-xs leading-5 text-muted-foreground">Điền đúng một từ như trong nguồn, có dấu và không phân biệt hoa thường. Câu sai sẽ quay lại sau 10 phút. Câu đúng được ôn cách quãng từ ngày mai. Kết quả tự học không tính vào điểm khóa học.</p>
    {result?<div className="space-y-3" role="status">
      <p className="font-semibold">{result.correct?'Chính xác':'Đáp án trong tài liệu'} · {result.answer}</p>
      <blockquote className="rounded-xl bg-muted p-4 leading-6">{result.quote}</blockquote>
      <p className="text-xs text-muted-foreground">Ôn lại lúc {new Date(result.due).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</p>
      <div className="flex flex-wrap gap-2">
        <Button onClick={()=>{type('');check.reset()}}>{prompt?'Câu tiếp theo':'Xem lịch ôn'}</Button>
        <Button variant="outline" onClick={()=>read(result.position)}>Xem đoạn {result.position+1}</Button>
      </div>
    </div>:prompt?<form key={prompt.position} className="space-y-4" onSubmit={e=>{e.preventDefault();if(response.trim()&&!check.isPending)check.mutate(response)}}>
      <p className="rounded-xl bg-accent p-4 text-base leading-7">{prompt.question}</p>
      <label className="block font-medium">Từ còn thiếu<input autoComplete="off" maxLength={100} value={response} onChange={e=>type(e.target.value)} className={field}/></label>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={!response.trim()||check.isPending}>Kiểm tra</Button>
        <Button type="button" variant="outline" disabled={check.isPending} onClick={()=>check.mutate('')}>Chưa nhớ</Button></div>
      <Failure error={check.error}/>
      {check.isError&&<Button type="button" variant="link" onClick={()=>{check.reset();type('');void refresh()}}>Tải lại câu hỏi</Button>}
    </form>:<div className="rounded-xl bg-muted p-4">
      <p>{item.total?'Bạn đã luyện hết các câu hiện có. '+plan(item):'Chưa tìm được câu đủ rõ để điền từ. Hãy thử tài liệu có các câu hoàn chỉnh hoặc tự tạo thẻ ghi nhớ.'}</p>
      {item.next_review?<Link href={'/calendar?date='+new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).format(new Date(item.next_review))} className="mt-3 inline-block font-medium text-primary">Xem lịch ôn cá nhân →</Link>:
        <Link href="/review" className="mt-3 inline-block font-medium text-primary">Mở thẻ ôn tập →</Link>}
    </div>}
    {!!item.trouble.length&&<div className="space-y-2 border-t pt-4">
      <h3 className="font-semibold">Đoạn cần đọc lại ({item.trouble.length})</h3>
      <p className="text-xs leading-5 text-muted-foreground">Chọn một câu để mở đoạn gốc. Khi trả lời đúng ở lần ôn tiếp theo, câu đó sẽ rời danh sách.</p>
      <div className="divide-y">{item.trouble.slice(0,shown).map(m=><button key={m.position} onClick={()=>read(m.position)}
          className="block w-full rounded-lg p-2.5 text-left hover:bg-muted">
        <span className="flex flex-wrap items-center justify-between gap-1 text-xs font-medium text-primary">
          <span>Đoạn {m.position+1} · Sai {m.mistakes} lần ↗</span>
          <span>Ôn từ {new Date(m.due_at).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'})}</span>
        </span>
        <span className="mt-1 line-clamp-2 text-sm leading-6">{item.passages[m.position]}</span>
      </button>)}</div>
      {shown<item.trouble.length&&<Button size="sm" variant="outline" onClick={()=>show(shown+5)}>Xem thêm</Button>}
    </div>}
  </section>
}

function Notes({item,url,refresh,changed}:EditorProps&{changed:(flag:boolean)=>void}){
  const [revision,setRevision]=useState(item.revision)
  const save=useMutation({
    mutationFn:async(form:FormData)=>(await api.put(url,{title:form.get('title'),goal:form.get('goal')||null,notes:form.get('notes'),revision})).data,
    onSuccess:async data=>{setRevision(data.revision);changed(false);await refresh()},
  })
  return <form className={panel+' mx-auto max-w-3xl space-y-4'} onSubmit={e=>{e.preventDefault();if(!save.isPending)save.mutate(new FormData(e.currentTarget))}}>
    <fieldset className="space-y-4" disabled={save.isPending} onChange={()=>{changed(true);save.reset()}}>
      <label className="block font-medium">Tên tài liệu<input name="title" defaultValue={item.title} className={field} maxLength={140} required/></label>
      <label className="block font-medium">Ngày muốn học xong<input type="date" name="goal" defaultValue={item.goal||''} className={field}/></label>
      <p className="text-xs leading-5 text-muted-foreground">Các câu chưa học được chia đều theo số ngày còn lại, kể cả hôm nay. Khi để trống, mỗi ngày bạn được gợi ý tối đa 5 câu mới.</p>
      <label className="block font-medium">Ghi chú cá nhân<textarea name="notes" defaultValue={item.notes} className={field+' leading-6'} rows={9} maxLength={10000} placeholder="Viết lại bằng lời của bạn hoặc ghi câu hỏi cần xem lại…"/></label>
    </fieldset>
    <Failure error={save.error}/>
    <div className="flex items-center gap-3"><Button type="submit" disabled={save.isPending}>{save.isPending?'Đang lưu…':'Lưu thay đổi'}</Button>
      {save.isSuccess&&<span role="status" className="text-sm text-primary">Đã lưu ghi chú và mục tiêu.</span>}</div>
  </form>
}
