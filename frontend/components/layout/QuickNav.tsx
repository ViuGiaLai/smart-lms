'use client'

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import api from '@/lib/api'
import { BookOpen, Users, FileText, NotebookPen, Sparkles, CheckSquare, Search, User, Settings, Bell, CircleHelp } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useAuth } from '@/lib/auth-context'
import { getNavSections } from './DashboardSidebar'

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll('đ', 'd')
}

const hints: Record<string, string> = {
  '/review': 'ôn tập thư viện thẻ ghi nhớ bộ thẻ flashcards flashcard ôn bài',
  '/dashboard#ai-tutor': 'hỏi ai giải thích bài tóm tắt bài gia sư luyện tập',
  '/dashboard': 'hôm nay học gì ưu tiên hôm nay',
  '/my-courses': 'học tiếp học dở đã đăng ký',
  '/classes': 'điểm danh mã mời vào lớp tham gia lớp bảng điểm lớp phân công',
  '/calendar': 'lịch hôm nay thời khóa biểu buổi học',
  '/assignments': 'nộp bài tập hạn nộp bài chưa nộp',
  '/quizzes': 'thi làm bài thi kiểm tra',
  '/results': 'xem điểm bảng điểm kết quả thi',
  '/instructor/results': 'chấm bài tập bảng điểm kết quả thi',
  '/instructor-dashboard': 'chấm tự luận duyệt ghi danh',
  '/question-bank': 'soạn câu hỏi trắc nghiệm',
  '/account/settings': 'đổi mật khẩu phiên đăng nhập',
  '/help': 'hỗ trợ báo lỗi hướng dẫn bắt đầu sử dụng',
  '/admin-dashboard?tab=users': 'khóa tài khoản quản lý giảng viên học viên',
}

function relevance(label:string, href:string, query:string) {
  const term = normalize(query).replace(/[^a-z0-9]+/g,' ').trim()
  if (!term) return 1
  const name = normalize(label)
  if (name.includes(term)) return 100
  const keywords = normalize(hints[href] ?? '')
  if (keywords.includes(term)) return 80
  const words = term.split(' ').filter(word => !['toi','muon','can','hay','giup','cho','minh','di','den','o','dau','vui','long'].includes(word))
  const text = (name + ' ' + keywords).split(' ')
  return words.length && words.every(word => text.some(t => t.startsWith(word))) ? 50 : 0
}

const contentTypes = {
  source: ['Tự học', FileText],
  course: ['Khóa học', BookOpen],
  class: ['Lớp học', Users],
  lesson: ['Bài học', FileText],
  assignment: ['Bài tập', NotebookPen],
  quiz: ['Bài kiểm tra', CheckSquare],
} as const
type Match = {kind: keyof typeof contentTypes; label: string; context: string; href: string}

export function QuickNav({ role }: { role: string }) {
  const {user}=useAuth()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, select] = useState(0)
  const router = useRouter()
  const term = query.trim()
  const [debounced, setDebounced] = useState('')
  useEffect(() => {
    if (!open || term.length < 2) { setDebounced(''); return }
    const timer = window.setTimeout(() => setDebounced(term), 250)
    return () => window.clearTimeout(timer)
  }, [term, open])
  const ready = open && term.length >= 2 && debounced === term
  const content = useQuery({
    queryKey: ['quick-search', user?.id, role, debounced],
    enabled: ready && !!user?.id, retry: false, staleTime: 0, gcTime: 30000,
    queryFn: async ({signal}) => (await api.get<{data: Match[]}>('/api/v1/search',
      {params: {q: debounced}, signal})).data.data,
  })
  const pending = term.length >= 2 && (!ready || content.isLoading)
  useEffect(() => { if (open) select(0) }, [open, role])
  useEffect(() => {
    if (open) document.getElementById('nav-result-'+index)?.scrollIntoView({block:'nearest'})
  }, [open,index,query])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k' && !document.querySelector('[role="dialog"]')) {
        event.preventDefault()
        setQuery('')
        setOpen(true)
      }
    }
    document.addEventListener('keydown', shortcut)
    return () => document.removeEventListener('keydown', shortcut)
  }, [])
  const actions = [
    ...getNavSections(role).flatMap(group => group.items),
    ...(role === 'instructor' ? [
      {href:'/instructor/students',label:'Học viên của tôi',icon:User},
      {href:'/quiz/generate',label:'Tạo đề với AI',icon:Sparkles},
      {href:'/instructor/materials',label:'Học liệu theo bài',icon:FileText},
      {href:'/question-bank',label:'Ngân hàng câu hỏi',icon:BookOpen},
    ] : role === 'admin' ? [
      {href:'/admin-dashboard?tab=courses&state=in_review',label:'Khóa học chờ duyệt',icon:CheckSquare},
    ] : []),
    { href: '/account/profile', label: 'Thông tin cá nhân', icon: User },
    { href: '/account/settings', label: 'Cài đặt và bảo mật', icon: Settings },
    { href: '/account/notifications', label: 'Thông báo', icon: Bell },
    { href: '/help', label: 'Trợ giúp', icon: CircleHelp },
  ].map(item => ({...item, rank:relevance(item.label,item.href,query)}))
    .filter(item => item.rank > 0).sort((a,b) => b.rank-a.rank)
  const items = [
    ...actions.map(item => ({...item, detail: ''})),
    ...(ready && !content.isError ? content.data ?? [] : []).map(item => ({
      ...item, icon: contentTypes[item.kind][1],
      detail: contentTypes[item.kind][0] + ' · ' + item.context,
    })),
  ]
  const active = index < items.length ? index : 0
  return <>
    <button type="button" aria-label="Tìm kiếm" onClick={() => { setQuery(''); setOpen(true) }}
      className="flex h-10 md:h-9 min-w-0 items-center gap-2 rounded-full border bg-card px-3 text-[13px] text-muted-foreground transition hover:bg-accent hover:text-accent-foreground sm:w-72">
      <Search className="h-4 w-4 shrink-0" /><span className="hidden sm:inline">Tìm chức năng</span>
      <kbd className="ml-auto hidden rounded border bg-card px-1.5 py-0.5 text-xs sm:inline">Ctrl K</kbd>
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="gap-3">
        <DialogTitle>Tìm kiếm</DialogTitle>
        <DialogDescription>{role==='student'?'Tìm chức năng, tài liệu riêng, khóa học và bài tập.':'Tìm chức năng, khóa học, lớp và bài học.'} Dùng ↑ ↓ để chọn và Enter để mở.</DialogDescription>
        <input type="search" autoFocus maxLength={90} aria-label="Từ khóa tìm kiếm" role="combobox" aria-controls="nav-results" aria-expanded={open} aria-activedescendant={items.length ? "nav-result-"+active : undefined} placeholder={role==="student" ? "Ví dụ, tôi muốn nộp bài tập…" : role==="admin" ? "Ví dụ, duyệt khóa học…" : "Ví dụ, chấm tự luận…"} value={query}
          onChange={event => { setQuery(event.target.value); select(0) }}
          onKeyDown={event => {
            if (!event.nativeEvent.isComposing && items.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
              event.preventDefault()
              select((active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
            }
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && items.length) {
              event.preventDefault()
              setOpen(false)
              router.push(items[active].href)
            }
          }}
          className="h-11 w-full rounded-lg border px-3" />
        <div id="nav-results" role="listbox" className="max-h-[48dvh] overflow-auto" aria-label="Kết quả tìm kiếm">
          {items.map(({ href, label, detail, icon: Icon },i) => <Link key={href} id={'nav-result-'+i} role="option" aria-selected={active===i} href={href} onClick={() => setOpen(false)}
            className="flex items-center gap-3 rounded-lg px-3 py-3 aria-selected:bg-accent aria-selected:text-accent-foreground hover:bg-muted">
            <Icon className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words text-sm font-medium">{label}
              {detail && <span className="block truncate text-xs font-normal text-muted-foreground">{detail}</span>}
            </span>
          </Link>)}
        </div>
        <div role="status" className="text-sm text-muted-foreground empty:hidden">
          {pending ? 'Đang tìm nội dung…' : ready && content.isError ?
            <>Chưa tải được nội dung. <button type="button" className="underline" onClick={() => void content.refetch()}>Thử lại</button></>
            : !items.length ? term.length < 2 ? 'Nhập ít nhất 2 ký tự để tìm nội dung.' : 'Không tìm thấy kết quả phù hợp.' : null}
        </div>
      </DialogContent>
    </Dialog>
  </>
}
