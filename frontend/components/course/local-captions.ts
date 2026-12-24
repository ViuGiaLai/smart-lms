import { captions, type Cue } from './video-study'

export function readCaptionFile(text: string, duration: number) {
  const rows = captions(text.replace(/^\uFEFF/, ''))
  if (!rows.length || rows.length > 12000 || rows.some(row =>
    row.end === undefined || row.start < 0 || row.end > 86400 ||
    (duration > 0 && (row.start >= duration || row.end > duration + 2))))
    throw new Error('Phụ đề thiếu mốc thời gian hoặc dài hơn video. Hãy chọn đúng tệp SRT/VTT.')
  return rows
}

// Merge a full list of cues read from an active TextTrack (e.g. YouTube Dubbing VTTCues).
export function mergeTrackCues(incoming: Array<{ start: number; end?: number; text: string }>): Cue[] {
  const cleaned: Cue[] = []
  for (const raw of incoming) {
    if (!raw || typeof raw.text !== 'string') continue
    const text = raw.text.replace(/\s+/g, ' ').trim().slice(0, 500)
    const start = Math.floor(Number(raw.start))
    const rawEnd = raw.end !== undefined ? Math.ceil(Number(raw.end)) : start + 1
    if (!text || !Number.isFinite(start) || start < 0 || start > 86400) continue
    const end = Number.isFinite(rawEnd) && rawEnd >= start ? Math.min(86400, Math.max(start + 1, rawEnd)) : start + 1
    const prev = cleaned[cleaned.length - 1]
    if (prev && prev.start === start && prev.text === text) {
      prev.end = Math.max(prev.end ?? start + 1, end)
      continue
    }
    cleaned.push({ start, end, text })
  }
  return cleaned.sort((a, b) => a.start - b.start).slice(0, 12000)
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
