import * as feedCache from '../registry/lib/components/style/clear-home/feed-cache'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const root = process.cwd()
const folder = 'registry/lib/components/style/clear-home/'
const tick = () => new Promise(resolve => setImmediate(resolve))
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const deferred = <T>() => {
  let resolve: (value: T) => void
  const promise = new Promise<T>(done => {
    resolve = done
  })
  return { promise, resolve: (value: T) => resolve(value) }
}
const load = (
  file: string,
  dependencies: Record<string, unknown>,
  globals: Record<string, unknown>,
) => {
  const source = readFileSync(path.join(root, folder, file), 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const module = { exports: {} as any }
  const context = vm.createContext({
    module,
    exports: module.exports,
    console,
    URL,
    URLSearchParams,
    AbortController,
    DOMException,
    setTimeout,
    clearTimeout,
    require(name: string) {
      if (!(name in dependencies)) {
        throw new Error(`Unmocked dependency: ${name}`)
      }
      return dependencies[name]
    },
    ...globals,
  })
  vm.runInContext(outputText, context, { filename: file })
  return module.exports
}
const timers = { setTimeout, clearTimeout }
const response = (data: unknown) => ({ ok: true, json: async () => ({ code: 0, data }) })
const bvid = 'BV1234567890'
const video = (pubTs: number = Math.floor(Date.now() / 1000)) => ({
  id_str: '1001',
  type: 'DYNAMIC_TYPE_AV',
  modules: {
    module_author: { mid: 2, pub_ts: pubTs, following: true, name: '<script>unsafe</script>' },
    module_dynamic: {
      major: {
        type: 'MAJOR_TYPE_ARCHIVE',
        archive: {
          aid: 7,
          bvid,
          title: '<img src=x onerror=alert(1)>',
          cover: 'javascript:alert(1)',
          duration_text: '06:54',
        },
      },
    },
  },
})

test('feed reads share identical work, cancel individually, and release failed entries', async () => {
  const read = load('feed-requests.ts', {}, {}).createFeedReadPool(1)
  const first = new AbortController()
  const other = new AbortController()
  const waiting = new AbortController()
  const responseGate = deferred<string>()
  let runs = 0
  let network: AbortSignal
  const start = (signal: AbortSignal) => {
    runs++
    network = signal
    return responseGate.promise
  }
  const one = read('1:page', first.signal, start)
  const two = read('1:page', other.signal, start)
  const queued = read('2:page', waiting.signal, start)
  assert.equal(runs, 1)
  first.abort()
  waiting.abort()
  await assert.rejects(one, { name: 'AbortError' })
  await assert.rejects(queued, { name: 'AbortError' })
  assert.equal(network.aborted, false)
  responseGate.resolve('loaded')
  assert.equal(await two, 'loaded')
  assert.equal(runs, 1)
  await assert.rejects(
    read('1:page', other.signal, async () => {
      throw new Error('request failed')
    }),
    /request failed/,
  )
  assert.equal(await read('1:page', other.signal, async () => 'retry'), 'retry')
})

test('a confirmed cursor batch cannot share login confirmation across batches or accounts', async () => {
  let uid = '1'
  let confirmations = 0
  const api = load(
    'following.ts',
    {
      './feed-cache': load('feed-cache.ts', {}, {}),
      './feed-requests': load('feed-requests.ts', {}, {}),
      '@/core/utils': { getUID: () => uid },
      '@/components/feeds/api': { getFeedsUrl: () => 'https://api.bilibili.com/feed' },
    },
    {
      window: timers,
      fetch: async (url: string) => {
        if (url.endsWith('/nav')) {
          confirmations++
          return response({ isLogin: true, mid: Number(uid) })
        }
        return response({ items: [], has_more: false, offset: '' })
      },
    },
  )
  const batch = new AbortController()
  await api.fetchFollowingPage('', batch.signal)
  await api.fetchFollowingPage('second', batch.signal)
  assert.equal(confirmations, 1)
  await api.fetchFollowingPage('third', new AbortController().signal)
  assert.equal(confirmations, 2)
  uid = '2'
  await assert.rejects(api.fetchFollowingPage('fourth', batch.signal), { kind: 'account-changed' })
})

test('feed blocks share an observer and release it with the last block', () => {
  let observations = 0
  let disconnects = 0
  let dispatch: (entries: object[]) => void
  const { observeFeedBlock } = load(
    'feed-window.ts',
    {
      '@/core/observer': {
        visibleInside: (
          _targets: unknown[],
          _root: object,
          _margin: string,
          notify: typeof dispatch,
        ) => {
          observations++
          dispatch = notify
          return [
            {
              observe: () => undefined,
              unobserve: () => undefined,
              disconnect: () => disconnects++,
            },
          ]
        },
      },
    },
    { IntersectionObserver: class {} },
  )
  const shell = {}
  const a = { closest: () => shell }
  const b = { closest: () => shell }
  const hits: string[] = []
  const stopA = observeFeedBlock(a, () => hits.push('a'))
  const stopB = observeFeedBlock(b, () => hits.push('b'))
  assert.equal(observations, 1)
  stopA()
  dispatch([{ target: a }, { target: b }])
  assert.deepEqual(hits, ['b'])
  assert.equal(disconnects, 0)
  stopB()
  assert.equal(disconnects, 1)
})

test('following feed rejects invalid dates and external cover URLs while preserving text as data', async () => {
  const invalid = video(1e308)
  invalid.id_str = '1002'
  let calls = 0
  const api = load(
    'following.ts',
    {
      './feed-cache': load('feed-cache.ts', {}, {}),
      './feed-requests': load('feed-requests.ts', {}, {}),
      '@/core/utils': { getUID: () => '1' },
      '@/components/feeds/api': { getFeedsUrl: () => 'https://api.bilibili.com/feed' },
    },
    {
      window: timers,
      fetch: async () =>
        ++calls === 1
          ? response({ isLogin: true, mid: 1 })
          : response({ items: [video(), invalid], has_more: false, offset: '' }),
    },
  )
  const page = await api.fetchFollowingPage()
  assert.equal(page.items.length, 1)
  assert.equal(page.items[0].video.cover, '')
  assert.equal(page.items[0].title, '<img src=x onerror=alert(1)>')
  assert.equal(page.items[0].url, `https://www.bilibili.com/video/${bvid}/`)
})

test('following feed rejects an account change during a cursor request', async () => {
  let uid = '1'
  let calls = 0
  const api = load(
    'following.ts',
    {
      './feed-cache': load('feed-cache.ts', {}, {}),
      './feed-requests': load('feed-requests.ts', {}, {}),
      '@/core/utils': { getUID: () => uid },
      '@/components/feeds/api': { getFeedsUrl: () => 'https://api.bilibili.com/feed' },
    },
    {
      window: timers,
      fetch: async () => {
        if (++calls === 1) {
          return response({ isLogin: true, mid: 1 })
        }
        uid = '9'
        return response({ items: [video()], has_more: false, offset: '' })
      },
    },
  )
  await assert.rejects(api.fetchFollowingPage(), { kind: 'account-changed' })
})

test('post hydration retains full paragraphs from array modules with null placeholders', async () => {
  const item = {
    id: '1001',
    kind: 'post',
    timestamp: Date.now(),
    author: { id: '2', name: 'UP', face: '' },
    title: '',
    text: '摘要',
    images: [],
    url: 'https://t.bilibili.com/1001',
  }
  const api = load(
    'following.ts',
    {
      './feed-cache': load('feed-cache.ts', {}, {}),
      './feed-requests': load('feed-requests.ts', {}, {}),
      '@/core/utils': { getUID: () => '1' },
      '@/components/feeds/api': {},
    },
    {
      window: timers,
      fetch: async () =>
        response({
          item: {
            id_str: item.id,
            type: 'DYNAMIC_TYPE_OPUS',
            modules: [
              { module_author: { mid: 2, pub_ts: item.timestamp / 1000 }, module_content: null },
              {
                module_author: null,
                module_content: {
                  paragraphs: [
                    { para_type: 1, text: { nodes: [{ words: { words: '完整第一段' } }] } },
                    { para_type: 1, text: { text: '第二段' } },
                  ],
                },
              },
            ],
          },
        }),
    },
  )
  const detail = await api.fetchFollowingPostDetail(item, '1')
  assert.equal(detail.text, '完整第一段\n\n第二段')
  assert.equal(detail.postContentStatus, 'resolved')
})

test('post folding is reversible, never merges unresolved bodies or image-only reactions across authors', () => {
  const { groupSuspectedPosts } = load('post-filter.ts', {}, {})
  const base = {
    id: '1',
    kind: 'post',
    timestamp: Date.now(),
    author: { id: '2' },
    title: '',
    text: '京东双11点击蓝链领取优惠券与红包',
    images: ['https://i0.hdslb.com/a.jpg'],
    postContentStatus: 'unavailable',
  }
  const unresolved = groupSuspectedPosts([base, { ...base, id: '2' }])
  assert.equal(unresolved.folded.length, 2)
  const reactions = groupSuspectedPosts([
    { ...base, text: '', postContentStatus: 'resolved' },
    { ...base, id: '3', author: { id: '3' }, text: '', postContentStatus: 'resolved' },
  ])
  assert.equal(reactions.visible.length, 2)
  const same = groupSuspectedPosts([
    { ...base, text: '京东点击领取红包。'.repeat(12), postContentStatus: 'resolved' },
    { ...base, id: '4', text: '京东点击领取红包。'.repeat(12), postContentStatus: 'resolved' },
  ])
  assert.equal(same.folded.length, 1)
  assert.equal(same.folded[0].items.length, 2)
})

const progressEnvironment = (savedRecords: any[] = []) => {
  let uid = '1'
  let observerCallback = () => undefined
  let media: any = null
  const saved = new Map<string, any>([
    ['bilibiliClear.watchProgress.v1.1', { version: 1, records: savedRecords }],
  ])
  const win = Object.assign(new EventTarget(), timers)
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', body: {} })
  const api = load(
    'progress.ts',
    {
      '@/core/utils': { getUID: () => uid, dq: () => media },
      '@/core/observer': {
        observeMediaTree: (_target: unknown, callback: () => void) => {
          observerCallback = callback
          callback()
          return { disconnect: () => undefined }
        },
        urlChange: (callback: () => void) => callback(),
        videoChange: () => undefined,
      },
    },
    {
      window: win,
      document: doc,
      location: new URL(`https://www.bilibili.com/video/${bvid}/`),
      unsafeWindow: { cid: 101 },
      GM_getValue: (key: string) => saved.get(key),
      GM_setValue: (key: string, value: any) => saved.set(key, value),
      fetch: async () => response({ bvid, pages: [{ page: 1, cid: 101 }] }),
    },
  )
  return {
    api,
    saved,
    doc,
    win,
    setUID: (value: string) => {
      uid = value
    },
    setMedia: (value: any) => {
      media = value
      observerCallback()
    },
  }
}
const progress = (position: number, duration: number, extras = {}) => ({
  bvid,
  cid: 101,
  page: 1,
  pages: 1,
  position,
  duration,
  source: 'local',
  updatedAt: Date.now() - 1000,
  completedParts: {},
  ...extras,
})

test('completion threshold preserves true position and only whole multi-part completion marks the cover', () => {
  const cases = [
    [progress(950, 1000), true, false],
    [progress(370, 400), false, false],
    [progress(371, 400), true, false],
    [progress(0, 10), false, false],
    [progress(400, 400), true, true],
    [progress(950, 1000, { pages: 2 }), false, false],
    [progress(950, 1000, { pages: 2, completedParts: { 2: 102 } }), true, false],
  ]
  for (const [record, completed, playbackEnded] of cases) {
    const environment = progressEnvironment([record])
    const store = environment.api.createProgressStore()
    const actual = store.get(bvid)
    assert.equal(actual.completed, completed)
    assert.equal(actual.playbackEnded, playbackEnded)
    assert.equal(actual.position, (record as any).position)
    store.dispose()
  }
})

test('progress lookup changes account without leaking another account stored records', () => {
  const env = progressEnvironment([progress(50, 400)])
  const store = env.api.createProgressStore()
  assert.equal(store.get(bvid).position, 50)
  env.setUID('2')
  assert.equal(store.get(bvid), undefined)
  env.setUID('1')
  assert.equal(store.get(bvid).position, 50)
  store.dispose()
})

class Media extends EventTarget {
  currentTime = 10
  duration = 400
  paused = false
  readyState = 4
  ended = false
}

test('closing a paused tab cannot restamp an old sample, but an intentional rewind is saved', async () => {
  const env = progressEnvironment()
  const media = new Media()
  media.duration = 900
  media.currentTime = 60
  env.setMedia(media)
  const store = env.api.createProgressStore()
  store.startTracking()
  await tick()
  media.dispatchEvent(new Event('timeupdate'))
  media.paused = true
  media.dispatchEvent(new Event('pause'))
  const key = 'bilibiliClear.watchProgress.v1.1'
  env.saved.set(key, { version: 1, records: [progress(480, 900, { updatedAt: Date.now() })] })
  env.doc.visibilityState = 'hidden'
  env.doc.dispatchEvent(new Event('visibilitychange'))
  media.dispatchEvent(new Event('timeupdate'))
  media.dispatchEvent(new Event('pause'))
  env.win.dispatchEvent(new Event('pagehide'))
  assert.equal(env.saved.get(key).records[0].position, 480)
  media.currentTime = 20
  media.dispatchEvent(new Event('timeupdate'))
  media.dispatchEvent(new Event('pause'))
  assert.equal(env.saved.get(key).records[0].position, 20)
  store.dispose()
})

test('a replacement media element cannot inherit readiness/completion evidence from the previous element', async () => {
  const env = progressEnvironment()
  const first = new Media()
  env.setMedia(first)
  const store = env.api.createProgressStore()
  store.startTracking()
  await tick()
  first.dispatchEvent(new Event('playing'))
  first.dispatchEvent(new Event('timeupdate'))
  assert.equal(store.get(bvid).position, 10)
  const next = new Media()
  next.paused = true
  next.readyState = 1
  next.currentTime = 399
  env.setMedia(next)
  await tick()
  next.dispatchEvent(new Event('timeupdate'))
  next.dispatchEvent(new Event('pause'))
  assert.equal(store.get(bvid).position, 10)
  assert.equal(store.get(bvid).completed, false)
  next.dispatchEvent(new Event('loadedmetadata'))
  next.dispatchEvent(new Event('playing'))
  next.dispatchEvent(new Event('timeupdate'))
  assert.equal(store.get(bvid).position, 399)
  assert.equal(store.get(bvid).completed, true)
  store.dispose()
})

const loadWatchlater = (ajax = {}, getUID = () => '1') =>
  load(
    path.relative(folder, 'src/components/video/watchlater.ts'),
    {
      '@/core/utils': { getUID, getCsrf: () => 'local-test-csrf' },
      '@/core/utils/log': { logError: () => undefined },
      '@/core/ajax': ajax,
    },
    { requestIdleCallback: () => undefined },
  ) as typeof import('../src/components/video/watchlater')

test('a late shared list cannot restore a confirmed removal or lose a concurrent addition', async () => {
  const old = deferred<unknown>()
  const api = loadWatchlater({
    getJsonWithCredentials: () => old.promise,
    postTextWithCredentials: async () => '{"code":0}',
  })
  const shared = api.watchlaterList
  shared.push(1, 2)
  const reading = api.getWatchlaterList(true)
  await tick()
  assert.equal(await api.updateWatchlater(2, false), true)
  assert.equal(await api.toggleWatchlater(3, true), undefined)
  old.resolve({ code: 0, data: { list: [{ aid: 1 }, { aid: 2 }, { aid: 4 }] } })
  assert.deepEqual(plain(await reading), [{ aid: 1 }, { aid: 4 }])
  assert.equal(api.watchlaterList, shared)
  assert.deepEqual(plain(shared), [1, 4, 3])
})

test('a later successful read wins, but a rejected toggle never hides an item', async () => {
  const old = deferred<unknown>()
  let count = 0
  const api = loadWatchlater({
    getJsonWithCredentials: () =>
      ++count === 1 ? old.promise : { code: 0, data: { list: [{ aid: 2 }] } },
    postTextWithCredentials: async () => '{"code":-1}',
  })
  const reading = api.getWatchlaterList()
  await tick()
  assert.deepEqual(plain(await api.getWatchlaterList()), [2])
  assert.equal(await api.updateWatchlater(2, false), false)
  old.resolve({ code: 0, data: { list: null, count: 0 } })
  assert.deepEqual(plain(await reading), [2])
  assert.deepEqual(plain(api.watchlaterList), [2])
})

test('a list and a toggle from another account cannot change the current account', async () => {
  const old = deferred<unknown>()
  const write = deferred<string>()
  let uid = '1'
  let writes = 0
  const api = loadWatchlater(
    {
      getJsonWithCredentials: () =>
        uid === '1' ? old.promise : { code: 0, data: { list: [{ aid: 2 }] } },
      postTextWithCredentials: () => {
        writes++
        return write.promise
      },
    },
    () => uid,
  )
  const reading = api.getWatchlaterList(true)
  const adding = api.updateWatchlater(7, true)
  await tick()
  uid = '2'
  await api.getWatchlaterList()
  old.resolve({ code: 0, data: { list: [{ aid: 3 }] } })
  write.resolve('{"code":0}')
  assert.deepEqual(plain(await reading), [])
  assert.equal(await adding, false)
  assert.deepEqual(plain(api.watchlaterList), [2])
  uid = ''
  assert.equal(await api.updateWatchlater(7, true), false)
  assert.deepEqual(plain(api.watchlaterList), [])
  assert.equal(writes, 1)
})

test('core and feed list reads both observe changes confirmed by the other entry point', async () => {
  const coreRead = deferred<unknown>()
  const feedRead = deferred<unknown>()
  const core = loadWatchlater({
    getJsonWithCredentials: () => coreRead.promise,
    postTextWithCredentials: async () => '{"code":0}',
  })
  const feed = load(
    'watchlater.ts',
    {
      '@/core/utils': { getCsrf: () => 'local-test-csrf' },
      '@/components/video/watchlater': core,
    },
    {
      window: timers,
      fetch: async (url: string) =>
        url.endsWith('/web') ? { ok: true, json: () => feedRead.promise } : response(null),
    },
  )
  const recent = new Map()
  const first = core.getWatchlaterList()
  await feed.setWatchlaterVideo(7, true)
  recent.set(7, { queued: true, expiresAt: Date.now() + 30000 })
  coreRead.resolve({ code: 0, data: { list: null, count: 0 } })
  assert.deepEqual(plain(await first), [7])
  const second = feed.fetchWatchlater(undefined, recent)
  await core.updateWatchlater(7, false)
  feedRead.resolve({ code: 0, data: { list: [{ aid: 7 }], count: 1 } })
  assert.deepEqual(plain(await second), { aids: [], count: 0 })
  assert.deepEqual(plain(core.watchlaterList), [])
})

test('an old watch-later snapshot cannot erase a confirmed single addition in the shared cache', async () => {
  const core = loadWatchlater()
  const shared = core.watchlaterList
  const old = deferred<unknown>()
  const api = load(
    'watchlater.ts',
    {
      '@/core/utils': { getUID: () => '1', getCsrf: () => 'local-test-csrf' },
      '@/components/video/watchlater': core,
    },
    {
      window: timers,
      fetch: async (url: string) =>
        url.endsWith('/web') ? { ok: true, json: () => old.promise } : response(null),
    },
  )
  const reading = api.fetchWatchlater()
  await api.addWatchlaterVideo(7)
  old.resolve({ code: 0, data: { count: 1, list: [{ aid: 6 }] } })
  assert.deepEqual(plain(await reading), { count: 1, aids: [6] })
  assert.deepEqual(plain(shared), [6, 7])
})

test('watch-later removal retries the same video and keeps other entries intact', async () => {
  const core = loadWatchlater()
  const shared = core.watchlaterList
  shared.push(9)
  const writes: string[] = []
  const api = load(
    'watchlater.ts',
    {
      '@/core/utils': { getUID: () => '1', getCsrf: () => 'local-test-csrf' },
      '@/components/video/watchlater': core,
    },
    {
      window: timers,
      fetch: async (url: string, options: RequestInit) => {
        assert.equal(options.method, 'POST')
        assert.equal(options.credentials, 'include')
        assert.deepEqual(Object.fromEntries(options.body as URLSearchParams), {
          aid: '7',
          csrf: 'local-test-csrf',
        })
        writes.push(new URL(url).pathname)
        return writes.length === 2
          ? { ok: true, json: async () => ({ code: -1, message: '稍后重试' }) }
          : response(null)
      },
    },
  )
  await api.setWatchlaterVideo(7, true)
  assert.deepEqual(plain(shared), [9, 7])
  await assert.rejects(api.setWatchlaterVideo(7, false), /稍后重试/)
  assert.deepEqual(plain(shared), [9, 7])
  await api.setWatchlaterVideo(7, false)
  assert.deepEqual(plain(shared), [9])
  await api.setWatchlaterVideo(7, true)
  assert.deepEqual(plain(shared), [9, 7])
  assert.deepEqual(
    writes,
    ['add', 'del', 'del', 'add'].map(action => `/x/v2/history/toview/${action}`),
  )
})

test('a watch-later list read started before a toggle cannot acknowledge the later removal', async () => {
  const core = loadWatchlater()
  const shared = core.watchlaterList
  shared.push(9)
  const recentChanges = new Map()
  const first = deferred<unknown>()
  let reads = 0
  const api = load(
    'watchlater.ts',
    {
      '@/core/utils': { getUID: () => '1', getCsrf: () => 'local-test-csrf' },
      '@/components/video/watchlater': core,
    },
    {
      window: timers,
      fetch: async (url: string) => {
        if (!url.endsWith('/web')) {
          return response(null)
        }
        reads++
        if (reads === 1) {
          return { ok: true, json: () => first.promise }
        }
        return reads === 2
          ? response({ count: 2, list: [{ aid: 9 }, { aid: 7 }] })
          : response({ count: 1, list: [{ aid: 9 }] })
      },
    },
  )
  const reading = api.fetchWatchlater(undefined, recentChanges)
  for (const queued of [true, false]) {
    await api.setWatchlaterVideo(7, queued)
    recentChanges.set(7, { queued, expiresAt: Date.now() + 30000 })
  }
  first.resolve({ code: 0, data: { count: 1, list: [{ aid: 9 }] } })
  const removed = { aids: [9], count: 1 }
  assert.deepEqual(plain(await reading), removed)
  assert.deepEqual(plain(await api.fetchWatchlater(undefined, recentChanges)), removed)
  assert.deepEqual(plain(shared), [9])
  assert.deepEqual(plain(await api.fetchWatchlater(undefined, recentChanges)), removed)
  assert.equal(recentChanges.size, 0)
})

test('watch-later batch skips existing items and submits latest publications first for native newest-add sorting', async () => {
  const submitted: number[] = []
  const api = load(
    'watchlater.ts',
    {
      '@/core/utils': { getUID: () => '1', getCsrf: () => 'local-test-csrf' },
      '@/components/video/watchlater': loadWatchlater(),
    },
    {
      window: {
        ...timers,
        setTimeout: (callback: () => void, delay: number) =>
          setTimeout(callback, delay === 1100 ? 0 : delay),
      },
      fetch: async (url: string, options: any) => {
        if (url.endsWith('/web')) {
          return response({ count: 1, list: [{ aid: 9 }] })
        }
        submitted.push(Number(options.body.get('aid')))
        return response(null)
      },
    },
  )
  const result = await api.addWatchlaterBatch([
    { aid: 7, bvid, publishedAt: 100 },
    { aid: 8, bvid: 'BV1234567891', publishedAt: 200 },
    { aid: 9, bvid: 'BV1234567892', publishedAt: 300 },
  ])
  assert.deepEqual(submitted, [8, 7])
  assert.deepEqual(plain(result), { added: [8, 7], existing: [9], failed: [], cancelled: false })
})

test('feed caches evict by recent use, do not extend TTL and reset on account changes', t => {
  let time = 10
  t.mock.method(Date, 'now', () => time)
  const cache = feedCache.createFeedCache<boolean>(2, 50)
  cache.set('a', false)
  cache.set('b', true)
  time = 40
  assert.equal(cache.get('a'), false)
  cache.set('c', true)
  assert.equal(cache.get('b'), undefined)
  time = 60
  assert.equal(cache.get('a'), undefined)
  assert.equal(cache.get('c'), true)
  feedCache.selectFeedAccount('1')
  feedCache.relations.set('2', true)
  feedCache.naturalSizes.set('cover', { width: 5, height: 3 })
  feedCache.selectFeedAccount('9')
  assert.equal(feedCache.naturalSizes.get('cover'), undefined)
  assert.equal(feedCache.relations.get('2'), undefined)
})

test('width changes rebuild at most one offscreen block per frame and skip removed blocks', () => {
  const frames: Array<() => void> = []
  let resize: (entries: unknown[]) => void
  const observer = {
    observe: () => undefined,
    unobserve: () => undefined,
    disconnect: () => undefined,
  }
  const { observeFeedBlock, invalidateFeedBlock } = load(
    'feed-window.ts',
    {
      '@/core/observer': {
        visibleInside: () => [observer],
        sizeChange(_targets, callback) {
          resize = callback
          return [observer]
        },
      },
    },
    {
      IntersectionObserver: class {},
      ResizeObserver: class {},
      requestAnimationFrame: (callback: () => void) => frames.push(callback),
      cancelAnimationFrame: () => undefined,
    },
  )
  const shell = {}
  const elements = [1, 2, 3].map(() => ({ closest: () => shell }))
  const called: number[] = []
  const off = elements.map((element, index) =>
    observeFeedBlock(
      element,
      () => undefined,
      () => {
        called.push(index)
        return true
      },
    ),
  )
  resize(elements.map(target => ({ target, contentRect: { width: 700 } })))
  assert.equal(frames.length, 1)
  frames.shift()()
  assert.deepEqual(called, [0])
  off[1]()
  frames.shift()()
  assert.deepEqual(called, [0, 2])
  invalidateFeedBlock(elements[0])
  frames.shift()()
  assert.deepEqual(called, [0, 2, 0])
  off[0]()
  off[2]()
})

test('hidden native previews pause without touching controls, audible videos or header media', () => {
  const doc = new EventTarget()
  const makePreview = (muted: boolean, controls: boolean, matches = true) => ({
    muted,
    controls,
    autoplay: true,
    preload: 'auto',
    paused: false,
    matches: () => matches,
    getAttribute: () => 'auto',
    setAttribute(_name: string, value: string) {
      this.preload = value
    },
    pause() {
      this.paused = true
    },
  })
  const preview = makePreview(true, false)
  const others = [
    makePreview(false, false),
    makePreview(true, true),
    makePreview(true, false, false),
  ]
  const { pauseHomePreviews } = load(
    'native-home.ts',
    {},
    {
      document: Object.assign(doc, { querySelectorAll: () => [preview, ...others] }),
    },
  )
  const restore = pauseHomePreviews()
  assert.equal(preview.paused, true)
  assert.equal(preview.preload, 'none')
  assert.equal(preview.autoplay, false)
  assert.ok(others.every(item => !item.paused && item.autoplay && item.preload === 'auto'))
  restore()
  assert.equal(preview.autoplay, true)
  assert.equal(preview.preload, 'auto')
})
