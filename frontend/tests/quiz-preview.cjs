const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const vm = require('node:vm')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const lib = {}
vm.runInNewContext(ts.transpileModule(readFileSync(join(__dirname,'../lib/quiz-preview.ts'),'utf8'), {
  compilerOptions:{ target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS }
}).outputText,{exports:lib})
const q = {question_text:' Số lớn nhất? ',correct_option:'C',explanation:'4 lớn hơn 1, 2 và 3.',
  options:[1,2,4,3].map((n,i)=>({key:'ABCD'[i],text:String(n)}))}

test('Đề AI thiếu hoặc mâu thuẫn đáp án không được gán A',()=>{
  for (const bad of [null,{},[],[q,null],[{...q,correct_option:undefined}],[{...q,correct_answer:'B'}],
    [{...q,explanation:''}],[{...q,options:q.options.slice(1)}]]) assert.throws(()=>lib.readQuizPreview(bad))
  const [result] = lib.readQuizPreview([q])
  assert.equal(result.question_text,'Số lớn nhất?')
  assert.equal(result.correct_option,'C')
})

test('Phương án trùng được xác định sau khi bỏ khoảng trắng và chuẩn hóa Unicode',()=>{
  const copy=structuredClone(q)
  copy.options[0].text='Tổng'
  copy.options[3].text=' Tổng '.normalize('NFD')
  assert.equal(lib.questionIssue(copy).field,'D')
  copy.options[3].text='tổng'
  assert.equal(lib.questionIssue(copy),null)
})


test('Đề từ phụ đề dài lấy mẫu toàn bài, giữ nguyên bài ngắn', () => {
  assert.equal(lib.quizSourceText('RAG'), 'RAG')
  const sample = lib.quizSourceText('Mở đầu\n' + 'Kiến thức trọng tâm\n'.repeat(4000) + 'Kết luận')
  assert.ok(sample.length <= 30000)
  assert.ok(sample.startsWith('Mở đầu') && sample.endsWith('Kết luận'))
  assert.equal(sample.split('\n[…]\n').length, 12)
})
