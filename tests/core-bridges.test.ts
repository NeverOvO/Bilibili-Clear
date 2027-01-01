import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const tick = () => new Promise(resolve => setImmediate(resolve))
const load = (file: string, globals: Record<string, unknown>) => {
  const source = readFileSync(file, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const module = { exports: {} as any }
  vm.runInNewContext(
    outputText,
    { module, exports: module.exports, ...globals },
    { filename: file },
  )
  return module.exports
}

test('long frame diagnostics preserve timing without collecting script identity', () => {
  const records: { event: string; detail: any }[] = []
  let deliver: (list: any) => void
  let disconnected = false
  class FrameObserver {
    static supportedEntryTypes = ['long-animation-frame']
    constructor(callback: typeof deliver) {
      deliver = callback
    }
    observe(options: { type: string }) {
      assert.equal(options.type, 'long-animation-frame')
    }
    disconnect() {
      disconnected = true
    }
  }
  const api = load('src/core/performance/home-snapshot-diagnostics.ts', {
    document: Object.assign(new EventTarget(), { hidden: false }),
    PerformanceObserver: FrameObserver,
  })
  const stop = api.startHomeSnapshotDiagnostics(
    (event: string, detail: any) => records.push({ event, detail }),
    false,
  )
  deliver({
    getEntries: () => [
      { startTime: 50, duration: 70 },
      {
        startTime: 100,
        duration: 300,
        scripts: [
          { duration: 64, forcedStyleAndLayoutDuration: 40, sourceURL: 'private-source' },
          { duration: 90, forcedStyleAndLayoutDuration: 2 },
        ],
      },
    ],
  })
  const frames = records.filter(record => record.event === 'home-long-frame')
  assert.equal(frames.length, 1)
  assert.equal(frames[0].detail.longestScriptMs, 90)
  assert.equal(frames[0].detail.forcedLayoutMs, 42)
  assert.equal(JSON.stringify(records).includes('private-source'), false)
  stop()
  assert.equal(disconnected, true)
})

const selectionHarness = () => {
  const callbacks = new Set<() => void>()
  let matches: string[] = []
  const api = load('src/core/spin-query.ts', {
    document: {
      querySelector: () => matches[0] ?? null,
      querySelectorAll: () => matches,
    },
    setTimeout,
    require: (id: string) =>
      id === './observer'
        ? {
            onDomMutation(callback: () => void) {
              callbacks.add(callback)
              return () => callbacks.delete(callback)
            },
          }
        : { bwpVideoFilter: (selector: string) => selector, waitForForeground: fn => fn() },
  })
  return {
    api,
    callbacks,
    update(items: string[]) {
      matches = items
      callbacks.forEach(callback => callback())
    },
  }
}

test('lazy selections share work, survive an empty result and release their subscriptions', async () => {
  const { api, callbacks, update } = selectionHarness()
  const first = api.selectLazy('.item')
  const all = api.selectAllLazy('.item')
  assert.equal(first, api.selectLazy('.item'))
  assert.equal(await api.select('.item', { maxRetry: 0, queryInterval: 0 }), null)
  update([])
  assert.equal(callbacks.size, 2)
  update(['first', 'second'])
  assert.equal(await first, 'first')
  assert.deepEqual(Array.from(await all), ['first', 'second'])
  assert.equal(callbacks.size, 0)
  assert.equal(await api.selectLazy('.item'), 'first')
  assert.equal(callbacks.size, 0)
})

test('a failing DOM lookup and an explicit polling stop both terminate their work', async () => {
  const { api, callbacks, update } = selectionHarness()
  let attempts = 0
  const result = api.selectLazy(() => {
    if (++attempts > 1) {
      throw new Error('lookup failed')
    }
    return null
  })
  update([])
  await assert.rejects(result, /lookup failed/)
  assert.equal(callbacks.size, 0)
  let polls = 0
  const value = await api.sq(
    () => ++polls,
    (_target: number, stop: () => void) => {
      stop()
      return false
    },
    { queryInterval: 0 },
  )
  assert.equal(value, 1)
  await new Promise(resolve => setTimeout(resolve, 5))
  assert.equal(polls, 1)
})

test('default registration batches writes while respecting migration protection and listeners', () => {
  const writes: string[] = []
  const notifications: number[] = []
  const settings = { components: { enabled: false } }
  let writable = true
  const api = load('src/core/settings/listener.ts', {
    GM_setValue: (key: string) => writes.push(key),
    require: (name: string) =>
      name === './read'
        ? {
            canPersistSettingsGroup: () => writable,
            persistSettingsEdits: (key: string) => writes.push(key),
          }
        : { settingsInternalState: { settingsLoaded: true, internalSettings: settings } },
  })
  api.registeredListeners.set('components', [(value: number) => notifications.push(value)])
  const change = (value: number) =>
    api.settingsChangedHandler(value, undefined, 'components', ['components'])
  api.batchSettingsWrites(() => {
    change(1)
    api.batchSettingsWrites(() => change(2))
    assert.deepEqual(writes, [])
  })
  assert.deepEqual(writes, ['components'])
  assert.deepEqual(notifications, [1, 2])
  change(3)
  writable = false
  api.batchSettingsWrites(() => change(4))
  assert.deepEqual(writes, ['components', 'components'])
})

const storageHarness = () => {
  let receive: (event: any) => void
  let sequence = 0
  const sent: any[] = []
  const timers = new Map<number, () => void>()
  const frame = { postMessage: (message: any) => sent.push(message) }
  let select = async (): Promise<any> => ({ contentWindow: frame })
  const api = load('src/core/local-storage.ts', {
    window: {
      addEventListener: (_: string, callback: typeof receive) => {
        receive = callback
      },
    },
    setTimeout: (callback: () => void) => {
      const id = ++sequence
      timers.set(id, callback)
      return id
    },
    clearTimeout: (id: number) => timers.delete(id),
    require: (name: string) =>
      name === './spin-query'
        ? { select: () => select() }
        : {
            getRandomId: () => `request-${++sequence}`,
            deleteValue: (items: any[], predicate: (item: any) => boolean) => {
              const index = items.findIndex(predicate)
              if (index >= 0) {
                items.splice(index, 1)
              }
            },
          },
  }).crossOriginLocalStorage
  return {
    api,
    sent,
    frame,
    timers,
    select: (callback: typeof select) => {
      select = callback
    },
    receive: (event: any) => receive(event),
    expire: () => {
      ;[...timers.values()].forEach(callback => callback())
      timers.clear()
    },
  }
}

test('importing an advertised JSON file never executes JavaScript expressions', async () => {
  let input = '{"safe":true}'
  const marker = { executed: false }
  const api = load('src/core/external-input/index.ts', {
    console: { error: () => undefined },
    marker,
    require: (name: string) =>
      name === '@/core/file-picker' ? { pickFile: async () => [{ text: async () => input }] } : {},
  })
  assert.equal((await api.parseExternalInput()).safe, true)
  input = '(marker.executed = true, {safe: false})'
  assert.equal(await api.parseExternalInput(), null)
  assert.equal(marker.executed, false)
})

test('cross-origin storage accepts replies only from the selected official frame', async () => {
  const h = storageHarness()
  let settled = false
  const promise = h.api.getItem('search_history').then((value: unknown) => {
    settled = true
    return value
  })
  await tick()
  const data = { type: 'COLS_RES', id: h.sent[0].id, value: 'history' }
  h.receive({ data: null, origin: 'https://s1.hdslb.com', source: h.frame })
  h.receive({ data, origin: 'https://evil.example', source: h.frame })
  h.receive({ data, origin: 'https://s1.hdslb.com', source: {} })
  await tick()
  assert.equal(settled, false)
  h.receive({ data, origin: 'https://s1.hdslb.com', source: h.frame })
  assert.equal(await promise, 'history')
  assert.equal(h.timers.size, 0)
})

test('missing storage frames reject promptly and expired writes are never sent late', async () => {
  const missing = storageHarness()
  missing.select(async () => null)
  await assert.rejects(missing.api.keys('test'), /iframe not found/)
  assert.equal(missing.timers.size, 0)
  const h = storageHarness()
  let ready: (frame: unknown) => void
  h.select(
    () =>
      new Promise(resolve => {
        ready = resolve
      }),
  )
  const pending = assert.rejects(h.api.setItem('key', 'value'), /timed out/)
  h.expire()
  await pending
  ready({ contentWindow: h.frame })
  await tick()
  assert.equal(h.sent.length, 0)
})

test('storage listener registration failure removes the listener and its timeout', async () => {
  const h = storageHarness()
  h.select(async () => {
    throw new Error('frame gone')
  })
  await assert.rejects(
    h.api.addStorageListener('key', () => assert.fail('stale callback')),
    /frame gone/,
  )
  assert.equal(h.timers.size, 0)
})

test('page title preserves native words and counters through SPA transitions and cleanup', () => {
  const api = load('src/core/page-title.ts', {})
  const target = { title: '哔哩哔哩 (゜-゜)つロ 干杯~-bilibili' }
  const original = target.title
  api.appendClearPageTitle(target)
  assert.equal(target.title, `${original} Clear`)
  api.appendClearPageTitle(target)
  assert.equal(api.getOriginalPageTitle(target), original)
  target.title = `(2) ${target.title}`
  api.appendClearPageTitle(target)
  assert.equal(target.title, `(2) ${original} Clear`)
  target.title = target.title.replace('(2)', '(3)')
  api.appendClearPageTitle(target)
  assert.equal(target.title, `(3) ${original} Clear`)
  target.title = 'New video called Clear'
  api.appendClearPageTitle(target)
  assert.equal(target.title, 'New video called Clear Clear')
  api.restoreOriginalPageTitle(target)
  assert.equal(target.title, 'New video called Clear')
  target.title = ''
  api.appendClearPageTitle(target)
  assert.equal(target.title, '')
})

test('early homepage guard fails open and cancels pending document attachment', () => {
  const classes = new Set<string>()
  let sequence = 0
  const timers = new Map<number, { callback: () => void; delay: number }>()
  const root = {
    classList: {
      add: (name: string) => classes.add(name),
      remove: (name: string) => classes.delete(name),
    },
    appendChild: () => undefined,
  }
  const target: any = {
    documentElement: root,
    head: { appendChild: () => undefined },
    createElement: () => ({
      remove: () => undefined,
      append: () => undefined,
      appendChild: () => undefined,
      setAttribute: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  }
  const windowMock = {
    top: 1,
    self: 1,
    setTimeout: (callback: () => void, delay: number) => {
      const id = ++sequence
      timers.set(id, { callback, delay })
      return id
    },
    clearTimeout: (id: number) => timers.delete(id),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }
  const api = load('src/client/clear-home-bootstrap.ts', {
    document: target,
    window: windowMock,
    location: { hostname: 'www.bilibili.com', pathname: '/' },
    GM_getValue: (key: string) =>
      key === 'components'
        ? { clearHome: { enabled: true, options: { mode: '关注极简' } } }
        : undefined,
    require: (name: string) =>
      name.includes('diagnostics')
        ? { recordHomeGuardFrame: () => undefined, recordHomeStartup: () => undefined }
        : { default: '/* guard */' },
  })
  api.startClearHomeBootstrap()
  assert.equal(classes.has('clear-home-booting'), true)
  api.finishClearHomeBootstrap()
  target.documentElement = null
  api.startClearHomeBootstrap()
  const lateAttach = [...timers.values()].find(item => item.delay === 16).callback
  api.finishClearHomeBootstrap()
  target.documentElement = root
  lateAttach()
  assert.equal(classes.size, 0)
  assert.equal(timers.size, 0)
  api.startClearHomeBootstrap()
  const timeout = [...timers.values()].find(item => item.delay === 12000)
  assert.ok(timeout)
  timeout.callback()
  assert.equal(classes.size, 0)
  assert.equal(timers.size, 0)
  api.startClearHomeBootstrap()
  assert.equal(timers.size, 0)
  assert.equal(api.isClearHomeBootstrapBypassed(), true)
})

test('distribution metadata shares one update channel and version exceeds the previous beta', () => {
  const common = JSON.parse(readFileSync('src/client/common.meta.json', 'utf8'))
  const manifest = JSON.parse(readFileSync('src/core/distribution-manifest.json', 'utf8'))
  const { Version } = load('src/core/version.ts', { require: () => ({}) })
  assert.equal(new Version(common.version).greaterThan(new Version('4.3.0.2')), true)
  assert.equal(new Version(common.version).greaterThan(new Version('4.3.1')), true)
  assert.ok(['master', 'beta'].includes(manifest.branch))
  for (const file of [
    'src/client/bilibili-evolved.meta.json',
    'src/client/bilibili-evolved.preview.meta.json',
  ]) {
    const metadata = JSON.parse(readFileSync(file, 'utf8'))
    assert.equal(
      metadata.updateURL,
      `https://raw.githubusercontent.com/NeverOvO/Bilibili-Clear/${manifest.branch}/dist/bilibili-clear.user.js`,
    )
    assert.equal(metadata.downloadURL, metadata.updateURL)
  }
  assert.ok(common.icon.includes(`/Bilibili-Clear/${manifest.branch}/`))
  assert.ok(common.icon64.includes(`/Bilibili-Clear/${manifest.branch}/`))
})

test('document-start waits for head even when the html element does not exist yet', async () => {
  const doc = { head: null, documentElement: null }
  let fire: () => void
  let disconnected = 0
  const life = load('src/core/life-cycle.ts', {
    document: doc,
    require: () => ({
      childListSubtree(target, callback) {
        assert.equal(target, doc)
        fire = () =>
          callback([], {
            disconnect() {
              disconnected++
            },
          })
        fire()
      },
    }),
  })
  const result = life.headLoaded(() => 'ready')
  assert.equal(disconnected, 0)
  doc.head = {}
  fire()
  assert.equal(await result, 'ready')
  assert.equal(disconnected, 1)
})
