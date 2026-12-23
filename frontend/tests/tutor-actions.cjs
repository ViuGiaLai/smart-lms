// Run with a QA student enrolled in a course whose first lesson supports tutoring.
// Never send the test prompt to a model or persist it to the student's history.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { chromium } = require('playwright-core')

test('Dừng trả lời không gửi hoặc xóa câu hỏi đang soạn', async t => {
  const {
    LMS_QA_UI_PORT = '3000', LMS_QA_PORT, LMS_QA_EMAIL, LMS_QA_PASSWORD, LMS_QA_COURSE,
  } = process.env
  assert.equal(process.env.LMS_QA_DATABASE, '1', 'Chỉ chạy trên hệ thống kiểm thử')
  assert(LMS_QA_EMAIL && LMS_QA_PASSWORD && /^[1-9]\d*$/.test(LMS_QA_COURSE))
  for (const port of [LMS_QA_UI_PORT, LMS_QA_PORT]) {
    assert(/^\d{1,5}$/.test(port) && +port > 0 && +port <= 65535)
  }
  assert.notEqual(+LMS_QA_PORT, 8000)
  const host = 'http://127.0.0.1:' + LMS_QA_UI_PORT
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' })
  page.setDefaultTimeout(20000)
  let requests = 0
  let release
  const pending = new Promise(resolve => { release = resolve })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (!['127.0.0.1', 'localhost'].includes(url.hostname)) return route.abort()
    if (!url.pathname.startsWith('/api/v1/')) return url.origin === host ? route.continue() : route.abort()
    if (url.pathname === '/api/v1/ai-tutor/chat') {
      requests++
      await pending
      return route.abort().catch(() => {})
    }
    url.hostname = '127.0.0.1'
    url.port = LMS_QA_PORT
    const response = await route.fetch({ url: url.href, maxRedirects: 0 })
    await route.fulfill({ response, headers: {
      'access-control-allow-origin': host, 'access-control-allow-credentials': 'true',
    } })
  })
  await page.goto(host + '/?auth=login')
  const dialog = page.getByRole('dialog')
  await dialog.locator('#email').fill(LMS_QA_EMAIL)
  await dialog.locator('#password').fill(LMS_QA_PASSWORD)
  await dialog.locator('button[type=submit]').click()
  await page.waitForURL(/\/dashboard/)
  await page.locator('h1').first().waitFor()
  await page.goto(host + '/courses/' + LMS_QA_COURSE + '/learn')
  const button = name => page.getByRole('button', { name, exact: true }).first()
  await button('Gia sư AI').click()
  const input = page.getByRole('textbox', { name: 'Câu hỏi cho Gia sư AI' }).first()
  try {
    await input.fill('Giải thích nội dung bài học này')
    const sent = page.waitForRequest('**/api/v1/ai-tutor/chat')
    await button('Gửi câu hỏi').click()
    await sent
    const draft = 'Câu hỏi tiếp theo của tôi'
    await input.fill(draft)
    await button('Dừng trả lời').click()
    await page.getByText('Đã dừng trả lời', { exact: false }).first().waitFor()
    await button('Gửi câu hỏi').waitFor()
    assert.equal(await input.inputValue(), draft)
    assert.equal(requests, 1)
    assert.deepEqual(errors, [])
  } finally {
    release()
  }
})
