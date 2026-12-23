'use client'

import { useState, type ReactNode } from 'react'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'

export function FilterWorkspace({ filters, children, title = 'Tìm kiếm và lọc' }: {
  filters: ReactNode
  children: ReactNode
  title?: string
}) {
  const [expanded, setExpanded] = useState(false)
  return (
    <div className="min-w-0 space-y-4">
      <aside className="studio-panel min-w-0 rounded-2xl border bg-card p-3 sm:p-4">
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
          className="flex min-h-8 w-full items-center gap-2 text-left font-semibold md:hidden">
          <SlidersHorizontal className="h-4 w-4 text-primary" />{title}
          <ChevronDown className={cn('ml-auto h-4 w-4 transition', expanded && 'rotate-180')} />
        </button>
        <div className={cn('mt-3 grid min-w-0 gap-3 md:mt-0 md:grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] md:items-end [&>*]:min-w-0 [&_select]:max-w-full [&_input]:w-full', !expanded && 'hidden md:grid')}>
          {filters}
        </div>
      </aside>
      <section className="min-w-0 space-y-4">{children}</section>
    </div>
  )
}
