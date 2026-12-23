// node --test tests/session-request.cjs
const {test} = require('node:test')
const assert = require('node:assert/strict')
const {readFileSync} = require('node:fs')
const {join} = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

const js = ts.transpileModule(readFileSync(join(__dirname, '../lib/session-request.ts'), 'utf8'), {
  compilerOptions: {target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, esModuleInterop: true}
}).outputText

function client(post) {
  const state = new Map(Object.entries({
    currentUser: '{"id":"11","role":"student"}', loginId:'first', accessToken:'expired', refreshToken:'old'
  }))
  const sent = []
  const exports = {}
  const origin = 'http://localhost:8000'
  const location = {href: origin+'/dashboard', pathname:'/dashboard', search:'', hash:'',
    replace: path => { location.redirect = path }}
  const axios = {post, isAxiosError: err => !!err.response}
  vm.runInNewContext(js, {
    exports, process:{env:{NEXT_PUBLIC_API_URL:origin}}, Headers, URL, URLSearchParams, Event, location,
    window:{location,dispatchEvent(){}},
    localStorage:{getItem:key => state.get(key), setItem:(key,value)=>state.set(key,value), removeItem:key=>state.delete(key)},
    require: id => id === 'axios' ? axios : {setAuthCookie(){},clearAuthCookie(){}},
    fetch: async (_, init) => {
      const auth = init.headers.get('Authorization')
      sent.push(auth)
      return new Response(null, {status: auth === 'Bearer expired' ? 401 : 200})
    }
  })
  return {state,sent,location,request:()=>exports.lmsFetch(origin+'/api/v1/search?q=test'),...exports}
}

test('Các yêu cầu đồng thời chỉ gia hạn một lần và giữ cả hai token mới', async () => {
  let calls = 0
  const c = client(async () => {
    calls++
    return {data:{data:{accessToken:'fresh',refreshToken:'rotated'}}}
  })
  const responses = await Promise.all([c.request(), c.request(), c.request()])
  assert.ok(responses.every(r => r.ok))
  assert.equal(calls,1)
  assert.equal(c.state.get('refreshToken'),'rotated')
  assert.equal(c.sent.filter(h=>h==='Bearer fresh').length,3)
})

test('Lỗi mạng giữ nguyên phiên, máy chủ thu hồi phiên mới chuyển về đăng nhập', async () => {
  const c = client(async () => { throw new Error('offline') })
  await assert.rejects(c.request(), /offline/)
  assert.equal(c.state.get('refreshToken'),'old')
  assert.equal(c.location.redirect, undefined)
  const revoked = client(async () => {throw {response:{status:401}}})
  await assert.rejects(revoked.request(), /đăng nhập lại/)
  assert.equal(revoked.state.size,0)
  assert.equal(revoked.location.redirect, '/?auth=login&next=%2Fdashboard')
})

test('Không gửi dữ liệu sang máy chủ khác hoặc ghi đè phiên mới khi đang gia hạn', async () => {
  const c = client(async () => {
    c.state.set('loginId', 'second')
    c.state.set('accessToken', 'new-session')
    return {data:{access_token:'old-session'}}
  })
  await assert.rejects(c.lmsFetch('https://example.org/'), /không hợp lệ/)
  await assert.rejects(c.request(), /thay đổi/)
  assert.deepEqual(c.sent,['Bearer expired'])
  assert.equal(c.state.get('accessToken'),'new-session')
})
