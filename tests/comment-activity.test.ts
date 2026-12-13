import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import {
  ActivityIndex,
  readPost,
} from '../registry/lib/components/utils/comments/activity/activity'
import { normalizeUid } from '../registry/lib/components/utils/comments/author-info/identity'

const tick = () => new Promise(resolve => setImmediate(resolve))
const post = (id: string, uid = '12', reply = false) => ({
  uid,
  id,
  author: '相同昵称',
  message: '相同内容',
  time: 0,
  reply,
})

test('activity batches changes by UID, counting replies and pinned duplicates once per area', async () => {
  const changes: string[] = []
  const first = new ActivityIndex((uid, items) => changes.push(`${uid}-${items.length}`))
  const other = new ActivityIndex(() => undefined)
  const counts: number[] = []
  const dropPin = first.add(post('10'), count => counts.push(count))
  const dropOriginal = first.add(post('10'), () => undefined)
  const dropReply = first.add(post('11', '12', true), () => undefined)
  first.add(post('12', '45'), () => undefined)
  other.add(post('77'), () => undefined)
  await tick()
  assert.deepEqual(changes, ['12-2', '45-1'])
  assert.deepEqual(counts, [2])
  assert.deepEqual(
    first.list('12').map(p => p.reply),
    [false, true],
  )
  assert.deepEqual(
    other.list('12').map(p => p.id),
    ['77'],
  )
  dropPin()
  dropPin()
  await tick()
  assert.equal(first.list('12').length, 2)
  dropOriginal()
  dropReply()
  await tick()
  assert.equal(first.list('12').length, 0)
  assert.equal(changes.at(-1), '12-0')
  assert.equal(other.list('12').length, 1)
})

test('a batch of 500 comments updates only affected authors once each', async () => {
  const changes: number[] = []
  const index = new ActivityIndex((_, items) => changes.push(items.length))
  const removes = Array.from({ length: 500 }, (_, i) =>
    index.add(post(String(i + 1), String((i % 5) + 1)), () => undefined),
  )
  await tick()
  assert.deepEqual(changes, [100, 100, 100, 100, 100])
  removes[1]()
  await tick()
  assert.deepEqual(changes, [100, 100, 100, 100, 100, 99])
})

test('activity reads live identities, preserves large IDs and falls back to text without fetching media', () => {
  const data = {
    member: { mid: '9223372036854775807', uname: ' 甲 ' },
    rpid_str: '9123372036854775807',
    content: { pictures: [{ img_src: 'https://example.org/no-load' }] },
    ctime: '42',
  }
  const item: any = { userId: '9', id: '3', timeText: '今天', content: '原文', element: {} }
  assert.equal(readPost(item, false).message, '原文')
  item.frameworkSpecificProps = data
  assert.deepEqual(readPost(item, true), {
    uid: data.member.mid,
    id: data.rpid_str,
    author: '甲',
    message: '［图片］',
    time: 42000,
    reply: true,
  })
  item.shadowDomEntry = {}
  assert.equal(readPost(item, false), undefined)
  item.element.__data = { member: { mid: 0 } }
  assert.equal(readPost(item, false), undefined)
  item.element.__data = { member: { mid: 456 }, content: { message: '新内容' }, ctime: {} }
  const latest = readPost(item, false)
  assert.equal(latest.uid, '456')
  assert.equal(latest.id, item.element)
  assert.equal(latest.message, '新内容')
})

const loadSource = (file: string, modules: Record<string, unknown>, globals: object) => {
  const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports: any = {}
  vm.runInNewContext(
    outputText,
    {
      exports,
      require: (key: string) => {
        assert.ok(key in modules, key)
        return modules[key]
      },
      ...globals,
    },
    { filename: file },
  )
  return exports
}

// Load the actual entry and dialog in a Node VM with a minimal event/DOM adapter.
class ElementStub extends EventTarget {
  children: ElementStub[] = []
  textContent = ''
  isConnected = true
  open = false
  parent?: ElementStub
  attributes = new Map<string, string>()
  setAttribute(key: string, value: string) {
    this.attributes.set(key, value)
  }
  append(...items: ElementStub[]) {
    items.forEach(item => {
      item.parent = this
      item.isConnected = true
    })
    this.children.push(...items)
  }
  after(item: ElementStub) {
    this.append(item)
  }
  replaceChildren(fragment: ElementStub) {
    this.children = fragment.children
  }
  showModal() {
    this.open = true
  }
  close() {
    this.open = false
    this.dispatchEvent(new Event('close'))
  }
  remove() {
    this.isConnected = false
    if (this.parent) {
      this.parent.children = this.parent.children.filter(x => x !== this)
    }
  }
}

const setup = () => {
  const body = new ElementStub()
  const network: string[] = []
  const block = () => network.push('unexpected request')
  const document = {
    body,
    createDocumentFragment: () => new ElementStub(),
    createElement: (tag: string) => {
      assert.ok(
        ['button', 'dialog', 'header', 'strong', 'p', 'ol', 'li', 'small'].includes(tag),
        tag,
      )
      const el = new ElementStub()
      el.isConnected = false
      return el
    },
  }
  let callbacks: any
  const modules: Record<string, any> = {
    '../author-info/identity': { normalizeUid },
    '@/components/define': { defineComponentMetadata: (value: any) => value },
    '@/core/shadow-root': { ShadowRootEvents: { Updated: 'update', Added: 'added' } },
    '@/components/utils/comment-apis': {
      forEachCommentItem: (pair: any) => {
        callbacks = pair
        return () => {
          callbacks = undefined
        }
      },
    },
  }
  const load = (file: string) =>
    loadSource(`registry/lib/components/utils/comments/activity/${file}.ts`, modules, {
      document,
      queueMicrotask,
      componentsTags: { utils: 'utils' },
      fetch: block,
      GM_xmlhttpRequest: block,
      XMLHttpRequest: block,
      Image: block,
    })
  modules['./activity'] = load('activity')
  modules['./dialog'] = load('dialog')
  const { component } = load('index')
  component.entry()
  return { body, network, component, callbacks: () => callbacks }
}

const comment = (parent: object, id: string, uid: string, content: string) => {
  const time = new ElementStub()
  const element = { isConnected: true, querySelector: () => time }
  return Object.assign(new EventTarget(), {
    parent,
    element,
    id,
    userId: uid,
    userName: '测试',
    content,
    replies: [] as any[],
    time,
  })
}

test('open from a reply, update the visible list, then remove the thread without network or stale controls', async () => {
  const { body, network, component, callbacks } = setup()
  const area = {}
  const first = comment(area, '1', '55', '<img src="external">')
  const second = comment(area, '2', '32', '其他人')
  const reply = comment(area, '3', '55', '楼中楼')
  second.replies = [reply]
  callbacks().added(first)
  callbacks().added(second)
  callbacks().added(second)
  await tick()
  assert.equal(first.time.children[0].textContent, '发言 2 次')
  assert.equal(reply.time.children.length, 1)
  assert.equal(reply.time.children[0].attributes.get('aria-haspopup'), 'dialog')
  assert.equal(second.time.children[0].textContent, '发言 1 次')
  reply.time.children[0].dispatchEvent(new Event('click'))
  const [dialog] = body.children
  assert.ok(dialog.open)
  const list = dialog.children[2]
  assert.deepEqual(
    list.children.map(child => child.children[1].textContent),
    [first.content, '楼中楼'],
  )
  second.replies = []
  second.dispatchEvent(new Event('repliesUpdate'))
  await tick()
  assert.equal(first.time.children[0].textContent, '发言 1 次')
  assert.equal(reply.time.children.length, 0)
  assert.equal(list.children.length, 1)
  callbacks().removed(first)
  await tick()
  assert.equal(body.children.length, 0)
  component.unload()
  assert.equal(callbacks(), undefined)
  assert.equal(second.time.children.length, 0)
  component.reload()
  callbacks().added(first)
  await tick()
  assert.equal(first.time.children.length, 1)
  component.unload()
  assert.deepEqual(network, [])
})

test('a late shadow timestamp and recycled thread replace the correct author without duplicate badges', async () => {
  const { callbacks, component, network } = setup()
  const area = {}
  const original = comment(area, '8', '90', '原评论')
  const thread: any = comment(area, '9', '90', '另一条')
  thread.element.__data = { member: { mid: '90' }, rpid_str: '9', content: { message: '另一条' } }
  let mounted = false
  const shadow = Object.assign(new EventTarget(), {
    querySelectorAsEntry: () => (mounted ? { querySelector: () => thread.time } : null),
    shadowRoot: { querySelector: () => null },
  })
  thread.shadowDomEntry = shadow
  callbacks().added(original)
  callbacks().added(thread)
  await tick()
  assert.equal(thread.time.children.length, 0)
  mounted = true
  shadow.dispatchEvent(new Event('added'))
  assert.equal(thread.time.children[0].textContent, '发言 2 次')
  thread.element.__data = { member: { mid: '40' }, rpid_str: '10', content: { message: '换人' } }
  shadow.dispatchEvent(new Event('update'))
  shadow.dispatchEvent(new Event('update'))
  await tick()
  assert.equal(original.time.children[0].textContent, '发言 1 次')
  assert.equal(thread.time.children.length, 1)
  assert.equal(thread.time.children[0].textContent, '发言 1 次')
  component.unload()
  shadow.dispatchEvent(new Event('update'))
  assert.equal(thread.time.children.length, 0)
  assert.deepEqual(network, [])
})

test('legacy comments include previews before expansion and remove only the detached pinned copy', () => {
  const base = 'src/components/utils/comment/areas/'
  class NodeStub {
    constructor(readonly id: string) {}
    matches(selector: string) {
      return selector === '.list-item.reply-wrap'
    }
    getAttribute() {
      return this.id
    }
    querySelector() {
      return { getAttribute: () => '567', textContent: '12' }
    }
  }
  class Item {
    constructor(data: object) {
      Object.assign(this, data)
    }
  }
  const pin = new NodeStub('42')
  const original = new NodeStub('42')
  const preview = new NodeStub('43')
  let mutate: (records: unknown[]) => void
  const globals = {
    HTMLElement: NodeStub,
    performance,
    lodash: { noop: () => undefined },
    dqa: (_: unknown, selector: string) =>
      selector === '.reply-box .reply-item' ? [preview] : [original, pin],
    dq: () => preview,
  }
  const modules: Record<string, any> = {
    '@/core/utils': { getRandomId: () => 1 },
    '@/core/observer': {
      childListSubtree: (_: unknown, callback: typeof mutate) => {
        mutate = callback
        return [{}]
      },
      childList: () => undefined,
    },
    '../comment-item': { CommentItem: Item },
    '../reply-item': { CommentReplyItem: Item },
  }
  modules['./base'] = loadSource(base + 'base.ts', modules, globals)
  modules['./dom'] = loadSource(base + 'dom.ts', modules, globals)
  const { CommentAreaV1 } = loadSource(base + 'v1.ts', modules, globals)
  const area = new CommentAreaV1({})
  area.observe()
  assert.equal(area.items.length, 2)
  assert.equal(area.items[0].replies[0].id, '43')
  mutate([{ addedNodes: [], removedNodes: [pin] }])
  assert.equal(area.items.length, 1)
  assert.equal(area.items[0].element, original)
})
