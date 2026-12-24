'use client'

import { useState } from 'react'
import { Check, Copy, Download, FileArchive, Folder, ArrowRight, ChevronLeft, MousePointer2, LoaderCircle } from 'lucide-react'
import api from '@/lib/api'
import Image from 'next/image'

export default function ExtensionSetup({ tool, update = false }: { tool: 'frame' | 'dubbing'; update?: boolean }) {
  const [step, setStep] = useState(0)
  const [downloading, setDownloading] = useState(false)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  const dubbing = tool === 'dubbing'
  const folder = dubbing ? 'youtube-dubbing-4.8.1' : 'smart-tutor-frame'
  const address = 'chrome://extensions/'
  async function download() {
    setError('')
    setDownloading(true)
    try {
      const response = await api.get('/api/v1/ai-tutor/extensions/' + tool, {
        responseType: 'blob',
        timeout: 90000,
      })
      if (response.data.type !== 'application/zip') throw Error()
      const link = document.createElement('a')
      link.download = folder + '.zip'
      link.href = URL.createObjectURL(response.data)
      document.body.appendChild(link)
      link.click()
      link.remove()
      setTimeout(() => URL.revokeObjectURL(link.href), 30000)
    } catch {
      setError('Chưa tải được gói tiện ích. Vui lòng thử lại hoặc liên hệ quản trị viên.')
    } finally {
      setDownloading(false)
    }
  }
  const steps = [
    ['Giải nén', 'Tải ZIP, nhấp phải vào tệp và chọn Extract All… (Giải nén tất cả).'],
    ['Mở Chrome', 'Chép địa chỉ bên dưới, dán vào thanh địa chỉ của tab mới rồi nhấn Enter.'],
    ['Bật chế độ', 'Bật Developer mode (Chế độ dành cho nhà phát triển) ở góc trên bên phải.'],
    ['Chọn thư mục', update ? 'Với bản ZIP, thay nội dung thư mục Dubbing cũ rồi bấm ⟳ trên thẻ tiện ích. Với bản Store, hãy tắt bản cũ trước khi chọn Load unpacked cho thư mục mới.' : 'Bấm Load unpacked (Tải tiện ích đã giải nén), chọn thư mục đã giải nén rồi bấm Select Folder.'],
  ]
  async function copy() {
    try {
      await navigator.clipboard.writeText(address)
      setCopied(true)
      setError('')
    } catch { setError('Chọn địa chỉ rồi nhấn Ctrl+C để sao chép.') }
  }
  return (
    <section className="space-y-3 text-sm leading-relaxed">
      <nav aria-label="Hướng dẫn cài tiện ích Chrome" className="grid grid-cols-4 gap-1.5">
        {steps.map(([label], index) => (
          <button type="button" key={label} aria-current={step === index ? 'step' : undefined}
            onClick={() => setStep(index)}
            className="flex items-center justify-center gap-1.5 rounded-xl border bg-muted/40 px-1 py-2 text-xs font-medium aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:text-primary">
            <span className={'grid size-5 place-items-center rounded-full text-white '+['bg-indigo-600','bg-sky-600','bg-amber-600','bg-emerald-600'][index]}>{index+1}</span>
            {label}
          </button>
        ))}
      </nav>
      <p aria-live="polite" className="min-h-11">{steps[step][1]}</p>
      <div className="relative grid min-h-[175px] content-center overflow-hidden rounded-2xl border bg-gradient-to-br from-indigo-100 via-sky-50 to-teal-100 p-4 text-slate-800" aria-hidden="true">
        {step === 0 ? (
          <div className="mx-auto w-full max-w-[460px] rounded-xl bg-white p-3 shadow-md">
            <div className="mb-2 text-xs text-slate-500">Downloads</div>
            <div className="flex items-center gap-2 rounded-lg bg-sky-100 px-3 py-2 font-medium"><FileArchive size={20} className="text-amber-600"/>{folder}.zip</div>
            <div className="relative -mt-1 ml-auto mr-6 flex w-fit items-center gap-2 rounded-lg border-2 border-violet-500 bg-white px-5 py-2 font-semibold shadow-lg"><Folder size={17} className="fill-amber-300 text-amber-500"/> Extract All… <MousePointer2 className="absolute -bottom-3 -right-3 fill-violet-600 text-white" size={27}/></div>
          </div>
        ) : step === 3 ? (
          <div className="mx-auto w-full max-w-[490px] rounded-xl bg-white p-3 shadow-md">
            <div className="mb-2 text-xs text-slate-500">Select the extension directory</div>
            <div className="flex items-center gap-2 rounded-lg border border-sky-500 bg-sky-100 p-2 font-medium"><Folder className="fill-amber-300 text-amber-500" size={20}/>{folder}</div>
            {/* <div className="mt-2 flex items-center justify-between"><span className="pl-3 text-xs text-slate-600">↳ manifest.json</span><span className="rounded-md bg-blue-600 px-4 py-1 text-white">Select Folder</span></div> */}
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-xl border bg-white shadow-md">
            <div className="bg-slate-200 px-3 py-2"><div className="rounded-full bg-white px-4 py-1 font-mono text-xs">{address}</div></div>
            <div className="relative">
              <Image src={'/extension-guide/chrome-'+(step === 1 ? 'before' : 'after')+'.png'} unoptimized width={944} height={220} alt=""/>
              {step === 2 && <><i className="absolute right-[0.4%] top-[3%] h-[19%] w-[16.5%] rounded-full border-2 border-orange-500"/><i className="absolute left-[1.6%] top-[26%] h-[25%] w-[15%] rounded-full border-2 border-emerald-500"/></>}
            </div>
          </div>
        )}
      </div>
      {step === 0 && <div className="space-y-2">
        <button type="button" disabled={downloading} onClick={download}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-3 py-2.5 font-semibold text-white">
          {downloading ? <LoaderCircle className="animate-spin" size={16} /> : <Download size={16} />}
          {downloading ? 'Đang tải…' : dubbing ? (update ? 'Tải bản kết nối SmartTutor · ZIP' : 'Tải YouTube Dubbing 4.8.1 · ZIP') : 'Tải SmartTutor Khung hình · ZIP'}
        </button>
        <p className="text-xs text-muted-foreground">{dubbing ? 'Bản 4.8.1 có thêm nút kết nối SmartTutor. Dubbing yêu cầu quyền trên tất cả trang web và có thể yêu cầu đăng nhập riêng.' : 'Chỉ chụp phần video YouTube khi bạn yêu cầu hoặc bật tự chụp trong Gia sư AI.'}</p>
      </div>}
      {step === 1 && <div className="flex items-center justify-between rounded-xl border bg-muted px-3 py-2">
        <code className="select-all">{address}</code>
        <button type="button" onClick={copy} className="inline-flex items-center gap-1.5 font-semibold text-primary">
          {copied ? <Check size={15}/> : <Copy size={15}/>}{copied ? 'Đã chép' : 'Sao chép'}
        </button>
      </div>}
      {step === 2 && <p className="rounded-xl bg-amber-500/10 p-3">Khi công tắc đã bật, chọn <b>Load unpacked</b> ở bên trái.</p>}
      {step === 3 && <p className="rounded-xl bg-emerald-500/10 p-3">Quay lại bài học và nhấn <b>F5</b>. {dubbing ? 'Chọn Cài đặt Dubbing → Save Settings, sau đó bấm Bật dịch / lồng tiếng.' : 'Mở Khung hình trong Gia sư AI để bật tự chụp.'}</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <div className="flex items-center justify-between">
        <button type="button" disabled={!step} className="flex items-center gap-1 rounded-lg px-2 py-2 disabled:invisible" onClick={() => setStep(step - 1)}><ChevronLeft size={16}/>Trước</button>
        <span className="text-xs text-muted-foreground">Bước {step + 1} / 4</span>
        {step < 3 ? <button type="button" className="flex items-center gap-1 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground" onClick={() => setStep(step + 1)}>Tiếp theo <ArrowRight size={16}/></button> :
        <button type="button" className="rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground" onClick={() => location.reload()}>Tải lại bài học</button>}
      </div>
    </section>
  )
}
