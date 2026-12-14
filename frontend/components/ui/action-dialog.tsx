'use client'

import { useEffect, useState } from 'react'
import { usePathname } from 'next/navigation'
import { create } from 'zustand'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { Button } from './button'
import { Textarea } from './textarea'

type Kind = 'confirm' | 'reason' | 'notice'
type Request = { kind: Kind; message: string; resolve: (answer: string | null) => void }
const useRequest = create<{ current: Request | null }>(() => ({ current: null }))

function close(answer: string | null) {
  const { current } = useRequest.getState()
  useRequest.setState({ current: null })
  current?.resolve(answer)
}

function ask(kind: Kind, message: string) {
  return new Promise<string | null>(resolve => {
    if (useRequest.getState().current) return resolve(null)
    useRequest.setState({ current: { kind, message: String(message), resolve } })
  })
}

export const confirmAction = async (message: string) => (await ask('confirm', message)) !== null
export const requestReason = (message: string) => ask('reason', message)
export const showNotice = (message: string) => ask('notice', message)

export function ActionDialog() {
  const current = useRequest(state => state.current)
  const pathname = usePathname()
  useEffect(() => () => close(null), [pathname])
  return current ? <RequestForm request={current} /> : null
}

function RequestForm({ request: { kind, message } }: { request: Request }) {
  const [answer, setAnswer] = useState('')
  return (
    <Dialog open onOpenChange={open => { if (!open) close(null) }}>
      <DialogContent className="max-w-[440px]">
        <DialogTitle className="pr-7 text-lg">
          {kind === 'notice' ? 'Thông báo' : kind === 'reason' ? 'Nhập lý do' : 'Xác nhận thao tác'}
        </DialogTitle>
        <DialogDescription className="whitespace-pre-line break-words text-sm leading-6">{message}</DialogDescription>
        <form className="space-y-4" onSubmit={event => {
          event.preventDefault()
          if (kind !== 'reason' || answer.trim()) close(answer.trim())
        }}>
          {kind === 'reason' && <Textarea autoFocus required aria-label="Lý do" value={answer}
            onChange={event => setAnswer(event.target.value)} />}
          <div className="flex justify-end gap-2">
            {kind !== 'notice' && <Button type="button" variant="outline" onClick={() => close(null)}>Hủy</Button>}
            <Button type="submit" disabled={kind === 'reason' && !answer.trim()}>
              {kind === 'notice' ? 'Đóng' : 'Xác nhận'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
