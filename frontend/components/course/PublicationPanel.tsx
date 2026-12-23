'use client'

import { useState } from 'react'
import { ArrowRight, CheckCircle2, ClipboardList, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'

export type Issue = {
  target: 'title' | 'description' | 'categoryId' | 'levelId' | 'rules' | 'newLesson' | 'lesson' | 'materials'
  message: string
  lessonId?: string
}
export type ReviewAction = 'send' | 'withdraw' | 'return' | 'approve' | 'restore'

type Props = {
  status: string
  reviewRequired: boolean
  note: string
  issues: Issue[]
  admin: boolean
  busy: boolean
  checking: boolean
  composing: boolean
  refresh: () => void
  resolve: (item: Issue) => void
  decide: (action: ReviewAction) => void
}

export function PublicationPanel({ status, reviewRequired, note, issues, admin, busy, checking, composing, refresh, resolve, decide }: Props) {
  const [expanded, expand] = useState(false)
  if (status === 'published') return null
  const reviewing = status === 'in_review'
  const archived = status === 'archived'
  const blocked = checking || busy || composing || issues.length > 0
  const title = archived ? 'Khóa học đang lưu trữ'
    : reviewing ? admin ? 'Kiểm duyệt nội dung' : 'Đã gửi quản trị viên duyệt'
    : note ? 'Cần chỉnh sửa theo góp ý'
    : issues.length ? 'Cần hoàn thiện ' + issues.length + ' mục'
    : reviewRequired ? 'Đủ điều kiện gửi duyệt' : 'Đủ điều kiện xuất bản'
  const summary = archived ? 'Đưa về bản nháp để tiếp tục biên soạn.'
    : reviewing ? admin ? 'Xem trước bài giảng trước khi quyết định. Khi trả lại, hãy nêu rõ phần cần sửa.' : 'Nội dung đang được khóa. Bạn có thể rút yêu cầu để chỉnh sửa.'
    : composing ? 'Hãy lưu hoặc đóng bài đang soạn trước khi tiếp tục.'
    : note ? admin ? 'Đã trả lại bản nháp cho giảng viên phụ trách.' : 'Hãy kiểm tra lại phần được góp ý trước khi gửi duyệt lại.'
    : reviewRequired && admin ? 'Giảng viên phụ trách sẽ gửi yêu cầu khi hoàn tất nội dung.'
    : reviewRequired ? 'Học viên chỉ thấy khóa học sau khi quản trị viên duyệt.' : 'Hãy xem trước nội dung và kiểm tra điều kiện ghi danh.'
  const Icon = issues.length || reviewing || archived || note ? ClipboardList : CheckCircle2
  return <section aria-label="Kiểm tra xuất bản" className="rounded-xl border bg-card p-4 shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-1 basis-72 gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Icon size={19}/></span>
        <div aria-live="polite">
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{summary}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!archived && <Button size="sm" variant="ghost" disabled={busy || checking} onClick={refresh} aria-label="Kiểm tra lại" title="Kiểm tra lại">
          <RefreshCw className={checking ? 'animate-spin' : ''} size={16}/>
        </Button>}
        {archived ? <Button disabled={busy || checking || composing} size="sm" onClick={() => decide('restore')}>Đưa về bản nháp</Button>
        : reviewing ? admin ? <>
          <Button size="sm" variant="outline" disabled={busy || checking} onClick={() => decide('return')}>Yêu cầu chỉnh sửa</Button>
          <Button size="sm" disabled={blocked} onClick={() => decide('approve')}>Duyệt và xuất bản</Button>
        </> : <Button size="sm" variant="outline" disabled={busy || checking} onClick={() => decide('withdraw')}>Rút yêu cầu duyệt</Button>
        : (!reviewRequired || !admin) && <Button size="sm" disabled={blocked} onClick={() => decide('send')}>{reviewRequired ? note ? 'Gửi duyệt lại' : 'Gửi duyệt' : 'Xuất bản khóa học'}</Button>}
      </div>
    </div>
    {note && <div className="mt-3 whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm"><strong className="mb-1 block">Góp ý của quản trị viên</strong>{note}
      {!admin && !archived && <a href="#lessons" className="mt-2 block w-fit font-medium text-primary hover:underline">Đến danh sách bài giảng →</a>}</div>}
    {!archived && issues.length > 0 && <ul className="mt-3 divide-y border-t text-sm">
      {issues.slice(0, expanded ? undefined : 3).map(item =>
        <li key={item.target + (item.lessonId || '')} className="flex flex-wrap items-center justify-between gap-2 pt-2 [&:not(:last-child)]:pb-2">
          <span className="min-w-0 flex-1 basis-52 break-words">{item.message}</span>
          {!reviewing && <Button size="sm" variant="outline" disabled={busy} onClick={() => resolve(item)}>
            {item.target === 'rules' ? 'Chọn bài bắt buộc' : item.target === 'newLesson' ? 'Thêm bài học' : item.target === 'materials' ? 'Xem học liệu' : item.target === 'lesson' ? 'Sửa bài học' : 'Bổ sung thông tin'} <ArrowRight size={14}/>
          </Button>}
        </li>)}
    </ul>}
    {!archived && issues.length > 3 && <button type="button" className="mt-2 text-sm font-medium text-primary" onClick={() => expand(!expanded)} aria-expanded={expanded}>
      {expanded ? 'Thu gọn' : 'Xem thêm ' + (issues.length - 3) + ' mục'}
    </button>}
  </section>
}
