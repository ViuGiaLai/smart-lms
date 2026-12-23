'use client'

import {useEffect, useState, type FormEvent} from 'react'
import Link from 'next/link'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {ArrowLeft, ArrowRight, Bookmark, Layers, Plus, Search, Trash2} from 'lucide-react'
import api from '@/lib/api'
import {Button} from '@/components/ui/button'
import {EditorDialog} from '@/components/ui/workspace-action'
import {confirmAction} from '@/components/ui/action-dialog'
import {fieldClass,apiMessage} from '@/components/account/AcademicSelect'
import {StudyDeck} from './StudyCards'
import {base,CardPractice,type Deck,type DeckInfo,type Pair} from './CardPractice'

const labels={lesson:'AI từ bài học',class:'Lớp học',private:'Riêng tư'}
const tabs={discover:'Theo bài và lớp',mine:'Thư viện của tôi',saved:'Đã lưu',due:'Ôn hôm nay',personal:'Thẻ cá nhân'}
const blank=()=>({question:'',answer:''})
type Audience={kind:'class';id:number;name:string}
type Tab=keyof typeof tabs

function Editor({deck,close,saved,uid}:{deck?:Deck;close:()=>void;saved:(id:number)=>void;uid:string}){
  const [cards,set]=useState<Pair[]>(deck?.cards||[blank(),blank()])
  const [visibility,scope]=useState(deck?.visibility||'private')
  const [error,fail]=useState('')
  const groups=useQuery({queryKey:['card-groups',uid],enabled:visibility==='class',
    queryFn:async()=>(await api.get<Audience[]>(base+'/groups')).data,staleTime:0,gcTime:0})
  const write=useMutation({mutationFn:async(body:object)=> (deck?
    await api.put(base+'/'+deck.id,body,{params:{version:deck.version}}):await api.post(base,body)).data.id as number,
    onSuccess:saved})
  async function submit(e:FormEvent<HTMLFormElement>){
    e.preventDefault()
    const fields=new FormData(e.currentTarget)
    const pairs=cards.map(c=>({question:c.question.trim(),answer:c.answer.trim()}))
    const title=String(fields.get('title')).trim()
    const subject=String(fields.get('subject')).trim()
    if(title.length<3||!subject||pairs.some(c=>!c.question||!c.answer))return fail('Nhập đủ tên, chủ đề, câu hỏi và đáp án.')
    if(new Set(pairs.map(c=>c.question.toLowerCase())).size!==pairs.length)return fail('Có câu hỏi trùng nhau.')
    if(visibility!=='private'&&!(await confirmAction('Chia sẻ bộ thẻ với '+'lớp đã chọn'+'? Chỉ chia sẻ nội dung bạn có quyền sử dụng.')))return
    fail('')
    write.mutate({title,subject,visibility,target:Number(fields.get('target'))||null,cards:pairs})
  }
  return <EditorDialog title={deck?'Chỉnh sửa bộ thẻ':'Tạo bộ thẻ'} close={close} busy={write.isPending}>
    <form className="space-y-4 text-sm" onSubmit={submit}>
      <label className="block">Tên bộ thẻ<input required minLength={3} maxLength={150} className={fieldClass} name="title" defaultValue={deck?.title}/></label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>Chủ đề<input name="subject" required maxLength={80} className={fieldClass} defaultValue={deck?.subject}/></label>
        <label>Phạm vi<select className={fieldClass} value={visibility} onChange={e=>scope(e.target.value as Deck['visibility'])}>
          {(['private','class'] as const).map(k=><option key={k} value={k}>{labels[k]}</option>)}
        </select></label>
      </div>
      {(visibility==='class')&&<label className="block">Chọn {labels[visibility].toLowerCase()}
        <select key={visibility+groups.dataUpdatedAt} required className={fieldClass} name="target" defaultValue={deck?.visibility===visibility?deck.target:''}>
          <option value="">{groups.isPending?'Đang tải…':groups.data?.some(g=>g.kind===visibility)?'Chọn nhóm':'Chưa có nhóm phù hợp'}</option>
          {groups.data?.filter(g=>g.kind===visibility).map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
        </select>{groups.isError&&<button type="button" onClick={()=>void groups.refetch()}>Tải lại</button>}
      </label>}
      <p className="text-xs text-muted-foreground">{deck?'Sửa nội dung thẻ sẽ bắt đầu lại lịch ôn của bộ này.':'Tạo từ 2 đến 60 thẻ. Bộ thẻ AI từ bài học được lưu riêng theo quyền ghi danh.'}</p>
      {cards.map((pair,i)=><div key={i} className="grid grid-cols-[1fr_auto] items-start gap-2 rounded-xl bg-muted/60 p-3">
        <div className="grid min-w-0 gap-2 sm:grid-cols-2">{(['question','answer'] as const).map(k=>
          <textarea key={k} rows={2} required maxLength={k==='question'?400:2000} value={pair[k]} className={fieldClass+' min-h-20 py-2'}
            aria-label={(k==='question'?'Câu hỏi ':'Đáp án ')+(i+1)} placeholder={(i+1)+(k==='question'?'. Câu hỏi':'. Đáp án')}
            onChange={e=>set(cards.map((c,j)=>i===j?{...c,[k]:e.target.value}:c))}/>)}</div>
        <Button type="button" variant="ghost" size="icon" disabled={cards.length===2} aria-label={'Bỏ thẻ '+(i+1)} onClick={()=>set(cards.filter((_,j)=>j!==i))}><Trash2 size={15}/></Button>
      </div>)}
      {(error||write.isError)&&<p role="alert" className="text-destructive">{error||apiMessage(write.error)}</p>}
      <div className="sticky bottom-0 flex flex-wrap justify-between gap-2 bg-card py-2">
        <Button type="button" variant="outline" disabled={cards.length>=60} onClick={()=>{set([...cards,blank()]);requestAnimationFrame(()=>document.querySelector<HTMLTextAreaElement>('[aria-label="Câu hỏi '+(cards.length+1)+'"]')?.focus())}}>+ Thêm thẻ</Button>
        <Button disabled={write.isPending}>{write.isPending?'Đang lưu…':'Lưu bộ thẻ'}</Button>
      </div>
    </form>
  </EditorDialog>
}

export function CardLibrary({uid,student}:{uid:string;student:boolean}){
  const [tab,change]=useState<Tab>(()=>student&&typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('tab')==='personal'?'personal':'discover')
  const [term,type]=useState('')
  const [q,search]=useState('')
  const [scope,filter]=useState('all')
  const [offset,page]=useState(0)
  const [id,select]=useState(0)
  const [editing,edit]=useState(false)
  const cache=useQueryClient()
  const prefix=['card-sets',uid]
  const refresh=()=>cache.invalidateQueries({queryKey:prefix})
  useEffect(()=>{const t=setTimeout(()=>{search(term.trim());page(0)},300);return()=>clearTimeout(t)},[term])
  const list=useQuery({queryKey:[...prefix,tab,q,scope,offset],enabled:!id&&tab!=='personal',
    queryFn:async()=>(await api.get<{items:DeckInfo[];more:boolean}>(base,{params:{tab,q,scope,offset}})).data,
    retry:1,staleTime:0,gcTime:0})
  const detail=useQuery({queryKey:[...prefix,id],enabled:!!id,
    queryFn:async()=>(await api.get<Deck>(base+'/'+id)).data,retry:false,staleTime:0,gcTime:0,refetchInterval:60000})
  const deck=detail.isError?undefined:detail.data
  const action=useMutation({
    mutationFn:async({item,remove}:{item:DeckInfo;remove?:boolean})=>{
      if(remove)await api.delete(base+'/'+item.id)
      else await api.put(base+'/'+item.id+'/save',null,{params:{saved:!item.saved}})
    },
    onSuccess:async(_,args)=>{if(args.remove)select(0);await refresh()}
  })
  function open(value:number){action.reset();select(value);window.scrollTo(0,0)}
  function save(item:DeckInfo){
    return <Button variant={item.saved?'secondary':'outline'} aria-pressed={item.saved}
      aria-label={(item.saved?'Bỏ lưu ':'Lưu ')+item.title} size="sm" disabled={action.isPending}
      onClick={()=>action.mutate({item})}><Bookmark size={15} fill={item.saved?'currentColor':'none'}/>{item.saved?'Đã lưu':'Lưu'}</Button>
  }
  return <main className="mx-auto max-w-6xl space-y-5 p-4 text-sm [overflow-wrap:anywhere] sm:p-7">
    {action.isError&&<p role="alert" className="text-destructive">{apiMessage(action.error)}</p>}
    {id?<div className="mx-auto max-w-3xl space-y-5">
      <button onClick={()=>open(0)} className="flex items-center gap-2 text-primary"><ArrowLeft size={16}/>Thư viện thẻ</button>
      {detail.isPending?<p role="status">Đang mở bộ thẻ…</p>:!deck?<p role="alert">{apiMessage(detail.error)}</p>:<>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-xs font-medium text-primary">{labels[deck.visibility]} · {deck.subject}</p>
          <h1 className="my-2 text-xl font-bold">{deck.title}</h1><p>{deck.author} · {deck.size} thẻ</p></div>
          <div className="flex flex-wrap gap-2">{save(deck)}
            {deck.mine&&<>
              <Button size="sm" variant="outline" onClick={()=>edit(true)}>Sửa</Button>
              <Button variant="ghost" size="sm" disabled={action.isPending} onClick={async()=>{
                if(await confirmAction('Xóa bộ thẻ và lịch ôn liên quan của tất cả người đã lưu?'))action.mutate({item:deck,remove:true})
              }}>Xóa</Button></>}
          </div>
        </div>
        {deck.lessonId&&<Link className="inline-block text-primary" href={'/courses/'+deck.courseId+'/learn?lessonId='+deck.lessonId}>Mở bài học gốc →</Link>}
        <CardPractice key={deck.id+'-'+deck.version} deck={deck} due={tab==='due'}/>
      </>}
    </div>:<>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Ôn tập thông minh</h1>
        <p className="mt-1 text-muted-foreground">Ôn các thẻ từ bài giảng, bộ thẻ của lớp và những thẻ bạn tự tạo.</p></div>
        <Button onClick={()=>edit(true)}><Plus size={17}/>Tạo bộ thẻ</Button>
      </header>
      <nav className="flex flex-wrap gap-1 border-b">
        {(Object.keys(tabs) as Tab[]).filter(t=>student||t!=='personal').map(t=>
          <button key={t} className="border-b-2 border-transparent px-3 py-3 font-medium text-muted-foreground aria-pressed:border-primary aria-pressed:text-primary"
            aria-pressed={tab===t} onClick={()=>{change(t);filter('all');type('');search('');page(0);window.history.replaceState(null,'',t==='personal'?'/review?tab=personal':'/review')}}>{tabs[t]}</button>)}
      </nav>
      {tab==='personal'?<StudyDeck/>:<>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative flex-1"><Search size={17} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"/>
            <input type="search" aria-label="Tìm bộ thẻ" placeholder="Tìm chủ đề, câu hỏi, người tạo…" maxLength={100} value={term}
              className={fieldClass+' !pl-10'} onChange={e=>type(e.target.value)}/></label>
          <select aria-label="Phạm vi bộ thẻ" value={scope} className={fieldClass+' sm:!w-52'} onChange={e=>{filter(e.target.value);page(0)}}>
            <option value="all">Tất cả phạm vi</option>
            {Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        {tab==='due'&&<p>Chọn bộ thẻ và dùng chế độ Lật thẻ để cập nhật lịch ôn cách quãng.</p>}
        {list.isPending?<p role="status">Đang tải thư viện…</p>:list.isError?<Button onClick={()=>void list.refetch()}>Tải lại thư viện</Button>:
          !list.data?.items.length?<section className="space-y-3 rounded-2xl border border-dashed p-8 text-center">
            <h2 className="font-semibold">{q||scope!=='all'?'Không có kết quả phù hợp':tab==='due'?'Không có bộ thẻ đến hạn':'Chưa có bộ thẻ ở đây'}</h2>
            <p className="text-muted-foreground">Bạn có thể tạo bộ thẻ hoặc mở bài học để sử dụng thẻ AI theo quyền ghi danh.</p>
            <Button variant="outline" onClick={()=>{change('discover');filter('all');type('');search('');page(0)}}>Xem tất cả</Button>
            <Button asChild variant="ghost"><Link href={student?'/my-courses':'/instructor-dashboard'}>Khóa học của tôi →</Link></Button>
          </section>:<div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {list.data.items.map(d=><article key={d.id} className="flex min-w-0 flex-col rounded-2xl border bg-card p-5 shadow-sm hover:border-primary/40">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-xs font-semibold text-primary"><Layers size={16}/>{d.audience||labels[d.visibility]}</span>{save(d)}
              </div>
              <button className="flex flex-1 flex-col gap-2 py-4 text-left" onClick={()=>open(d.id)}>
                <span className="line-clamp-1 text-xs text-muted-foreground">{d.subject}</span>
                <span className="line-clamp-3 text-base font-semibold hover:text-primary">{d.title}</span>
                <span className="text-xs text-muted-foreground">{d.mine?'Bạn tạo':d.author}</span>
              </button>
              <div className="flex items-center justify-between gap-2 border-t pt-3 text-xs">
                <span>{d.size} thẻ{d.mine||d.saved?' · '+d.due+' đến hạn':''}</span>
                <button className="flex items-center gap-1 p-1 font-semibold text-primary" onClick={()=>open(d.id)}>Học ngay <ArrowRight size={15}/></button>
              </div>
            </article>)}
          </div>}
        {(offset>0||list.data?.more)&&<div className="flex justify-center gap-2">
          <Button variant="outline" disabled={!offset} onClick={()=>page(offset-12)}>Trước</Button>
          <Button variant="outline" disabled={!list.data?.more} onClick={()=>page(offset+12)}>Sau</Button>
        </div>}
      </>}
    </>}
    {editing&&(!id||deck)&&<Editor uid={uid} deck={deck} close={()=>edit(false)} saved={newId=>{edit(false);open(newId);void refresh()}}/>}
  </main>
}
