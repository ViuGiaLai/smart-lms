// Browser regression for the instructor editor. Only logs into a local test API.
// Files stay in the input. Block writes and AI calls even if a button regresses.
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { chromium } = require('playwright-core')

test('Soạn khóa học trên desktop, chuyển bước và giữ nội dung', async t => {
  const { LMS_QA_UI_PORT = '3000', LMS_QA_PORT, LMS_QA_EMAIL, LMS_QA_PASSWORD } = process.env
  assert.equal(process.env.LMS_QA_DATABASE, '1')
  assert(LMS_QA_EMAIL && LMS_QA_PASSWORD)
  for (const port of [LMS_QA_PORT, LMS_QA_UI_PORT]) assert(/^\d{1,5}$/.test(port) && +port>0 && +port<=65535)
  assert.notEqual(+LMS_QA_PORT,8000)
  const host = 'http://127.0.0.1:' + LMS_QA_UI_PORT
  const browser = await chromium.launch({channel:'chrome'})
  t.after(()=>browser.close())
  const page = await browser.newPage({viewport:{width:1220,height:780},serviceWorkers:'block',reducedMotion:'reduce'})
  const errors = []
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>errors.push(e.message))
  await page.route('**/*',async route=>{
    const url = new URL(route.request().url())
    if (!['localhost','127.0.0.1'].includes(url.hostname)) return route.abort()
    if (!url.pathname.startsWith('/api/v1/')) return url.origin===host ? route.continue() : route.abort()
    if (!['GET','OPTIONS'].includes(route.request().method()) && url.pathname!=='/api/v1/auth/login') {
      errors.push(url.pathname)
      return route.abort()
    }
    const response = await route.fetch({url:'http://127.0.0.1:'+LMS_QA_PORT+url.pathname+url.search,maxRedirects:0})
    return route.fulfill({response,headers:{'access-control-allow-origin':host,'access-control-allow-credentials':'true'}})
  })
  await page.goto(host+'/?auth=login')
  const dialog = page.getByRole('dialog')
  await dialog.locator('#email').fill(LMS_QA_EMAIL)
  await dialog.locator('#password').fill(LMS_QA_PASSWORD)
  await dialog.locator('button[type=submit]').click()
  await page.waitForURL(/instructor-dashboard/)
  await page.goto(host+'/courses/create')
  const click = name=>page.getByRole('button',{name,exact:true}).first().click()
  const step = n=>page.getByRole('navigation',{name:'Các bước soạn khóa học'}).getByRole('button').nth(n-1).click()
  const title = 'Thực hành với bảng tính'
  await page.locator('#course-title').fill(title)
  const covers = page.locator('#section-step-1 button').filter({has:page.locator('img')})
  assert.equal(await covers.count(),4)
  await covers.nth(2).click()
  assert.equal(await covers.nth(2).getAttribute('aria-pressed'),'true')
  for (const width of [1100,1220,1536]) {
    await page.setViewportSize({width,height:800})
    const metrics = await covers.evaluateAll(nodes=>nodes.map(n=>{
      const image = n.querySelector('img').getBoundingClientRect()
      return {ratio:image.width/image.height,height:image.height,clipped:n.scrollHeight>n.clientHeight+2}
    }))
    for (const image of metrics) {
      assert.ok(image.height>42 && Math.abs(image.ratio-16/9)<0.1,JSON.stringify(image))
      assert.equal(image.clipped,false)
    }
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  await step(2)
  await page.locator('#lesson-title').fill('Lọc dữ liệu')
  await page.locator('#lesson-body').fill('Lọc các giá trị theo một điều kiện.')
  await click('Tải video lên')
  await page.locator('#lesson-video-file').waitFor({state:'attached'})
  const docs = page.locator('input[type=file][multiple]')
  for(const name of ['A.pdf','B.pdf','B.pdf']) {
    await docs.evaluate((field,name)=>{
      const list = new DataTransfer()
      list.items.add(new File(['test'],name,{type:'application/pdf',lastModified:1}))
      field.files = list.files
      field.dispatchEvent(new Event('change',{bubbles:true}))
    },name)
  }
  assert.equal(await page.getByRole('button',{name:/Gỡ .*pdf/}).count(),2)
  await page.locator('.studio-nav a[href="/classes"]').first().click()
  await page.waitForURL(/\/classes$/)
  await page.locator('.studio-nav a[href="/courses/create"]').first().click()
  await page.getByText('Đã khôi phục nội dung',{exact:false}).waitFor()
  assert.equal(await page.locator('#lesson-title').inputValue(),'Lọc dữ liệu')
  assert.equal(await page.getByRole('button',{name:/Gỡ .*pdf/}).count(),2)
  await click('Tiếp tục soạn')
  await click('Gỡ A.pdf')
  await click('Gỡ B.pdf')
  await click('Dán liên kết')
  await page.locator('#lesson-duration').fill('0')
  await step(3)
  assert.ok(await page.locator('#lesson-title').isVisible())
  await page.locator('#lesson-duration').fill('15')
  await step(3)
  await page.locator('#section-step-3').waitFor()
  assert.ok(await page.getByRole('button',{name:'Tạo đề bằng AI'}).isEnabled())
  await click('Tự soạn đề')
  const question = page.locator('#quiz-0-0-text')
  await question.waitFor()
  await question.fill('Lọc theo giá trị dương giữ lại số nào?')
  for (const [key,value] of Object.entries({A:'0', B:'2', C:'-2', D:'-3'}))
    await page.locator('#quiz-0-0-'+key).fill(value)
  const correct = page.getByRole('button',{name:'Chọn B làm đáp án đúng'})
  assert.equal(await correct.getAttribute('aria-pressed'),'false')
  await click('Lưu bản nháp')
  await page.locator('#quiz-0-0-answer:focus').waitFor()
  await correct.click()
  await page.locator('#quiz-0-0-explanation').fill('Chỉ có 2 lớn hơn 0.')
  await page.locator('#quiz-0-0-D').fill('-2')
  await click('Lưu bản nháp')
  await page.locator('#quiz-0-0-D:focus').waitFor()
  await page.locator('#quiz-0-0-D').fill('-3')
  await step(2)
  await page.getByText('Lọc dữ liệu',{exact:true}).first().waitFor()
  await step(1)
  assert.equal(await page.locator('#course-title').inputValue(),title)
  await page.getByLabel('Chuẩn đầu ra',{exact:true}).fill('Lọc được dữ liệu')
  await page.getByLabel('Chuẩn đầu ra',{exact:true}).press('Enter')
  await page.getByText('Lọc được dữ liệu',{exact:true}).first().waitFor()
  assert.deepEqual(errors,[])

  // The preview/save endpoints below never reach the API.
  await page.goto(host+'/quiz/generate')
  const courses = page.locator('select').first()
  await courses.locator('option:not([disabled])').first().waitFor({state:'attached'})
  const course = await courses.locator('option:not([disabled])').first().getAttribute('value')
  await courses.selectOption(course)
  let saves = 0
  let previews = 0
  await page.route('**/api/v1/ai-quiz-gen/preview',route=>route.fulfill({json:{
    questions:[{question_text:'Số dương?', options:'ABCD'.split('').map((key,i)=>({key,text:String(1-i)})),
      explanation:'Một lớn hơn không.',correct_answer:++previews === 1 ? '' : 'A'}],
  }}))
  await page.route('**/api/v1/courses/*/quizzes',async route=>{
    saves++
    assert.equal(route.request().postDataJSON().lesson_id,null)
    await route.fulfill({json:{id:77}})
  })
  const source = page.locator('textarea').first()
  await source.fill('Số dương lớn hơn 0, số âm nhỏ hơn 0.')
  await click('Tạo đề bằng AI')
  await page.locator('#quiz-error').waitFor()
  assert.equal(await page.locator('#quiz-preview').count(),0)
  await click('Tạo đề bằng AI')
  const save = page.getByRole('button',{name:'Lưu vào ngân hàng đề'})
  await save.waitFor()
  await source.fill('Nội dung khác')
  assert.ok(await save.isDisabled())
  await click('Khôi phục nội dung đã dùng')
  await save.evaluate(button=>{button.click();button.click()})
  const saved = page.getByRole('button',{name:/Đã lưu vào ngân hàng/})
  await saved.waitFor()
  assert.ok(await saved.isDisabled())
  assert.equal(saves,1)
  assert.deepEqual(errors,[])
})
