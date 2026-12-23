type Choice = {key: string; text: string}
type Draft = {question_text: string; options: Choice[]; correct_option: string; explanation: string}

export function questionIssue(q: Draft) {
  if (!q.question_text.trim()) return { field:'text', message:'Nhập nội dung câu hỏi.' }
  if (q.options.length !== 4) return { field:'text', message:'Cần đủ bốn phương án A, B, C và D.' }
  const seen = new Set<string>()
  for (let index = 0; index < q.options.length; index++) {
    const option = q.options[index]
    const key = 'ABCD'[index]
    const text = option.text.trim().normalize('NFC')
    if (option.key !== key || !text) return { field:key, message:'Nhập phương án ' + key + '.' }
    if (seen.has(text)) return { field:key, message:'Phương án ' + key + ' bị trùng. Hãy nhập nội dung khác.' }
    seen.add(text)
  }
  if (!/^[A-D]$/.test(q.correct_option)) return { field:'answer', message:'Chọn một đáp án đúng bằng nút A, B, C hoặc D.' }
  if (!q.explanation.trim()) return { field:'explanation', message:'Nhập lời giải thích cho đáp án đúng.' }
  return null
}

const clean = (value:unknown) => typeof value === 'string' ? value.trim() : ''

// The preview API normalizes choices to A–D. Never guess the answer on a
// malformed response, or replace an instructor's edits with partial data.
export function readQuizPreview(input: unknown) {
  if (!Array.isArray(input) || !input.length) throw new Error('AI chưa trả về câu hỏi. Hãy kiểm tra học liệu rồi thử lại.')
  return input.map((row,index) => {
    const question = {
      question_number:index + 1,
      question_text:clean(row?.question_text),
      options:Array.isArray(row?.options) ? row.options.map((opt:Choice)=>({key:clean(opt?.key),text:clean(opt?.text)})) : [],
      correct_option:clean(row?.correct_option ?? row?.correct_answer),
      explanation:clean(row?.explanation),
    }
    if (questionIssue(question) || (row?.correct_answer != null && clean(row.correct_answer) !== question.correct_option)) {
      throw new Error('Câu ' + (index + 1) + ' do AI tạo chưa hợp lệ. Hãy thử lại hoặc tự soạn câu hỏi.')
    }
    return question
  })
}


// Keep the beginning and end of long lessons within the AI input budget.
export function quizSourceText(source: string) {
  const limit = 30_000
  if (source.length <= limit) return source
  const separator = '\n[…]\n'
  const count = 12
  const width = Math.floor((limit - (count - 1) * separator.length) / count)
  return Array.from({ length: count }, (_, index) => {
    const start = Math.round((source.length - width) * index / (count - 1))
    const excerpt = source.slice(start, start + width)
    const firstLine = excerpt.indexOf('\n')
    const lastLine = excerpt.lastIndexOf('\n')
    if (firstLine < 0 || lastLine - firstLine < width / 2) return excerpt
    return excerpt.slice(index ? firstLine + 1 : 0, index === count - 1 ? width : lastLine)
  }).join(separator)
}
