const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const lib = {}
vm.runInNewContext(
  ts.transpileModule(readFileSync(join(__dirname, '../components/course/video-study.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
  { exports: lib },
)

test('real timestamps and gaps', () => {
  const rows = lib.captions('[00:01–00:05] Xin chào\n[01:00:12 - 01:01:02] Phần cuối')
  assert.equal(rows.length, 2)
  assert.equal(lib.cueAt(rows, 3), 0)
  assert.equal(lib.cueAt(rows, 45), -1)
  assert.equal(lib.cueAt(rows, 3612), 1)
  assert.equal(lib.clock(rows[1].start), '01:00:12')
  assert.equal(lib.captions('1\n00:01:02,300 --> 00:01:06,400\nTwo\nlines')[0].text, 'Two lines')
})
test('only pause while crossing a new question without seeking', () => {
  const list = [{ end: 45 }, { end: 63 }]
  assert.equal(lib.crossing(list, new Set(), 44.2, 45.2), 0)
  assert.equal(lib.crossing(list, new Set([0]), 44, 46), -1)
  assert.equal(lib.crossing(list, new Set(), 10, 68), -1)
  assert.equal(lib.crossing(list, new Set(), 66, 62), -1)
})
test('no invented timing for old reviews or stale positions', () => {
  const card = { question: 'What?', answer: 'a very specific term' }
  const rows = lib.captions('[00:00–00:15] A very specific term.')
  assert.equal(lib.practiceFor({ flashcards: [card] }, rows)[0].end, undefined)
  assert.equal(lib.practiceFor({ flashcards: [card] }, [...rows, ...rows])[0].end, undefined)
  assert.equal(
    lib.practiceFor(
      {
        checkpoints: [
          {
            start: 6,
            end: 20,
            question: 'Wrong',
            correct: 1,
            options: ['yes', 'no', 'maybe'],
            hint: 'hint',
            explanation: 'why',
          },
        ],
      },
      rows,
    ).length,
    0,
  )
})

test('a technical English caption never turns into a fill-in-the-blank task', () => {
  const rows = lib.captions(
    '[00:22–00:34] Now I have done a basic RAG tutorial before.\n[02:37–02:51] Stored inside of the database.',
  )
  const keywords = ['rag', 'database', 'embedding']
  assert.equal(lib.practiceFor({ keywords }, rows).length, 0)
  const card = {
    question: 'Vì sao cần truy xuất tài liệu trước khi tạo câu trả lời?',
    answer: 'Để cung cấp ngữ cảnh liên quan.',
  }
  const list = lib.practiceFor({ keywords, flashcards: [card] }, rows)
  assert.equal(list[0].question, card.question)
  assert.equal(lib.crossing(list, new Set(), 33, 34), -1)
  const check = {
    start: 22,
    end: 34,
    question: 'Điền từ khóa còn thiếu: “Now ____”',
    options: keywords,
    correct: 0,
    hint: '...',
    explanation: '...',
  }
  assert.equal(lib.practiceFor({ checkpoints: [check] }, rows).length, 0)
  assert.equal(lib.lessonCards([{ ...card, question: check.question }, card]).length, 1)
  const valid = { ...check, question: card.question, topic: 'Truy xuất tài liệu', retry: check }
  const actual = lib.practiceFor({ checkpoints: [valid] }, rows)
  assert.equal(actual[0].topic, valid.topic)
  assert.equal(actual[0].check.retry, null)
  assert.equal(lib.crossing(actual, new Set(), 33, 34), 0)
})
