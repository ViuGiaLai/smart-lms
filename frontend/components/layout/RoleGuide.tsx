'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowUpRight, CircleHelp } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useAuth } from '@/lib/auth-context'

type Step = [label: string, action: string, href: string]
type Guide = { title: string; paths: { label: string; steps: Step[] }[] }

const guides: Record<string, Guide> = {
 student: { title: 'Học viên', paths: [
   {label:'Học theo bài',steps:[
    ['Tìm khóa học','Ghi danh hoặc gửi yêu cầu cho giảng viên.','/courses'],
    ['Học tiếp','Mở bài đang học và hỏi Gia sư AI ngay bên cạnh bài giảng.','/my-courses'],
    ['Làm bài','Kiểm tra mức độ hiểu bài.','/quizzes'],
    ['Sửa câu sai','Mở bài làm đã chấm để luyện lại và hỏi AI.','/results']]},
   {label:'Học theo lớp',steps:[['Vào lớp','Dùng mã mời của giảng viên.','/classes'],['Xem lịch','Theo dõi buổi học và hạn nộp.','/calendar'],['Nộp bài','Gửi bài và xem nhận xét.','/assignments']]}]},
 instructor:{title:'Giảng viên',paths:[{label:'Tổ chức đào tạo',steps:[
    ['Soạn khóa học','Thêm bài giảng, học liệu và câu hỏi trước khi gửi duyệt.','/courses/create'],
    ['Mời học viên','Tạo lớp, chia sẻ mã mời và xếp lịch.','/classes'],
    ['Đánh giá','Chấm bài và gửi nhận xét.','/instructor/results'],
    ['Theo dõi','Xem các nội dung học viên cần củng cố.','/instructor/analytics']]}]},
 admin:{title:'Quản trị viên',paths:[{label:'Vận hành',steps:[
    ['Phân quyền','Quản lý tài khoản học viên và giảng viên.','/admin-dashboard?tab=users'],
    ['Duyệt khóa học','Xem nội dung trước khi xuất bản.','/admin-dashboard?tab=courses'],
    ['Giám sát','Kiểm tra tình trạng dịch vụ Gia sư AI.','/admin-dashboard?tab=ai']]}]}
}

function Paths({guide, close}: {guide:Guide; close?:()=>void}) {
  const [index, choose] = useState(0)
  return <div className="min-w-0 space-y-3">
    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chọn mục tiêu">
      {guide.paths.map(({label}, i)=><button type="button" key={label} aria-pressed={i===index}
        onClick={()=>choose(i)}
        className="min-h-9 rounded-full border border-transparent bg-muted px-3 text-[13px] font-medium hover:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground">
        {label}
      </button>)}
    </div>
    <ol className="divide-y" aria-label={guide.paths[index].label}>
      {guide.paths[index].steps.map(([title,description,href],i)=><li key={title}>
        <Link href={href} onClick={close} className="group flex items-start gap-3 rounded-lg px-1 py-3 hover:bg-accent/50">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-bold text-primary">{i+1}</span>
          <span className="min-w-0 flex-1 text-sm">
            <span className="font-semibold group-hover:text-primary">{title}</span>
            <span className="mt-1 block leading-5 text-muted-foreground">{description}</span>
          </span>
          <ArrowUpRight className="mt-1 shrink-0 text-primary" size={16} aria-hidden/>
        </Link>
      </li>)}
    </ol>
  </div>
}

export function GuidePanel(){
  const {user}=useAuth()
  if(!user?.role)return null
  const guide=guides[user.role]
  if(!guide)return null
  return <section className="space-y-3 rounded-2xl border bg-card p-4 sm:p-5">
    <h2 className="font-semibold">Hướng dẫn dành cho {guide.title.toLowerCase()}</h2>
    <Paths key={user.role} guide={guide}/>
  </section>
}

export function RoleGuide({role}:{role:string}){
  const [open, setOpen]=useState(false)
  const guide=guides[role]
  if(!guide)return null
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <button type="button" aria-label="Hướng dẫn" title="Hướng dẫn theo vai trò" className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-2 text-[13px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground">
        <CircleHelp size={18}/><span className="hidden md:inline">Hướng dẫn</span>
      </button>
    </DialogTrigger>
    <DialogContent className="max-w-xl grid-cols-[minmax(0,1fr)]">
      <div className="pr-6">
        <DialogTitle>Bạn muốn làm gì?</DialogTitle>
        <DialogDescription className="mt-1">{guide.title} · Chọn một bước để mở chức năng tương ứng.</DialogDescription>
      </div>
      <Paths key={role} guide={guide} close={()=>setOpen(false)}/>
      <Link href="/help#support" className="w-fit text-sm font-medium text-primary hover:underline" onClick={()=>setOpen(false)}>
        {role==='admin'?'Mở yêu cầu hỗ trợ':'Gặp khó khăn? Gửi yêu cầu hỗ trợ'}
      </Link>
    </DialogContent>
  </Dialog>
}
