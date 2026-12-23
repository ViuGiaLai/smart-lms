export type Cue = { start: number; end?: number; text: string }
export type Question = {
  question: string
  options: string[]
  correct: number
  hint: string
  explanation: string
}
export type Checkpoint = Question & { topic?: string; start: number; end: number; retry?: Question | null }
export type ReviewData = {
  summary: string
  key_points: string[]
  flashcards: { question: string; answer: string; topic?: string }[]
  keywords?: string[]
  checkpoints?: Checkpoint[]
}
export type Practice = {
  question: string
  answer: string
  topic?: string
  check?: Checkpoint
  start?: number
  end?: number
}
export function clock(seconds: number) {
  const n = Math.max(0, Math.floor(seconds))
  const pad = (x: number) => String(x).padStart(2, '0')
  return (n >= 3600 ? pad(Math.floor(n / 3600)) + ':' : '') + pad(Math.floor(n / 60) % 60) + ':' + pad(n % 60)
}

const seconds = (value: string) => value.split(':').reduce((n, part) => n * 60 + Number(part), 0)

export function captions(source = ''): Cue[] {
  const rows: Cue[] = []
  const lines = source.replace(/\r/g, '').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    const label = line.match(
      /^\[((?:\d{1,2}:)?\d{1,2}:[0-5]\d)(?:\s*[–—-]\s*((?:\d{1,2}:)?\d{1,2}:[0-5]\d))?\]\s*(.+)$/,
    )
    const srt =
      !label && line.match(/^((?:\d{1,2}:)?\d\d:[0-5]\d)(?:[,.]\d+)?\s*-->\s*((?:\d{1,2}:)?\d\d:[0-5]\d)/)
    const stamp = label || srt
    if (!stamp) continue
    let text = label?.[3] || ''
    if (srt) {
      while (lines[i + 1]?.trim() && !lines[i + 1].includes('-->')) text += ' ' + lines[++i].trim()
      text = text.replace(/<[^>]*>/g, '').trim()
    }
    const start = seconds(stamp[1])
    const end = stamp[2] ? seconds(stamp[2]) : undefined
    if (text && (end === undefined || end >= start)) rows.push({ start, end, text })
  }
  return rows
    .sort((a, b) => a.start - b.start)
    .map((cue, i, list) => ({ ...cue, end: cue.end ?? list[i + 1]?.start }))
}

export function cueAt(rows: Cue[], time: number) {
  let first = 0,
    last = rows.length
  while (first < last) {
    const mid = (first + last) >> 1
    if (rows[mid].start <= time) first = mid + 1
    else last = mid
  }
  const cue = rows[first - 1]
  return cue && time <= (cue.end ?? cue.start) + 4 ? first - 1 : -1
}

function validQuestion(q: Question) {
  return (
    q &&
    typeof q.question === 'string' &&
    q.question.trim() &&
    Array.isArray(q.options) &&
    q.options.length >= 3 &&
    q.options.length <= 4 &&
    q.options.every((x) => typeof x === 'string' && x.trim()) &&
    Number.isInteger(q.correct) &&
    q.correct >= 0 &&
    q.correct < q.options.length &&
    typeof q.explanation === 'string' &&
    typeof q.hint === 'string'
  )
}

// Subtitles are evidence, not a question bank. Never turn source-language
// tokens into a graded activity, even if an older review has only keywords.
function contentQuestion(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    !/_{3,}|điền (?:từ|cụm từ|vào chỗ|khuyết)|fill (?:in )?the blank/i.test(value)
  )
}

export function lessonCards(cards: ReviewData['flashcards']) {
  if (!Array.isArray(cards)) return []
  return cards.filter(
    (card) => contentQuestion(card?.question) && typeof card.answer === 'string' && card.answer.trim(),
  )
}

export function practiceFor(data: ReviewData | null | undefined, rows: Cue[]): Practice[] {
  if (!data) return []
  const checks = (Array.isArray(data.checkpoints) ? data.checkpoints : []).filter(
    (q) =>
      validQuestion(q) &&
      contentQuestion(q.question) &&
      q.start < q.end &&
      rows.some((c) => c.start === q.start) &&
      rows.some((c) => c.end === q.end),
  )
  if (checks.length)
    return checks.map((check) => ({
      question: check.question,
      answer: check.options[check.correct],
      topic: check.topic,
      check:
        check.retry && (!validQuestion(check.retry) || !contentQuestion(check.retry.question))
          ? { ...check, retry: null }
          : check,
      start: check.start,
      end: check.end,
    }))
  // A flashcard has no authoritative video interval, even when its answer
  // happens to appear verbatim in the captions. Offer it only on demand.
  return lessonCards(data.flashcards)
    .map(({ question, answer, topic }) => ({ question, answer, topic }))
}

// Only crossing a checkpoint in ordinary playback can interrupt the learner.
export function crossing(list: Practice[], seen: Set<number>, previous: number, time: number) {
  if (time <= previous || time - previous > 3) return -1
  return list.findIndex(
    (item, i) => !seen.has(i) && item.end !== undefined && previous < item.end && item.end <= time,
  )
}
