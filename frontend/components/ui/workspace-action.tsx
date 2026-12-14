'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Dialog, DialogContent, DialogTitle } from './dialog'

export function EditorDialog({ title, children, busy = false, close }: {
  title: string; children: ReactNode; busy?: boolean; close: () => void
}) {
  return <Dialog open onOpenChange={open => { if (!open && !busy) close() }}>
    <DialogContent aria-describedby={undefined} aria-busy={busy}
      className="max-w-2xl grid-cols-[minmax(0,1fr)]"
      onInteractOutside={event => event.preventDefault()}
      onEscapeKeyDown={event => { if (busy) event.preventDefault() }}>
      <DialogTitle className="pr-8">{title}</DialogTitle>
      {children}
    </DialogContent>
  </Dialog>
}

// For mounted inline panels, move only as far as needed to reveal the controls.
export function Reveal({ children, className, focus = false }: {
  children: ReactNode; className?: string; focus?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const panel = ref.current
      if (!panel) return
      if (focus) panel.querySelector<HTMLElement>('input:not(:disabled),textarea:not(:disabled),select:not(:disabled)')?.focus({ preventScroll: true })
      panel.scrollIntoView({ block: panel.offsetHeight > window.innerHeight - 150 ? 'start' : 'nearest' })
    })
    return () => cancelAnimationFrame(frame)
  }, [focus])
  return <div ref={ref} className={className} style={{ scrollMarginTop: '8rem', scrollMarginBottom: '1rem' }}>{children}</div>
}

export function ActionFeedback({ message, error = false }: { message: string; error?: boolean }) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    setVisible(true)
    if (error) return
    const timer = setTimeout(() => setVisible(false), 4500)
    return () => clearTimeout(timer)
  }, [message, error])
  if (!visible || !message) return null
  return <div role={error ? 'alert' : 'status'}
    className="fixed bottom-4 right-4 z-40 flex max-w-[min(26rem,calc(100vw-2rem))] items-center gap-3 rounded-xl border bg-card py-2 pl-4 pr-2 text-sm shadow-lg">
    <span className={error ? 'text-destructive' : 'text-foreground'}>{message}</span>
    <button type="button" className="rounded-md p-2 hover:bg-muted" aria-label="Đóng thông báo" onClick={() => setVisible(false)}><X size={16}/></button>
  </div>
}

export function showResults(id: string) {
  const list = document.getElementById(id)
  if (list) {
    list.focus({ preventScroll: true })
    list.scrollIntoView({ block: 'start' })
  }
}
