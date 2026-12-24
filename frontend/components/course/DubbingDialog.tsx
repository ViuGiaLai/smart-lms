'use client'

import { useEffect, useState } from 'react'
import { AudioLines, LoaderCircle, RefreshCw } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { dubbingPresent, dubbingState, dubbingButton, invokeDubbing } from './lesson-language'
import { videoRequest } from './video-bridge'
import ExtensionSetup from './ExtensionSetup'

type Props = { videoId: string; open: boolean; onOpenChange: (open: boolean) => void }

export default function DubbingDialog({ videoId, open, onOpenChange }: Props) {
  const [state, setState] = useState<ReturnType<typeof dubbingState> | 'checking'>('checking')
  const [retry, setRetry] = useState(0)
  const [update, setUpdate] = useState(false)
  const [retryFailed, setRetryFailed] = useState(false)
  useEffect(() => {
    if (!open) { setRetryFailed(false); setUpdate(false); setState('checking'); setRetry(0); return }
    let live = true
    let timer: ReturnType<typeof setTimeout>
    if (!retry) setState('checking')
    const installed = dubbingPresent()
    async function detect(attempt = 0) {
      const [found, bridge, direct] = await Promise.all([installed, videoRequest(videoId, 'ping'), videoRequest(videoId, 'status')])
      if (!live) return
      const next = dubbingState(found || typeof direct.dubbing === 'boolean' || !!dubbingButton('open-settings'), !!bridge.dubbing || !!direct.dubbing)
      if (next !== 'unknown' || attempt > 0) setState(next)
      if (next !== 'connected' && attempt < 4) timer = setTimeout(() => detect(attempt + 1), 900)
    }
    void detect()
    const refresh = () => setRetry(n => n + 1)
    window.addEventListener('focus', refresh)
    return () => { live = false; clearTimeout(timer); window.removeEventListener('focus', refresh) }
  }, [open, videoId, retry])

  const ready = state === 'connected' || state === 'installed'
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={ready && !update ? 'max-w-[610px] gap-4' : 'max-w-[680px] gap-3'}>
        <div className="flex items-center gap-3 pr-6">
          <div className="rounded-2xl bg-gradient-to-br from-indigo-500 to-purple-600 p-3 text-white">
            <AudioLines size={23} />
          </div>
          <div>
            <DialogTitle>YouTube Dubbing</DialogTitle>
            <DialogDescription className="mt-1">Dịch phụ đề và lồng tiếng ngay trong video bài học.</DialogDescription>
          </div>
        </div>
        {state === 'checking' ? (
          <p role="status" className="flex items-center gap-2 text-sm"><LoaderCircle size={16} className="animate-spin" /> Đang kiểm tra tiện ích…</p>
        ) : update ? (
          <>
            <ExtensionSetup tool="dubbing" update />
            <button className="text-sm text-primary" onClick={() => setUpdate(false)}>Quay lại</button>
          </>
        ) : ready ? (
          <>
            <p className="text-sm leading-relaxed">Chrome chưa kết nối được với Dubbing trên trang này. Tải lại bài học rồi thử lại. Bạn cũng có thể mở Dubbing trên thanh tiện ích Chrome.</p>
            <div className="flex items-center justify-between gap-3">
              <button type="button" onClick={() => setUpdate(true)} className="text-sm text-primary">Xem cách kết nối thủ công</button>
              <button type="button" onClick={() => {
                if (invokeDubbing('open-settings')) onOpenChange(false)
                else setRetryFailed(true)
              }} className="rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground">{retryFailed ? 'Thử mở lại' : 'Thử mở cài đặt'}</button>
            </div>
            {retryFailed && <p role="alert" className="text-sm text-muted-foreground">Chưa mở được popup. Hãy kiểm tra quyền truy cập trang của Dubbing trong Chrome.</p>}
          </>
        ) : (
          <>
            <ExtensionSetup tool="dubbing" />
            <button type="button" className="mx-auto inline-flex items-center gap-2 text-sm text-primary" onClick={() => { setState('checking'); setRetry(n => n + 1) }}><RefreshCw size={14}/>Đã có tiện ích? Kiểm tra lại</button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
