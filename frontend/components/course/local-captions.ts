import { captions, type Cue } from './video-study'

export function readCaptionFile(text: string, duration: number) {
  const rows = captions(text.replace(/^\uFEFF/, ''))
  if (!rows.length || rows.length > 12000 || rows.some(row =>
    row.end === undefined || row.start < 0 || row.end > 86400 ||
    (duration > 0 && (row.start >= duration || row.end > duration + 2))))
    throw new Error('Phụ đề thiếu mốc thời gian hoặc dài hơn video. Hãy chọn đúng tệp SRT/VTT.')
  return rows
}

// A live sample describes only the observed instant, never an unwatched gap.
export function mergeSample(rows: Cue[], second: number, text: string): Cue[] {
  if (!Number.isInteger(second) || second < 0 || second > 86400 || !text.trim()) return rows
  const sample = { start: second, end: second + 1, text: text.trim().slice(0, 500) }
  const next = rows.findIndex(r => r.start > second)
  const i = (next < 0 ? rows.length : next) - 1
  const prev = rows[i]
  if (prev && second <= (prev.end ?? prev.start)) {
    if (prev.text === sample.text) {
      if (second < (prev.end ?? prev.start)) return rows
      return rows.map((r,j) => j === i ? { ...r, end: second + 1 } : r)
    }
    if (prev.start === second) return rows.map((r,j) => j === i ? sample : r)
  }
  return [...rows.slice(0,i+1), sample, ...rows.slice(i+1)].slice(-6000)
}
