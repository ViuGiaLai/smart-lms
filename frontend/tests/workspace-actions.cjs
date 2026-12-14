// Run against a local QA instructor with at least one class. No save or delete requests.
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { chromium } = require('playwright-core')

const host = 'http://127.0.0.1:3000'
const button = (scope, name) => scope.getByRole('button', { name, exact: true })

async function closeDialog(page, opener, cancel = false) {
  const dialog = page.getByRole('dialog')
  await dialog.waitFor()
  if (cancel) await button(dialog, 'Hủy').click()
  else await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.waitForFunction(el => el === document.activeElement, await opener.elementHandle())
}

test('Giữ đúng lớp, vị trí cuộn và tiêu điểm khi đóng hộp thoại', async t => {
  const { LMS_QA_EMAIL, LMS_QA_PASSWORD, LMS_QA_PORT } = process.env
  assert(LMS_QA_EMAIL && LMS_QA_PASSWORD, 'Thiếu tài khoản giảng viên kiểm thử')
  assert(!LMS_QA_PORT || /^\d{1,5}$/.test(LMS_QA_PORT))
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  if (LMS_QA_PORT) {
    await page.route(/^http:\/\/(localhost|127\.0\.0\.1):8000\//, async route => {
      const url = new URL(route.request().url())
      url.hostname = '127.0.0.1'
      url.port = LMS_QA_PORT
      const response = await route.fetch({ url: url.href })
      await route.fulfill({ response })
    })
  }
  await page.goto(host + '/?auth=login')
  const dialog = page.getByRole('dialog')
  await dialog.locator('#email').fill(LMS_QA_EMAIL)
  await dialog.locator('#password').fill(LMS_QA_PASSWORD)
  await dialog.locator('button[type=submit]').click()
  await page.waitForURL(/instructor-dashboard/)
  for (const width of [1380, 375]) {
    await page.setViewportSize({ width, height: 700 })
    await page.goto(host + '/classes')
    const row = page.getByRole('listitem').filter({ has: button(page, 'Chỉnh sửa') }).last()
    const edit = button(row, 'Chỉnh sửa')
    const name = await row.locator('h3').innerText()
    await edit.scrollIntoViewIfNeeded()
    const top = await page.evaluate(() => scrollY)
    await edit.click()
    const field = dialog.locator('input[name=name]')
    await field.waitFor()
    await page.waitForFunction(el => el === document.activeElement, await field.elementHandle())
    assert.equal(await field.inputValue(), name)
    assert(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().top >= 0))
    await field.fill('Thay đổi chưa lưu')
    await closeDialog(page, edit, width === 1380)
    assert(Math.abs(await page.evaluate(() => scrollY) - top) < 4, 'Trang bị cuộn khi đóng hộp thoại')
    await edit.click()
    assert.equal(await field.inputValue(), name)
    await closeDialog(page, edit)
    for (const label of ['Học viên', 'Đổi mã mời', 'Tạo lớp học']) {
      const opener = button(page, label).last()
      await opener.click()
      await closeDialog(page, opener)
    }
    for (const [path, label] of [['/question-bank', 'Thêm câu hỏi'], ['/resource-library', 'Tải học liệu']]) {
      await page.goto(host + path)
      const opener = button(page, label).last()
      await opener.click()
      await closeDialog(page, opener)
    }
  }
  assert.deepEqual(errors, [])
})
