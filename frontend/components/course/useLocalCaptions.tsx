'use client'

import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import ExtensionSetup from './ExtensionSetup'
import { videoRequest } from './video-bridge'
import { mergeSample, mergeTrackCues, readCaptionFile } from './local-captions'
import type { Cue } from './video-study'

export function useLocalCaptions(videoId: string, duration: number, enabled: boolean, openDubbing: (open: boolean) => void) {
  const [rows, setRows] = useState<Cue[]>([])
  const [live, setLive] = useState(false)
  const [label, setLabel] = useState('')
  const [notice, setNotice] = useState('')
  const [setup, setSetup] = useState(false)
  const [missing, setMissing] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const version = useRef(0)
  const trackDigest = useRef('')

  function reset() {
    version.current++
    trackDigest.current = ''
    setRows([])
    setNotice('')
    setLive(false)
    setMissing(false)
  }

  function sample(data: Awaited<ReturnType<typeof videoRequest>>) {
    const providerLabel = data.provider === 'Dubbing' ? 'Dubbing' : 'CC trực tiếp'
    if (Array.isArray(data.cues) && data.cues.length > 0) {
      const last = data.cues[data.cues.length - 1]
      const digest = `${providerLabel}:${data.cues.length}:${data.cues[0]?.start}:${last?.start}:${last?.text}`
      if (digest !== trackDigest.current) {
        const merged = mergeTrackCues(data.cues)
        if (merged.length) {
          trackDigest.current = digest
          setLabel(providerLabel)
          setRows(merged)
          return true
        }
      }
      return trackDigest.current.length > 0
    }
    const second = data.second
    const text = data.caption
    if (typeof second !== 'number' || typeof text !== 'string' || !text.trim()) return false
    setLabel(providerLabel)
    setRows(old => mergeSample(old, second, text))
    return false
  }

  const [translated, setTranslated] = useState(false)
  const [update, setUpdate] = useState(false)

  function start(dubbing = false) {
    version.current++
    trackDigest.current = ''
    setRows([])
    setTranslated(dubbing)
    setMissing(false)
    setLive(true)
    setNotice(dubbing ? 'Đang tìm phụ đề video…' : 'Đang kết nối CC…')
  }

  useEffect(() => {
    if (!enabled || !live) return
    const request = version.current
    let stopped = false
    let timer: ReturnType<typeof setTimeout>
    const cancelled = () => stopped || request !== version.current
    let action: 'native-cc' | 'lesson-cc' | 'read-track' | 'read-captions' = translated ? 'read-track' : 'native-cc'
    let connected = false
    let attempts = 0
    let misses = 0
    let empty = 0
    async function poll() {
      if (cancelled()) return
      let hasFullTrack = false
      if (!document.hidden) {
        if (translated && !connected) {
          const result = await videoRequest(videoId, 'subtitle-only')
          if (cancelled()) return
          if (result.error === 'missing') {
            setLive(false)
            const status = await videoRequest(videoId, 'status')
            if (request !== version.current) return
            if (typeof status.dubbing === 'boolean') setUpdate(true)
            else openDubbing(true)
            setNotice('Cần bản YouTube Dubbing của LMS có chế độ chỉ lấy phụ đề.')
            return
          }
          if (!result.ready) {
            if (++attempts < 10) { timer = setTimeout(poll, 550); return }
            setLive(false)
            setNotice('Chưa kết nối được Dubbing. Phát video rồi thử lại.')
            return
          }
          connected = true
          setNotice('Đang chờ bản dịch từ Dubbing…')
        }
        let data = await videoRequest(videoId, action)
        if (action === 'native-cc' && data.error === 'missing' && !cancelled()) {
          action = 'lesson-cc'
          data = await videoRequest(videoId, action)
        }
        if (action === 'lesson-cc' && data.error === 'missing' && !cancelled()) {
          data = await videoRequest(videoId, 'read-track')
          if (!data.error || data.error === 'not-ready') action = 'read-track'
          else if (data.error === 'missing' && !cancelled()) {
            data = await videoRequest(videoId, 'read-captions')
            if (data.ready) action = 'read-captions'
          }
        }
        if (cancelled()) return
        if (data.error === 'missing' && ++misses >= 2) {
          setLive(false)
          setMissing(true)
          if (translated) openDubbing(true)
          else setSetup(true)
          setNotice(translated ? 'Chưa kết nối được Dubbing. Cài hoặc cập nhật tiện ích rồi thử lại.' : 'Cần SmartTutor Khung hình để đọc CC trực tiếp. Cài hoặc cập nhật tiện ích rồi thử lại.')
          return
        }
        if (data.ready) {
          misses = 0
          const hasCaptions = (Array.isArray(data.cues) && data.cues.length > 0) || Boolean(data.caption)
          if (hasCaptions && translated === (data.provider === 'Dubbing')) {
            hasFullTrack = sample(data)
            empty = 0
          } else if (++empty === 12) {
            if (translated) setNotice('Chưa nhận được bản dịch. Kiểm tra đăng nhập Dubbing hoặc thử CC gốc.')
            else if (action !== 'native-cc') {
              setMissing(true)
              setNotice('Cập nhật tiện ích để đọc CC trên trình phát YouTube mới.')
            } else if (data.state === 'unavailable') setNotice('YouTube báo CC chưa khả dụng. Thử Phụ đề Dubbing hoặc mở SRT/VTT.')
            else if (data.state === 'paused') setNotice('Phát video để đọc CC theo thời gian.')
            else setNotice('Chưa nhận được CC. Bạn có thể thử Phụ đề Dubbing hoặc mở SRT/VTT.')
          }
        } else if (data.error === 'not-ready') setNotice('Đang chờ trình phát sẵn sàng…')
      }
      if (!cancelled()) timer = setTimeout(poll, hasFullTrack ? 1500 : 450)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer); void videoRequest(videoId, translated ? 'end-subtitles' : 'release-cc') }
  }, [enabled, live, videoId, translated, openDubbing])

  const actions = <>
    <button type="button" className="rounded-lg border px-2 py-1.5 font-medium text-primary"
      onClick={() => live && !translated ? reset() : start(false)}
      title="Lấy CC gốc của YouTube và hiện bên dưới video.">
      {live && !translated ? 'Dừng CC' : 'CC trực tiếp'}
    </button>
    <button type="button" className="rounded-lg border px-2 py-1.5 font-medium text-primary"
      onClick={() => live && translated ? reset() : start(true)}
      title="Lấy phụ đề dịch từ Dubbing. Giữ tiếng gốc, không bật lồng tiếng.">
      {live && translated ? 'Dừng Dubbing' : 'Phụ đề Dubbing'}
    </button>
    <button type="button" className="rounded-lg border px-2 py-1.5 font-medium text-primary"
      title="Chọn tệp xuất từ Dubbing hoặc phụ đề của giảng viên. Chỉ dùng trong phiên học."
      onClick={() => file.current?.click()}>Mở SRT/VTT</button>
    {live && missing && <button type="button" className="text-primary" onClick={() => setSetup(true)}>Cập nhật</button>}
    <input hidden type="file" ref={file} accept=".srt,.vtt" onChange={async event => {
      const selected = event.target.files?.[0]
      event.target.value = ''
      if (!selected) return
      reset()
      const request = version.current
      try {
        if (selected.size > 2 * 1024 * 1024 || !/\.(srt|vtt)$/i.test(selected.name))
          throw new Error('Chọn tệp SRT/VTT tối đa 2 MB.')
        const cues = readCaptionFile(await selected.text(), duration)
        if (request !== version.current) return
        setLabel('Tệp cá nhân')
        setRows(cues)
      } catch (e) {
        if (request === version.current) setNotice(e instanceof Error ? e.message : 'Không đọc được tệp.')
      }
    }}/>
    <Dialog open={update} onOpenChange={setUpdate}>
      <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
        <DialogTitle>Cập nhật YouTube Dubbing</DialogTitle>
        <DialogDescription>Bản này hỗ trợ lấy phụ đề riêng, không bật giọng đọc.</DialogDescription>
        <ExtensionSetup tool="dubbing" update />
      </DialogContent>
    </Dialog>
    <Dialog open={setup} onOpenChange={setSetup}>
      <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
        <DialogTitle>Đọc phụ đề trong video</DialogTitle>
        <DialogDescription>
          Dùng SmartTutor Khung hình 1.3.1 cho CC gốc hoặc bản Dubbing tích hợp mới cho phụ đề dịch. Nếu đã cài SmartTutor,
          thay tệp trong thư mục cũ, bấm tải lại tiện ích rồi tải lại bài học.
          Bạn cũng có thể xuất SRT từ trình sửa phụ đề Dubbing và chọn Mở SRT/VTT.
        </DialogDescription>
        <ExtensionSetup tool="frame" />
      </DialogContent>
    </Dialog>
  </>
  return { rows, live, start, notice, actions, label, reset }
}
