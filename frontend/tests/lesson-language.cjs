const { test } = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const lib = {}
let sidebar = null
const document = {
  querySelector(selector) {
    assert.equal(selector, 'yd-sidebar')
    return sidebar
  }
}
vm.runInNewContext(
  ts.transpileModule(readFileSync(join(__dirname, '../components/course/lesson-language.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  }).outputText,
  {
    exports: lib, setTimeout, clearTimeout, document,
    Image: class {
      set src(value) {
        assert.match(value, /^chrome-extension:\/\/oglffgiaiekgeicdgkdlnlkhliajdlja\/images\/default_play_btn\.png$/)
        queueMicrotask(() => installed ? this.onload() : this.onerror())
      }
    }
  },
)

let installed = false

test('standalone Dubbing installation does not require the frame extension', async () => {
  installed = true
  assert.equal(lib.dubbingState(await lib.dubbingPresent(), false), 'installed')
})

test('absence of the extension icon is not evidence of a playback control', async () => {
  installed = false
  assert.equal(lib.dubbingState(await lib.dubbingPresent(), false), 'unknown')
})

test('a verified player control also works if the icon probe is blocked', () => {
  assert.equal(lib.dubbingState(false, true), 'connected')
  assert.equal(lib.dubbingState(true, true), 'connected')
})

test('Dubbing 4.8.1 sidebar routes settings and playback to separate native actions once', () => {
  const calls = []
  sidebar = { shadowRoot: { querySelector(selector) {
    return { isConnected: true, click: () => calls.push(selector) }
  } } }
  assert.equal(lib.invokeDubbing('open-settings'), true)
  assert.equal(lib.invokeDubbing('start-dubbing'), true)
  assert.deepEqual(calls, [
    'button.yd-mobile-quick-menu-item[data-mobile-action="open-settings"]',
    'button.yd-mobile-quick-menu-item[data-mobile-action="start-dubbing"]'
  ])
  sidebar = null
  assert.equal(lib.invokeDubbing('start-dubbing'), false)
})

test('unavailable or disabled sidebar never reports an action as sent', () => {
  for (const button of [null, { isConnected: false }, { isConnected: true, disabled: true }]) {
    sidebar = { shadowRoot: { querySelector: () => button } }
    assert.equal(lib.invokeDubbing('open-settings'), false)
    assert.equal(lib.invokeDubbing('start-dubbing'), false)
  }
  sidebar = null
})

test('embedded player replies only to matching lesson requests and toggles once', () => {
  let clicks = 0
  let handler
  const replies = []
  const origin = 'http://localhost:3000'
  const parent = { postMessage: (data, target) => replies.push({ data, target }) }
  const control = { click: () => ++clicks }
  const logo = { getAttribute: () => clicks ? 'on' : 'idle', querySelector: () => control }
  vm.runInNewContext(readFileSync(join(__dirname, '../../extensions/dubbing-embed.js'), 'utf8'), {
    location: { pathname: '/embed/0sOvCWFmrtA' },
    window: { top: parent, parent, addEventListener(event, fn) { if (event === 'message') handler = fn } },
    document: { querySelector: () => logo }
  })
  const req = { type: 'smarttutor.dubbing.request', token: 'test', videoId: '0sOvCWFmrtA', action: 'switch' }
  handler({ origin, source: {}, data: req })
  handler({ origin: 'https://unrelated.example', source: parent, data: req })
  handler({ origin, source: parent, data: { ...req, videoId: 'other' } })
  handler({ origin, source: parent, data: { ...req, type: 'smarttutor.frame.request' } })
  assert.equal(clicks, 0)
  assert.equal(replies.length, 0)
  handler({ origin, source: parent, data: { ...req, action: 'status' } })
  assert.equal(replies[0].data.state, 'idle')
  assert.equal(clicks, 0)
  handler({ origin, source: parent, data: req })
  assert.equal(clicks, 1)
  assert.equal(replies[1].data.clicked, true)
  assert.equal(replies[1].data.state, 'on')
  assert.equal(replies[1].target, origin)
})

test('linked Dubbing opens the vendor popup only on a deliberate settings click', async () => {
  const calls = []
  let handler
  const location = { origin: 'http://localhost:3000', pathname: '/courses/2/learn' }
  const window = {}
  window.top = window
  vm.runInNewContext(readFileSync(join(__dirname, '../../extensions/dubbing-lms.js'), 'utf8'), {
    window, location,
    chrome: { runtime: { id: 'Dubbing', sendMessage: async m => { calls.push(m.type); return { success: true } } } },
    document: { addEventListener: (_, fn) => { handler = fn } }
  })
  let handled = false
  const event = { target: { closest: () => ({}) }, preventDefault: () => { handled = true } }
  await handler({ ...event, isTrusted: false })
  assert.equal(handled, false)
  assert.equal(calls.length, 0)
  await handler({ ...event, isTrusted: true })
  assert.equal(handled, true)
  assert.deepEqual(calls, ['openPopupPage'])
})
