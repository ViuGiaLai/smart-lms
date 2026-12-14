'use client'

import { useEffect, useState } from 'react'
import { Search, User, Settings, Bell, CircleHelp } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { getNavSections } from './DashboardSidebar'

function normalize(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replaceAll('đ', 'd')
}

export function QuickNav({ role }: { role: string }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const router = useRouter()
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
  const items = [
    ...getNavSections(role).flatMap(group => group.items),
    { href: '/account/profile', label: 'Thông tin cá nhân', icon: User },
    { href: '/account/settings', label: 'Cài đặt và bảo mật', icon: Settings },
    { href: '/account/notifications', label: 'Thông báo', icon: Bell },
    { href: '/help', label: 'Trợ giúp', icon: CircleHelp },
  ].filter(item => normalize(item.label).includes(normalize(query.trim())))
  return <>
    <button type="button" aria-label="Tìm chức năng" onClick={() => { setQuery(''); setOpen(true) }}
      className="flex h-10 md:h-9 min-w-0 items-center gap-2 rounded-lg bg-muted px-3 text-sm text-muted-foreground transition hover:bg-accent hover:text-accent-foreground sm:w-64">
      <Search className="h-4 w-4 shrink-0" /><span className="hidden sm:inline">Tìm chức năng</span>
      <kbd className="ml-auto hidden rounded border bg-card px-1.5 py-0.5 text-xs sm:inline">Ctrl K</kbd>
    </button>
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="gap-3">
        <DialogTitle>Tìm chức năng</DialogTitle>
        <DialogDescription>Nhập tên menu hoặc nhấn Enter để mở kết quả đầu tiên.</DialogDescription>
        <input type="search" autoFocus aria-label="Tên chức năng" placeholder="Tìm theo tên menu…" value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing && items.length) {
              event.preventDefault()
              setOpen(false)
              router.push(items[0].href)
            }
          }}
          className="h-11 w-full rounded-lg border px-3" />
        <nav className="max-h-[48dvh] overflow-auto" aria-label="Kết quả tìm chức năng">
          {items.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={() => setOpen(false)}
            className="flex items-center gap-3 rounded-lg px-3 py-3 first:bg-accent first:text-accent-foreground hover:bg-muted">
            <Icon className="h-4 w-4" />{label}
          </Link>)}
          {!items.length && <p className="p-3 text-muted-foreground" role="status">Không tìm thấy chức năng phù hợp.</p>}
        </nav>
      </DialogContent>
    </Dialog>
  </>
}
