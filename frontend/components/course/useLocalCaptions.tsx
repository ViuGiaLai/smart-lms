'use client'

import { useEffect, useRef, useState } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import ExtensionSetup from './ExtensionSetup'
import { videoRequest } from './video-bridge'
import { mergeSample, readCaptionFile } from './local-captions'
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

  function reset() {
    version.current++
    setRows([])
    setNotice('')
    setLive(false)
    setMissing(false)
  }

  function sample(data: Awaited<ReturnType<typeof videoRequest>>) {
    const second = data.second
    const text = data.caption
    if (typeof second !== 'number' || typeof text !== 'string' || !text.trim()) return
    setLabel(data.provider === 'Dubbing' ? 'Dubbing' : 'CC trực tiếp')
    setRows(old => mergeSample(old, second, text))
  }

  const [connect, setConnect] = useState(false)

  function start(dubbing = false) {
    version.current++
    setConnect(dubbing)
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
    let action: 'lesson-cc' | 'read-track' | 'read-captions' = 'lesson-cc'
    let misses = 0
    let empty = 0
    async function poll() {
      if (cancelled()) return
      if (!document.hidden) {
        let data = await videoRequest(videoId, action)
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
          if (connect) openDubbing(true)
          setNotice('Chưa kết nối được tiện ích đọc phụ đề. Kiểm tra tiện ích rồi tải lại bài học.')
          return
        }
        if (data.ready) {
          misses = 0
          sample(data)
          if (data.caption) empty = 0
          else if (++empty === 12) {
            if (action !== 'lesson-cc') setMissing(true)
            setNotice(action !== 'lesson-cc'
              ? 'Bản cũ chỉ đọc chữ có sẵn. Cập nhật SmartTutor Khung hình 1.3.0 để tự lấy CC YouTube.'
              : 'Chưa nhận được CC YouTube. Hãy phát video hoặc mở SRT/VTT nếu video không có phụ đề.')
          } else if (empty === 1) setNotice('Đang chờ phụ đề từ video. Âm thanh và hiển thị trên video giữ nguyên.')
        } else if (data.error === 'not-ready') setNotice('Đang chờ trình phát sẵn sàng…')
      }
      if (!cancelled()) timer = setTimeout(poll, 450)
    }
    void poll()
    return () => { stopped = true; clearTimeout(timer); void videoRequest(videoId, 'release-cc') }
  }, [enabled, live, videoId, connect, openDubbing])

  const actions = <>
    <button type="button" className="rounded-lg border px-2 py-1.5 font-medium text-primary"
      onClick={live ? reset : missing ? () => connect ? openDubbing(true) : setSetup(true) : () => start()}
      title="Đọc phụ đề có sẵn, kể cả khi ẩn trên video. Chỉ dùng trong lần mở bài này.">
      {live ? 'Dừng đọc' : missing ? (connect ? 'Kết nối Dubbing' : 'Kết nối CC') : 'Đọc CC'}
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
    <Dialog open={setup} onOpenChange={setSetup}>
      <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
        <DialogTitle>Đọc phụ đề trong video</DialogTitle>
        <DialogDescription>
          Dùng tiện ích SmartTutor 1.3.0 hoặc bản Dubbing tích hợp mới. Nếu đã cài SmartTutor,
          thay tệp trong thư mục cũ, bấm tải lại tiện ích rồi tải lại bài học.
          Bạn cũng có thể xuất SRT từ trình sửa phụ đề Dubbing và chọn Mở SRT/VTT.
        </DialogDescription>
        <ExtensionSetup tool="frame" />
      </DialogContent>
    </Dialog>
  </>
  return { rows, live, start, notice, actions, label, reset }
}
