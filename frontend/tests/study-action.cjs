const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const js = ts.transpileModule(readFileSync(join(__dirname, '../lib/study-action.ts'), 'utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}
}).outputText
const lib = {}
vm.runInNewContext(js, {exports:lib})
const duration = {}
vm.runInNewContext(ts.transpileModule(readFileSync(join(__dirname, '../lib/course-duration.ts'), 'utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS}
}).outputText, {exports:duration})
test('timers preserve seconds and distinguish short sessions from no activity', () => {
  assert.equal(duration.elapsedTime(16), '16 giây')
  assert.equal(duration.elapsedTime(3601), '1 giờ 1 giây')
  assert.equal(duration.elapsedTime(0, false), '0 phút')
  assert.equal(duration.elapsedTime(45, false), 'Dưới 1 phút')
  assert.equal(duration.elapsedTime(3671, false), '1 giờ 1 phút')
})
const item = {kind:'quiz', state:'unattempted', id:3, title:'Bài kiểm tra'}
const action = (nextActivity, outcome={}) => lib.studyAction({courseId:'4', progress:100,
  outcome:{isComplete:false, reasons:[], nextActivity, ...outcome}})

test('completed lessons alone never issue a certificate or restart the course', () => {
  assert.equal(action(null).label, 'Xem điều kiện')
  assert.equal(action(null, {isComplete:true, isEligible:true}).label, 'Chứng nhận')
  assert.equal(action(null, {isComplete:true, isEligible:false}).label, 'Xem kết quả')
  assert.equal(action({...item,kind:'assignment',state:'missing',availability:'late'}).href, '/courses/4?assignment=3#assignments')
  assert.equal(action({...item,kind:'assignment',state:'pending',availability:'pending'}).label, 'Xem bài nộp')
})

test('unavailable quizzes do not open an attempt', () => {
  for (const availability of ['closed','finalizing','unavailable']) {
    assert.equal(action({...item, availability}).href, '/certificates/4')
  }
  for (const availability of ['closed', 'exhausted']) {
    assert.equal(action({...item, attempts:1, availability}).href, '/results?quiz=3')
  }
  assert.equal(action({...item,state:'pending',availability:'pending'}).href, '/results?quiz=3')
  assert.equal(action({...item,availability:'upcoming',actionAt:'2026-12-01T18:00:00Z'}).href, '/calendar?date=2026-12-02')
})

test('resume a timed attempt and distinguish retry from first attempt', () => {
  assert.equal(action({...item,availability:'resume'}).label, 'Tiếp tục thi')
  assert.equal(action({...item,availability:'open',state:'failed'}).label, 'Làm lại')
  assert.equal(action({...item,availability:'open'}).href, '/quiz/3?courseId=4')
})

test('resume the saved lesson, preserve deadlines and separate watched time from completion', () => {
  const resumeLesson = {id:'12', section:'Mạch LED', number:2, title:'Điều khiển', position:90}
  const data = {courseId:'7', resumeLesson, progress:0}
  const next = lib.studyAction(data)
  assert.equal(next.href, '/courses/7/learn?lessonId=12')
  assert.equal(next.label, 'Tiếp tục từ 01:30')
  assert.equal(next.hint, 'Mạch LED / Bài 2 · Điều khiển')
  assert.equal(lib.videoTime(3605),'01:00:05')
  assert.equal(lib.studyAction({...data, outcome:{nextActivity:{...item,availability:'resume'}}}).label,'Tiếp tục thi')
  assert.equal(lib.studyAction({...data, outcome:{isComplete:true}}).href,'/certificates/7')
})
