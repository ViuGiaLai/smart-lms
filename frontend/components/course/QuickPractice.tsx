'use client'

import { useState } from 'react'
import { ArrowRight, Check, Lightbulb, RotateCcw, X, Zap } from 'lucide-react'
import Link from 'next/link'

// A self-contained warm-up. No course answers, API tokens or recorded grades.
const prompts = [
  {
    topic: 'Python', query: 'Python', question: 'Đoạn mã này in ra số nào?',
    code: 'print(len([2, 4, 4, 8]))', choices: ['3', '4', '18'], correct: 1,
    hint: 'Hai số 4 nằm ở hai vị trí khác nhau.',
    why: 'len đếm số phần tử trong danh sách. Hai số 4 vẫn được tính riêng nên kết quả là 4.',
  },
  {
    topic: 'Dữ liệu', query: 'SQL', question: 'Điều kiện nào chọn sinh viên đạt từ 8 điểm trở lên?',
    code: 'SELECT * FROM sinh_vien WHERE …', choices: ['diem >= 8', 'diem > 8', 'diem < 8'], correct: 0,
    hint: 'Hãy tìm toán tử bao gồm cả dấu bằng.',
    why: 'Dấu >= lấy mọi giá trị từ 8 trở lên, kể cả 8. Dấu > sẽ bỏ qua trường hợp bằng 8.',
  },
  {
    topic: 'Trí tuệ nhân tạo', query: 'AI', question: 'Mô hình có dự đoán tốt trên dữ liệu mới không?',
    code: 'Chọn cách kiểm tra phù hợp nhất.', choices: ['Học lâu hơn', 'Thử lại dữ liệu cũ', 'Dùng tập kiểm tra riêng'], correct: 2,
    hint: 'Ghi nhớ đáp án cũ khác với xử lý tình huống mới.',
    why: 'Đánh giá trên tập kiểm tra chưa dùng để huấn luyện hay chọn mô hình giúp đo khả năng xử lý dữ liệu mới.',
  },
]

export function QuickPractice() {
  const [round, setRound] = useState(prompts)
  const [answers, setAnswers] = useState<number[]>([])
  const [index, setIndex] = useState(0)
  const [hint, setHint] = useState(false)
  const item = round[index]
  const answer = answers[index]
  const missed = round.filter((q, i) => answers[i] !== q.correct)
  function restart() {
    setRound(missed.length ? missed : prompts)
    setAnswers([])
    setIndex(0)
    setHint(false)
  }
  return <section aria-label="Thử sức nhanh" className="relative w-full self-center rounded-[24px] border border-[#89e9c9]/25 bg-[#102624]/95 p-4 text-[#f5fffa] shadow-2xl sm:p-6">
    <div className="flex items-center justify-between gap-3 text-xs font-semibold">
      <span className="flex items-center gap-2 text-[#9ff5ce]"><Zap size={16} fill="currentColor"/> Thử sức nhanh</span>
      <span className="flex items-center gap-2 font-normal text-[#cbdfd8]">
        {item ? (index+1)+' / '+round.length : 'Hoàn tất'}
        {round.map((q,i)=><span key={q.topic} className={'h-1.5 w-5 rounded-full transition-colors '+(answers[i]!==undefined ? (answers[i]===q.correct?'bg-[#73eabb]':'bg-[#f5bc84]') : i===index?'bg-white':'bg-white/15')}/>)}
      </span>
    </div>
    {item ? <div key={item.topic} className="soft-enter">
      <div aria-live="polite" aria-atomic="true">
        <h2 className="mb-3 mt-5 text-base font-semibold leading-snug sm:text-lg">{item.question}</h2>
        <div className="rounded-xl bg-[#091a19] px-3 py-3 text-sm text-[#aff8dd]">
          <span className="mb-1 block text-xs font-medium text-[#9fbdb4]">{item.topic}</span>
          <code className="break-words">{item.code}</code>
        </div>
      </div>
      <div className="my-3 flex flex-wrap gap-2">{item.choices.map((choice,i)=>{
        const right = answer!==undefined && item.correct===i
        const wrong = answer===i && !right
        return <button type="button" key={choice} disabled={answer!==undefined} onClick={()=>setAnswers([...answers,i])}
          className={'flex min-h-11 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-xl border px-3 py-2 text-sm font-medium transition-colors '+(right?'border-[#88efc6] bg-[#88efc6] text-[#09291f]':wrong?'border-orange-300 bg-orange-300/10 text-orange-200':'border-white/20 bg-white/5 enabled:hover:border-[#91e7c9] enabled:hover:bg-white/10')}>
          {right?<Check size={15}/>:wrong?<X size={15}/>:null}{choice}</button>
      })}</div>
      <div role="status" className="text-[13px] leading-5 text-[#d4e6df]">
        {answer!==undefined ? <p className="soft-enter"><strong className={answer===item.correct?'text-[#89e9c9]':'text-orange-200'}>{answer===item.correct?'Chính xác! ':'Chưa đúng. '}</strong>{item.why}</p> :
          hint ? <p className="soft-enter">{item.hint}</p> : null}
      </div>
      <div className="mt-2 flex min-h-10 items-center justify-between gap-2 text-xs font-medium">
        {answer===undefined ? <button type="button" aria-expanded={hint} className="flex min-h-10 items-center gap-1.5 text-[#fbd493] hover:underline" onClick={()=>setHint(!hint)}><Lightbulb size={16}/>{hint?'Ẩn gợi ý':'Gợi ý cho tôi'}</button> :
          <button type="button" onClick={()=>{setIndex(index+1);setHint(false)}} className="flex min-h-10 items-center gap-2 rounded-xl bg-[#92f2cd] px-4 text-[#09291f] hover:bg-[#b1ffe0]">{index+1===round.length?'Xem kết quả':'Câu tiếp theo'}<ArrowRight size={15}/></button>}
        <span className="text-[#aec9c1]">Không tính điểm</span>
      </div>
    </div> : <div className="soft-enter flex min-h-56 flex-col justify-center gap-4">
      <h2 role="status" className="text-2xl font-bold">Bạn trả lời đúng {round.length-missed.length}/{round.length} câu.</h2>
      <p className="text-sm leading-6 text-[#cce6db]">{missed.length?'Ôn lại '+missed.map(q=>q.topic).join(', ')+' rồi thử sức lần nữa nhé.':'Bạn đã hoàn thành lượt luyện tập. Chọn một khóa học để đi sâu hơn.'}</p>
      <div className="flex flex-wrap items-center gap-4 text-sm font-semibold">
        <button type="button" onClick={restart} className="flex min-h-11 items-center gap-2 rounded-xl bg-[#92f2cd] px-3 text-[#09291f]"><RotateCcw size={15}/>{missed.length?'Luyện lại câu sai':'Làm lại'}</button>
        <Link href={missed.length?'/courses?search='+missed[0].query:'/courses'} className="inline-flex items-center gap-1 hover:underline">{missed.length?'Tìm khóa '+missed[0].query:'Chọn khóa học'}<ArrowRight size={15}/></Link>
      </div>
    </div>}
  </section>
}
