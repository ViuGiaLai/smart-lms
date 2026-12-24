'use client'

import { useEffect, useRef, useState } from 'react'
import styles from './FrameCapture.module.css'
import { Camera, Clock3, RefreshCw, Settings2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { clock } from '@/components/course/video-study'
import ExtensionSetup from '@/components/course/ExtensionSetup'
import { videoRequest, type VideoFrame } from '@/components/course/video-bridge'

type Source = { id: string; user: string; pinned?: number; whole: boolean }
export function useFrameCapture(source?: Source) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState<boolean>()
  const [auto, setAuto] = useState(false)
  const [image, setImage] = useState<VideoFrame>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const pending = useRef<Promise<VideoFrame | undefined>>()
  const key = 'smart-lms:capture:' + source?.user
  const id = source?.id
  useEffect(() => {
    if (!id) return
    try {
      setAuto(sessionStorage.getItem(key) === 'on')
    } catch {}
    const counter = seq
    return () => {
      counter.current++
    }
  }, [id, key])
  useEffect(() => {
    if (!open || !id) return
    let closed = false
    setReady(undefined)
    videoRequest(id, 'ping').then((reply) => {
      if (!closed) setReady(!!reply.ready)
    })
    return () => {
      closed = true
    }
  }, [id, open])

  function clear() {
    seq.current++
    pending.current = undefined
    setBusy(false)
    setImage(undefined)
    setNotice('')
  }
  useEffect(clear, [id, source?.whole, source?.pinned])
  function toggle(on: boolean) {
    setAuto(on)
    try {
      sessionStorage.setItem(key, on ? 'on' : 'off')
    } catch {}
    if (!on) clear()
  }
  function capture() {
    if (!source || source.whole) return
    const ticket = ++seq.current
    setBusy(true)
    setNotice('')
    setImage(undefined)
    const job = videoRequest(source.id, 'capture').then((result) => {
      if (ticket !== seq.current) return
      setBusy(false)
      pending.current = undefined
      if (!result.image || result.second === undefined) {
        setNotice(
          result.error === 'missing'
            ? 'Chưa kết nối tiện ích. Mở cài đặt rồi tải lại trang.'
            : 'Chưa chụp được. Phát video hoặc đợi hết quảng cáo rồi thử lại.',
        )
        return
      }
      if (source.pinned !== undefined && Math.abs(source.pinned - result.second) > 1) {
        setNotice('Video đã lệch mốc ghim. Hãy tua về ' + clock(source.pinned) + ' để chụp lại.')
        return
      }
      const frame = { image: result.image, second: result.second, videoId: source.id }
      setImage(frame)
      return frame
    })
    pending.current = job
    return job
  }
  function startDraft() {
    if (auto && !image && !pending.current && !notice) void capture()
  }
  const settings = (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className={ready ? "max-w-[520px]" : "max-w-[680px] gap-3"}>
        <DialogTitle className="flex items-center gap-2">
          <Camera size={20} />
          Hỏi bằng khung hình
        </DialogTitle>
        <DialogDescription>
          Chụp riêng hình trong video khi bắt đầu nhập. Chỉ khi gửi câu hỏi, ảnh mới được chuyển tới Gemini cùng
          lời giảng. SmartTutor tự xóa ảnh sau 24 giờ. Câu hỏi và kết quả phân tích vẫn được lưu trong lịch sử.
        </DialogDescription>
        {ready === undefined ? (
          <p role="status">Đang kiểm tra tiện ích…</p>
        ) : ready ? (
          <>
            {image ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.image}
                  alt={'Ảnh video tại ' + clock(image.second)}
                  className="w-full rounded-xl"
                />
              </>
            ) : (
              <p className="rounded-xl bg-muted p-3 text-sm font-semibold text-primary">
                Đã kết nối SmartTutor Khung hình
              </p>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={auto} onChange={(e) => toggle(e.target.checked)} />
              Tự chụp khi soạn mỗi câu hỏi trong tab này
            </label>
            {auto && (
              <button className="rounded-xl border p-2 text-sm" onClick={() => setOpen(false)}>
                Tiếp tục soạn câu hỏi
              </button>
            )}
            <button
              className="rounded-xl bg-primary p-3 font-semibold text-primary-foreground"
              onClick={() => {
                setOpen(false)
                void capture()
              }}
            >
              Chụp đoạn đang xem
            </button>
          </>
        ) : (
          <ExtensionSetup tool="frame" />
        )}
        {!ready && auto && (
          <button className="text-sm text-primary" onClick={() => toggle(false)}>
            Tắt tự chụp
          </button>
        )}
      </DialogContent>
    </Dialog>
  )

  const controls = source && !source.whole && (
    <>
      <div className={`${styles.bar} mb-2 flex min-w-0 items-center gap-1.5 text-xs`}>
        <button
          type="button"
          aria-label="Cài đặt khung hình"
          title={auto ? 'Cài đặt khung hình · Tự chụp đang bật' : 'Cài đặt khung hình'}
          onClick={() => setOpen(true)}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-primary/10 px-2 font-semibold text-primary hover:bg-primary/20"
        >
          <Camera size={15} />
          <span className={image ? styles.label : undefined}>{auto ? 'Tự chụp' : 'Khung hình'}</span>
          <Settings2 size={13} />
        </button>
        {busy ? (
          <span role="status">Đang chụp…</span>
        ) : image ? (
          <>
            <button
              type="button"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-border pl-0.5 pr-2 font-semibold tabular-nums hover:border-primary"
              aria-label="Xem ảnh đính kèm"
              onClick={() => setOpen(true)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.image}
                alt="Khung hình đính kèm"
                className={`${styles.thumb} h-6 w-11 rounded-md bg-black object-contain`}
              />
              {clock(image.second)}
            </button>
            <span
              title="Ảnh tự xóa sau 24 giờ kể từ khi gửi. Hội thoại vẫn được lưu."
              className="mr-auto inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-muted-foreground"
            >
              <Clock3 size={13} aria-hidden />
              <span className={styles.retention}>Lưu</span> 24h
            </span>
            <button
              type="button"
              title="Chụp lại"
              aria-label="Chụp lại"
              onClick={capture}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-primary"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              title="Bỏ ảnh"
              aria-label="Bỏ ảnh"
              onClick={clear}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"
            >
              <X size={16} />
            </button>
          </>
        ) : notice ? (
          <span role="status">
            {notice}{' '}
            <button type="button" className="font-semibold text-primary" onClick={capture}>
              Thử lại
            </button>{' '}
            <button type="button" onClick={clear}>
              Hỏi không kèm ảnh
            </button>
          </span>
        ) : auto ? (
          <button type="button" className="text-primary" onClick={capture}>
            Chụp ngay
          </button>
        ) : (
          <span className="text-muted-foreground">Đính kèm ảnh video để hỏi AI</span>
        )}
      </div>
      {settings}
    </>
  )
  return { controls, image, busy, clear, startDraft, auto: auto && source && !source.whole, notice }
}
