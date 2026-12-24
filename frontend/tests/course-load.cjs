const { test } = require('node:test')
const assert = require('node:assert/strict')
const { QueryClient } = require('@tanstack/react-query')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

function setup() {
  const calls = { course: 0, progress: 0 }
  const body = { data: { id: 1, canAccessLessons: true } }
  async function course() {
    calls.course++
    return { data: body, config: { headers: {} } }
  }
  const coursesApi = {
    getById: course, getBySlug: course,
    async getProgress() {
      calls.progress++
      return { data: { data: { resumeLessonId: '2', positions: { 2: 44 } } } }
    },
  }
  const src = readFileSync(require.resolve('../lib/course-load.ts'), 'utf8')
  const code = ts.transpileModule(src, { compilerOptions: {
    target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS,
  } }).outputText
  const lib = {}
  new Function('exports', 'require', code)(lib, () => ({ coursesApi }))
  return { calls, body, ...lib }
}

test('slug to room reuses only the response body within the account', async t => {
  const a = new QueryClient(), b = new QueryClient()
  t.after(() => { a.clear(); b.clear() })
  const { calls, loadCourse, body } = setup()
  await Promise.all([loadCourse(a, 'python'), loadCourse(a, 'python')])
  assert.deepEqual(await loadCourse(a, '1'), body)
  assert.equal(calls.course, 1)
  await loadCourse(b, '1')
  assert.equal(calls.course, 2)
})

test('locked preview is refreshed after enrollment', async t => {
  const client = new QueryClient()
  t.after(() => client.clear())
  const { calls, loadCourse, body } = setup()
  body.data.canAccessLessons = false
  await loadCourse(client, '1')
  await loadCourse(client, '1')
  assert.equal(calls.course, 2)
})

test('starting navigation shares a single request with the room and preserves resume time', async t => {
  const client = new QueryClient()
  t.after(() => client.clear())
  const { calls, prepareCourse, loadCourse, loadProgress } = setup()
  prepareCourse(client, '1', true)
  await loadCourse(client, '1')
  const { data } = await loadProgress(client, '1')
  assert.equal(data.positions[data.resumeLessonId], 44)
  assert.deepEqual(calls, { course: 1, progress: 1 })
})
