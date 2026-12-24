'use client'

import { useEffect, useRef, useState } from 'react'
import styles from './FrameCapture.module.css'
import { Camera, Clock3, RefreshCw, Settings2, X } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { clock } from '@/components/course/video-study'
import ExtensionSetup from '@/components/course/ExtensionSetup'
import { videoRequest, type VideoFrame } from '@/components/course/video-bridge'

type Source = { id: string; user: string; pinned?: number; whole: boolean }

const VISUAL_FRAME_PATTERN =
  /(?:^|[^a-z0-9\u00c0-\u1ef9_])(màn hình|khung hình|hình ảnh|trong ảnh|trong hình|slide|trình chiếu|code|mã nguồn|sơ đồ|biểu đồ|đồ thị|bảng|công thức|dòng chữ|chữ trên|chữ gì|nút|icon|biểu tượng|góc trái|góc phải|bên trái|bên phải|phía trên|phía dưới|màu gì|hình vẽ|minh họa|đang chiếu|hiển thị|hiện trên|đang chỉ|đang vẽ|đang viết|đang gõ|nhìn thấy|quan sát|đây là gì|cái này là gì|cái gì đây|screenshot|screen|frame|diagram|chart|graph|table|what is this)(?:$|[^a-z0-9\u00c0-\u1ef9_])/i

/** Chỉ tự động đính kèm khung hình khi câu hỏi thực sự hỏi về nội dung hiển thị trên màn hình. */
export function needsVisualFrame(question: string): boolean {
  return VISUAL_FRAME_PATTERN.test((question || '').normalize('NFC').trim())
}

export function useFrameCapture(source?: Source) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState<boolean>()
  const [auto, setAuto] = useState(false)
  const [image, setImage] = useState<VideoFrame>()
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const seq = useRef(0)
  const pending = useRef<Promise<VideoFrame | undefined>>()
  const autoCaptured = useRef(false)
  const skipAutoOnce = useRef(false)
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
    autoCaptured.current = false
    skipAutoOnce.current = false
    setBusy(false)
    setImage(undefined)
    setNotice('')
  }
  function skipFrame() {
    clear()
    skipAutoOnce.current = true
  }
  useEffect(clear, [id, source?.whole, source?.pinned])
  function toggle(on: boolean) {
    setAuto(on)
    try {
      sessionStorage.setItem(key, on ? 'on' : 'off')
    } catch {}
    if (!on) clear()
  }
  function capture(isAuto = false) {
    if (!source || source.whole) return
    const ticket = ++seq.current
    autoCaptured.current = isAuto
    skipAutoOnce.current = false
    setBusy(true)
    setNotice('')
    setImage(undefined)
    const job = videoRequest(source.id, 'capture').then((result) => {
      if (ticket !== seq.current) return
      setBusy(false)
      pending.current = undefined
      if (!result.image || result.second === undefined) {
        autoCaptured.current = false
        setNotice(
          result.error === 'missing'
            ? 'Chưa kết nối tiện ích. Mở cài đặt rồi tải lại trang.'
            : 'Chưa chụp được. Phát video hoặc đợi hết quảng cáo rồi thử lại.',
        )
        return
      }
      if (source.pinned !== undefined && Math.abs(source.pinned - result.second) > 1) {
        autoCaptured.current = false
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
    if (auto && !skipAutoOnce.current && !image && !pending.current && !notice) void capture(true)
  }
  /** Cập nhật khung hình theo đúng mốc đang phát lúc gửi nếu câu hỏi cần xem ảnh hoặc người học chụp thủ công. */
  async function refreshForSend(
    currentSecond?: number,
    questionText = '',
  ): Promise<{ frame?: VideoFrame; aborted?: boolean }> {
    const isAutoOnly = autoCaptured.current || (!image && !pending.current)
    const shouldAttachAuto = needsVisualFrame(questionText)
    if (isAutoOnly && !shouldAttachAuto) {
      if (pending.current || image) clear()
      return {}
    }
    if (pending.current) {
      const awaited = await pending.current
      if (!awaited) return { aborted: true }
      if (
        auto &&
        autoCaptured.current &&
        source &&
        !source.whole &&
        source.pinned === undefined &&
        currentSecond !== undefined &&
        Math.abs(currentSecond - awaited.second) > 2
      ) {
        const refreshed = await capture(true)
        return refreshed ? { frame: refreshed } : { aborted: true }
      }
      return { frame: awaited }
    }
    if (!source || source.whole) return {}
    if (skipAutoOnce.current && !image) return {}
    if (
      auto &&
      shouldAttachAuto &&
      source.pinned === undefined &&
      (!image || (autoCaptured.current && currentSecond !== undefined && Math.abs(currentSecond - image.second) > 2))
    ) {
      const refreshed = await capture(true)
      return refreshed ? { frame: refreshed } : { aborted: true }
    }
    return { frame: image }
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
              Tự chụp khung hình khi câu hỏi cần xem màn hình (slide, code, sơ đồ…)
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
                void capture(false)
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
              onClick={() => void capture(false)}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-primary"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              title="Bỏ ảnh"
              aria-label="Bỏ ảnh"
              onClick={skipFrame}
              className="grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-destructive"
            >
              <X size={16} />
            </button>
          </>
        ) : notice ? (
          <span role="status">
            {notice}{' '}
            <button type="button" className="font-semibold text-primary" onClick={() => void capture(false)}>
              Thử lại
            </button>{' '}
            <button type="button" onClick={skipFrame}>
              Hỏi không kèm ảnh
            </button>
          </span>
        ) : auto ? (
          <button type="button" className="text-primary" onClick={() => void capture(false)}>
            Chụp ngay
          </button>
        ) : (
          <span className="text-muted-foreground">Đính kèm ảnh video để hỏi AI</span>
        )}
      </div>
      {settings}
    </>
  )
  return { controls, image, busy, clear, startDraft, refreshForSend, auto: auto && source && !source.whole, notice }
}
