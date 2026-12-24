'use client'

import { useEffect, useState } from 'react'
import { AudioLines, LoaderCircle } from 'lucide-react'
import { invokeDubbing } from './lesson-language'
import { videoRequest } from './video-bridge'

type Props = { videoId: string; ready: boolean; onUnavailable: () => void }

async function controls(videoId: string) {
  const [direct, frame] = await Promise.all([videoRequest(videoId, 'status'), videoRequest(videoId, 'ping')])
  if (direct.dubbing) return { action: 'switch' as const, state: direct.state || 'idle' }
  if (frame.dubbing) return { action: 'toggle-dubbing' as const, state: frame.state || 'legacy' }
  return { action: null, state: direct.state || frame.state || (direct.error ? 'missing' : 'waiting') }
}

export default function DubbingSwitch({ videoId, ready, onUnavailable }: Props) {
  const [state, setState] = useState('waiting')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    let live = true
    if (!ready || busy) return
    let timer: ReturnType<typeof setTimeout>
    async function check(step = 0) {
      const next = await controls(videoId)
      if (!live) return
      setState(next.state)
      if (next.action || next.state !== 'missing' || step < 6) timer = setTimeout(() => check(step + 1), next.action ? 1600 : 1100)
    }
    void check()
    return () => { live = false; clearTimeout(timer) }
  }, [videoId, ready, busy])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 5500)
    return () => clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    setSlow(false)
    if (state !== 'preparing') return
    const timeout = setTimeout(() => setSlow(true), 12000)
    return () => clearTimeout(timeout)
  }, [state])

  const enabled = state === 'on'
  const waiting = busy || (state === 'preparing' && !slow)
  const unknown = ['legacy', 'missing', 'waiting'].includes(state)
  const label = waiting ? 'Đang xử lý…' : slow && state === 'preparing' ? 'Kiểm tra Dubbing' : unknown ? 'Bật / tắt dịch và lồng tiếng' :
    enabled ? 'Tắt dịch / lồng tiếng' : 'Bật dịch / lồng tiếng'

  async function toggle({ currentTarget }: React.MouseEvent<HTMLButtonElement>) {
    if (busy) return
    setBusy(true)
    setNotice('')
    try {
      // With the Store build the sidebar is the only control exposed to this page.
      // Use it directly on a trusted user gesture when the iframe has no bridge.
      if (unknown && invokeDubbing('start-dubbing')) {
        // Chrome acknowledges this command inside the iframe. Avoid a double click
        // cancelling the first request while it loads.
        await new Promise(resolve => setTimeout(resolve, 800))
        return
      }
      const control = await controls(videoId)
      if (!currentTarget.isConnected) return
      if (control.state === 'preparing') {
        if (slow) setNotice('Dubbing vẫn đang chuẩn bị. Kiểm tra đăng nhập và ngôn ngữ trong Cài đặt Dubbing.')
        return
      }
      if (!control.action) {
        if (invokeDubbing('start-dubbing')) return
        if (control.state !== 'missing') setNotice('Chưa kết nối được. Bấm biểu tượng Dubbing trên thanh điều khiển video.')
        else onUnavailable()
        return
      }
      // Send exactly one command, even with both extensions installed.
      const result = await videoRequest(videoId, control.action)
      if (!result.clicked) setNotice('Chưa nhận phản hồi từ Dubbing. Kiểm tra video trước khi bấm lại.')
      else {
        const next = await controls(videoId)
        setState(next.state)
        if (next.state === 'idle' && control.state !== 'on') setNotice('Nếu Dubbing yêu cầu đăng nhập, hãy đăng nhập rồi bật lại.')
      }
    } finally {
      setBusy(false)
    }
  }

  return <>
    <button type="button" aria-label={label} aria-pressed={unknown ? undefined : enabled}
      disabled={!ready || waiting} onClick={toggle} aria-busy={waiting}
      className="language-tools" data-active={enabled}>
      {waiting ? <LoaderCircle size={17} aria-hidden="true" className="animate-spin"/> : <AudioLines size={18} aria-hidden="true"/>}
    </button>
    {notice && <span role="status" className="absolute bottom-12 right-2 rounded-lg bg-slate-900 p-2 text-xs text-white">{notice}</span>}
  </>
}
