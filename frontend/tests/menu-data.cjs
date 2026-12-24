const { test } = require('node:test')
const assert = require('node:assert/strict')
const { QueryClient } = require('@tanstack/react-query')
const { readFileSync } = require('node:fs')
const ts = require('typescript')

function setup(t) {
  const calls = []
  const api = new Proxy({}, { get: (_, name) => async () => {
    calls.push(name)
    return { data: { data: calls.length } }
  } })
  const { outputText } = ts.transpileModule(readFileSync(require.resolve('../lib/menu-data.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
  const menu = {}
  new Function('exports', 'require', outputText)(menu, () => ({
    adminApi: api, instructorApi: api, studentApi: api, coursesApi: api, default: api
  }))
  const client = new QueryClient()
  t.after(() => client.clear())
  return { ...menu, client, calls }
}

test('hover, focus and click share student dashboard and progress reads', async t => {
  const { prepareMenu, client, calls } = setup(t)
  for (const href of ['/progress', '/progress', '/dashboard']) prepareMenu(client, 'student', '3', href)
  await new Promise(resolve => setImmediate(resolve))
  prepareMenu(client, 'student', '3', '/my-courses')
  assert.deepEqual(calls, ['getEnrolled', 'getDashboardStats', 'getMastery'])
  assert.equal(client.getQueryData(['student', '3', 'mastery']), 3)
  assert.equal(client.getQueryData(['student', '3', 'enrolled-dashboard']).data, 1)
})

test('prefetch respects roles and explicit refresh bypasses fresh data', async t => {
  const { prepareMenu, readMenu, client, calls } = setup(t)
  prepareMenu(client, 'student', '3', '/admin-dashboard?tab=ai')
  prepareMenu(client, 'instructor', '8', '/admin-dashboard')
  assert.deepEqual(calls, [])
  prepareMenu(client, 'admin', '1', '/admin-dashboard')
  assert.deepEqual(await readMenu(client, 'stats'), { data: 1 })
  assert.deepEqual(await readMenu(client, 'stats', true), { data: 2 })
  assert.deepEqual(calls, ['getStats', 'getStats'])
})

test('instructor pages reuse the pending requests started by the menu', async t => {
  const { prepareMenu, readMenu, client, calls } = setup(t)
  for (const [href, key] of [['/instructor/analytics','options'], ['/quiz/bank','bank'], ['/instructor/results','submissions']]) {
    prepareMenu(client, 'instructor', '8', href)
    await readMenu(client, key)
  }
  assert.deepEqual(calls, ['courseOptions', 'getQuizzes', 'getSubmissions'])
})
