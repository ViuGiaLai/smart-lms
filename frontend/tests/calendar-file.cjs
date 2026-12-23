const {test} = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const files = {}
const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '../lib/calendar-file.ts'), 'utf8')
require('node:vm').runInNewContext(ts.transpileModule(src, {compilerOptions:{target:ts.ScriptTarget.ES2021, module:ts.ModuleKind.CommonJS}}).outputText, {exports:files, URL, TextEncoder})
const meeting = {id:'meeting-7', at:'2026-01-01T03:00:00+07:00', endsAt:'2026-01-01T04:00:00+07:00', title:'Buổi học', course:'Đại số', href:'/classes/2#meeting-7'}
test('export respects timezone, date-only events and links to the selected meeting', () => {
  const file = files.calendarFile([meeting, {...meeting,id:'goal-7', at:'2026-01-01', endsAt:undefined}], 'https://example.org')
  assert.match(file,/DTSTART:20251231T200000Z\r\nDTEND:20251231T210000Z/)
  assert.ok(file.includes('URL:https://example.org/classes/2#meeting-7'))
  assert.ok(file.includes('DTSTART;VALUE=DATE:20260101'))
})
test('long Vietnamese names survive folding and cannot add a new event', () => {
  const title = 'Buổi học số 1 📚'.repeat(14)
  const file = files.calendarFile([{...meeting, title:title+'\r\nBEGIN:VEVENT;,'}], 'https://example.org')
  assert.ok(file.split('\r\n').every(l=>Buffer.byteLength(l)<=75))
  assert.equal(file.split('\r\nBEGIN:VEVENT').length, 2)
  assert.ok(file.replace(/\r\n /g,'').includes(title+'\\nBEGIN:VEVENT\\;\\,'))
})
