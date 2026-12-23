'use client'

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import api from '@/lib/api'
import { Button } from '@/components/ui/button'
import { apiMessage, fieldClass } from '@/components/account/AcademicSelect'

export type Pair = {question:string; answer:string}
export type DeckInfo = {
  id:number; title:string; subject:string; author:string; mine:boolean; saved:boolean
  version:number; visibility:'private'|'lesson'|'class'; due:number; size:number; audience?:string
}
export type Deck = DeckInfo & {cards:Pair[]; target?:number; later:number[]; lessonId?:number; courseId?:number}
export const base='/api/v1/card-sets'
const modes={flip:'Lật thẻ',choice:'Trắc nghiệm',write:'Viết đáp án',match:'Ghép cặp'}
type Mode=keyof typeof modes
function shuffle<T>(values:T[]) {
  const copy=values.slice()
  for(let i=copy.length-1;i>0;i--){
    const j=Math.floor(Math.random()*(i+1))
    ;[copy[i],copy[j]]=[copy[j],copy[i]]
  }
  return copy
}
const norm=(s:string)=>s.trim().replace(/\s+/g,' ').toLocaleLowerCase('vi').normalize('NFC')

export function CardPractice({deck,due}:{deck:Deck;due:boolean}) {
  const [mode,change]=useState<Mode>('flip')
  const [round,restart]=useState(0)
  return <div className="space-y-4">
    <div className="flex flex-wrap gap-1 rounded-xl bg-muted p-1">
      {Object.entries(modes).map(([key,label])=><button key={key} aria-pressed={key===mode}
        className="grow rounded-lg px-3 py-2 font-medium aria-pressed:bg-card aria-pressed:text-primary aria-pressed:shadow-sm"
        onClick={()=>change(key as Mode)}>{label}</button>)}
    </div>
    <Session key={mode+round} deck={deck} mode={mode} due={due} restart={()=>restart(round+1)}/>
  </div>
}

function Session({deck,mode,due,restart}:{deck:Deck;mode:Mode;due:boolean;restart:()=>void}){
  const client=useQueryClient()
  const [order]=useState(()=>deck.cards.map((_,i)=>i).filter(i=>!due||!deck.later.includes(i)))
  const [step,advance]=useState(0)
  const [score,count]=useState(0)
  const [shown,flip]=useState(false)
  const [input,type]=useState('')
  const [response,answer]=useState('')
  const [schedule,note]=useState('')
  const [picked,pick]=useState<number>()
  const [done,mark]=useState<number[]>([])
  const [mistake,warn]=useState(false)
  const [mixed]=useState(()=>order.map((_,i)=>i%5===0?shuffle(order.slice(i,i+5)):[]).flat())
  const [options]=useState(()=>order.map(i=>shuffle([deck.cards[i].answer,...shuffle(
    Array.from(new Set(deck.cards.map(p=>p.answer))).filter(a=>norm(a)!==norm(deck.cards[i].answer))).slice(0,3)])))
  const pos=order[step]
  const card=deck.cards[pos]
  const path=base+'/'+deck.id
  const explain=useMutation({mutationFn:async()=> (await api.post(path+'/explain',
    {position:pos,version:deck.version,response})).data.explanation as string})
  function next(correct:boolean) {
    if(correct) count(n=>n+1)
    advance(n=>n+1);flip(false);answer('');type('');explain.reset()
  }
  const rate=useMutation({
    mutationFn:async(remembered:boolean)=>(await api.post(path+'/review',{position:pos,version:deck.version,remembered})).data,
    onSuccess:(result,remembered)=>{
      note('Lần ôn tiếp theo · '+new Date(result.dueAt).toLocaleString('vi-VN'))
      next(remembered)
      void client.invalidateQueries({queryKey:['card-sets']})
    }
  })
  const start=Math.floor(step/5)*5
  const finished=step>=order.length
  const correct=card && norm(response)===norm(card.answer)
  return <section className="space-y-4">
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      <span>{finished?'Hoàn thành':('Thẻ '+(step+1)+' / '+order.length)}</span>
      <span>{mode==='flip'?'Đã nhớ':'Đúng'} · {score}</span>
    </div>
    <div className="h-1.5 rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:(100*step/(order.length||1))+'%'}}/></div>
    {finished?<div className="rounded-2xl border bg-card p-8 text-center">
      <h3 className="mb-4 text-xl font-semibold">{order.length?'Bạn đã ôn hết lượt này':'Chưa có thẻ đến hạn'}</h3>
      <Button onClick={restart}>Ôn lại</Button>
    </div>:mode==='match'?<>
      <p>Chọn câu hỏi bên trái rồi chọn đáp án tương ứng bên phải.</p>
      <div className="grid grid-cols-2 gap-3">{[order,mixed].map((list,col)=><div key={col} className="space-y-2">
        {list.slice(start,start+5).map(i=><button key={i} disabled={done.includes(i)||!!col&&picked===undefined}
          aria-pressed={!col&&picked===i} className="block min-h-16 w-full rounded-xl border bg-card p-3 text-left aria-pressed:border-primary aria-pressed:text-primary disabled:opacity-50"
          onClick={()=>{
            if(!col){pick(i);return}
            if(picked===undefined)return
            if(deck.cards[picked].answer!==deck.cards[i].answer){warn(true);return}
            const other=order.slice(start,start+5).find(k=>!done.includes(k)&&deck.cards[k].answer===deck.cards[i].answer)
            const right=mixed.slice(start,start+5).find(k=>!done.includes(k)&&deck.cards[k].answer===deck.cards[picked].answer)
            if(other!==undefined && right!==undefined){
              mark([...done,picked]); pick(undefined); next(!mistake); warn(false)
            }
          }}>{col?deck.cards[i].answer:deck.cards[i].question}</button>)}
      </div>)}</div>
      {mistake&&<p role="status">Chưa khớp, hãy chọn lại.</p>}
    </>:<>
      <div className="flex min-h-52 flex-col items-center justify-center gap-5 rounded-2xl border bg-card p-6 text-center shadow-sm">
        <h3 className="whitespace-pre-wrap text-lg font-semibold">{card.question}</h3>
        {(shown||response)&&<p className="whitespace-pre-wrap rounded-xl bg-primary/5 p-4 text-base">{card.answer}</p>}
        {mode==='flip'&&!shown&&<Button onClick={()=>flip(true)}>Xem đáp án</Button>}
      </div>
      {mode==='flip'&&shown&&<div className="flex justify-center gap-3">
        {[false,true].map(value=><Button key={String(value)} disabled={rate.isPending} variant={value?'default':'outline'}
          onClick={()=> (deck.mine||deck.saved)&&!deck.later.includes(pos)?rate.mutate(value):next(value)}>
          {value?'Đã nhớ':'Cần ôn lại'}</Button>)}
      </div>}
      {!response&&mode==='choice'&&<div className="grid gap-2 sm:grid-cols-2">{options[step].map(o=>
        <button key={o} className="rounded-xl border bg-card p-4 text-left hover:border-primary" onClick={()=>answer(o)}>{o}</button>)}</div>}
      {!response&&mode==='write'&&<form className="flex gap-2" onSubmit={e=>{e.preventDefault();answer(input.trim())}}>
        <input required maxLength={2000} aria-label="Đáp án của bạn" className={fieldClass} value={input} onChange={e=>type(e.target.value)} placeholder="Nhập đáp án"/>
        <Button disabled={!input.trim()}>Kiểm tra</Button></form>}
      {response&&<div className="space-y-3">
        <p role="status">{correct?'Chính xác':'Chưa trùng đáp án mẫu'} · Bạn trả lời “{response}”</p>
        {!correct&&<Button variant="outline" disabled={explain.isPending} onClick={()=>explain.mutate()}><Sparkles size={16}/>{explain.isPending?'Đang giải thích…':'Nhờ AI giải thích'}</Button>}
        {explain.data&&<p className="whitespace-pre-wrap rounded-xl bg-muted p-4">{explain.data}</p>}
        {explain.isError&&<p role="alert">{apiMessage(explain.error)}</p>}
        <Button className="block" onClick={()=>next(correct)}>Tiếp tục</Button>
      </div>}
    </>}
    {mode==='flip'&&<p className="text-center text-xs text-muted-foreground">{schedule||((deck.mine||deck.saved)?'Đánh giá thẻ đến hạn để cập nhật lịch ôn cá nhân.':'Lưu bộ thẻ để bật lịch ôn cá nhân.')}</p>}
    {rate.isError&&<p role="alert">{apiMessage(rate.error)}</p>}
  </section>
}
