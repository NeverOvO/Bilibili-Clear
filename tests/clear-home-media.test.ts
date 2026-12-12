import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

// Execute the actual modules with isolated DOM/network dependencies. These tests
// cover state transitions; they do not stand in for Bilibili/Safari integration.
const loadModule = (filename: string, imports: Record<string, unknown>, globals = {}) => {
  const source = readFileSync(
    path.resolve('registry/lib/components/style/clear-home', filename),
    'utf8',
  )
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exported: Record<string, any> = {}
  vm.runInNewContext(
    code,
    {
      exports: exported,
      module: { exports: exported },
      URL,
      URLSearchParams,
      Promise,
      AbortController,
      DOMException,
      console,
      require(id: string) {
        assert.ok(id in imports, `Unexpected dependency: ${id}`)
        return imports[id]
      },
      ...globals,
    },
    { filename },
  )
  return exported
}

class ElementStub extends EventTarget {
  classList = { add: () => undefined, remove: () => undefined, contains: () => true }
  parentElement: ElementStub | null = null
  isConnected = true
  textContent = ''
  tabIndex = 0
  matches() {
    return false
  }
  getClientRects() {
    return [{}]
  }
}

const origin = 'https://www.bilibili.com'
const environment = () => {
  let timerId = 0
  const timers = new Map<number, { callback: () => void; delay: number }>()
  const schedule = (callback: () => void, delay: number) => {
    const id = ++timerId
    timers.set(id, { callback, delay })
    return id
  }
  const cancel = (id: number) => {
    timers.delete(id)
  }
  const observers: Array<{ callback: () => void; active: boolean; disconnect: () => void }> = []
  const childListSubtree = (_target: unknown, callback: () => void) => {
    const observer = {
      callback,
      active: true,
      disconnect() {
        this.active = false
      },
    }
    observers.push(observer)
    callback()
    return [observer]
  }
  const makeDocument = (url: string) => {
    const document = Object.assign(new EventTarget(), {
      URL: url,
      body: new ElementStub(),
      head: new ElementStub(),
      documentElement: new ElementStub(),
      fullscreenElement: null,
      defaultView: { getComputedStyle: () => ({ display: 'block', visibility: 'visible' }) },
      result: null as ElementStub | null,
      querySelector(selector: string): ElementStub | null {
        if (selector.includes('lottery-result')) {
          return this.result
        }
        return null
      },
      querySelectorAll: () => [],
    })
    return document
  }
  const initial = makeDocument('about:blank')
  const iframe = Object.assign(new EventTarget(), {
    src: '',
    allow: '',
    contentDocument: initial,
    contentWindow: { cid: 123, location: { href: 'about:blank' } },
    getAttribute(name: string) {
      return name === 'src' ? this.src : null
    },
  })
  const window = {
    setTimeout: schedule,
    clearTimeout: cancel,
    setInterval: schedule,
    clearInterval: cancel,
  }
  return {
    iframe,
    timers,
    makeDocument,
    imports: {
      '@/core/observer': {
        childListSubtree,
      },
    },
    globals: { window, document: { hidden: false }, location: { origin }, clearTimeout: cancel },
    attach(document: ReturnType<typeof makeDocument>) {
      iframe.contentDocument = document
      iframe.contentWindow.location.href = document.URL
      iframe.dispatchEvent(new Event('load'))
    },
    mutation() {
      observers.filter(item => item.active).forEach(item => item.callback())
    },
    fireTimeout(delay: number) {
      for (const [id, timer] of [...timers]) {
        if (timer.delay === delay) {
          timers.delete(id)
          timer.callback()
        }
      }
    },
  }
}

test('lottery URL only accepts the official origin, path, business type and matching post', () => {
  const { getNativeLotteryDetailUrl } = loadModule('native-lottery.ts', { '@/core/observer': {} })
  const lottery = {
    id: '998',
    dynamicId: '123',
    nativeUrl: `${origin}/h5/lottery/result?business_type=1&business_id=123&extra=discard`,
  }
  assert.equal(
    getNativeLotteryDetailUrl(lottery),
    `${origin}/h5/lottery/result?business_type=1&business_id=123&isWeb=1`,
  )
  for (const nativeUrl of [
    'javascript:alert(1)',
    'https://www.bilibili.com.evil.test/h5/lottery/result?business_type=1&business_id=123',
    `${origin}/h5/lottery/result?business_type=1&business_id=456`,
    `${origin}/h5/lottery/result?business_type=999&business_id=123`,
    `${origin}/video/BV0000000001`,
  ]) {
    assert.equal(getNativeLotteryDetailUrl({ ...lottery, nativeUrl }), undefined)
  }
})

test('lottery frame stays loading for an empty SPA and releases its document on close', () => {
  const env = environment()
  const { mountNativeLotteryFrame } = loadModule('native-lottery.ts', env.imports, env.globals)
  const states: any[] = []
  const lottery = {
    id: '998',
    dynamicId: '123',
    nativeUrl: `${origin}/h5/lottery/result?business_type=1&business_id=123`,
  }
  const dispose = mountNativeLotteryFrame(env.iframe, lottery, {
    onState: state => states.push(state),
    onClose: () => undefined,
    onFocusBoundary: () => undefined,
  })
  const nativeDocument = env.makeDocument(env.iframe.src)
  env.attach(nativeDocument)
  assert.equal(states.at(-1).loaded, false)
  nativeDocument.result = Object.assign(new ElementStub(), { textContent: '抽奖详情' })
  env.mutation()
  assert.equal(states.at(-1).loaded, true)
  dispose()
  assert.equal(env.iframe.src, 'about:blank')
  assert.equal(env.timers.size, 0)
})
