import { dqa } from './utils'
import { select } from './spin-query'
import { matchCurrentPage, playerUrls } from './utils/urls'
import { traceMutationCallback } from './performance/observer-diagnostics'

type ObserverTarget = string | Element[] | Element
type MutationObserverTarget = string | Node[] | Node
export const resolveTargets = <
  T extends ObserverTarget | MutationObserverTarget,
  ResultType = T extends ObserverTarget ? Element[] : Node[],
>(
  target: T,
): ResultType => {
  if (typeof target === 'string') {
    return dqa(target) as ResultType
  }
  if (Array.isArray(target)) {
    return target as ResultType
  }
  return [target] as ResultType
}

export const mutationObserve = (
  targets: Node[],
  config: MutationObserverInit,
  callback: MutationCallback,
) => {
  const target = targets[0]
  const scope = `${target instanceof Element ? target.tagName.toLowerCase() : 'node'}:${
    config.subtree ? 'subtree' : 'self'
  }:${config.attributes ? 'attributes' : 'children'}`
  const measuredCallback = traceMutationCallback(callback, scope)
  const observer = new MutationObserver(measuredCallback)
  targets.forEach(it => observer.observe(it, config))
  measuredCallback([], observer)
  return [observer, config] as const
}
/** 监听直接子元素
 * @param target 监听目标
 * @param callback 回调函数
 */
export const childList = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: true,
      subtree: false,
      attributes: false,
    },
    callback,
  )
/** 监听所有子孙元素
 * @param target 监听目标
 * @param callback 回调函数
 */
export const childListSubtree = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: true,
      subtree: true,
      attributes: false,
    },
    callback,
  )
/** 监听自身的HTML属性变化
 * @param target 监听目标
 * @param callback 回调函数
 */
export const attributes = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: false,
      subtree: false,
      attributes: true,
    },
    callback,
  )
/** 监听自身及其子孙元素的HTML属性变化
 * @param target 监听目标
 * @param callback 回调函数
 */
export const attributesSubtree = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: false,
      subtree: true,
      attributes: true,
    },
    callback,
  )
/** 监听自身的文本内容变化
 * @param target 监听目标
 * @param callback 回调函数
 */
export const characterData = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: false,
      subtree: false,
      attributes: false,
      characterData: true,
    },
    callback,
  )
/** 监听自身及其子孙元素的文本内容变化
 * @param target 监听目标
 * @param callback 回调函数
 */
export const characterDataSubtree = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: false,
      subtree: true,
      attributes: false,
      characterData: true,
    },
    callback,
  )
/** 监听指定目标上的所有变化, 包括自身及子孙元素的元素增减, 属性变化, 文本内容变化
 *
 * 若需要监听 `document.body` 上的, 请使用 allMutations
 * @param target 监听目标
 * @param callback 回调函数
 */
export const allMutationsOn = (target: MutationObserverTarget, callback: MutationCallback) =>
  mutationObserve(
    resolveTargets(target),
    {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    },
    callback,
  )

const everyNodesObserver: {
  observer: MutationObserver
  config: MutationObserverInit
  callbacks: MutationCallback[]
} = {
  observer: null,
  config: null,
  callbacks: [],
}
const measuredSubscribers = new WeakMap<MutationCallback, MutationCallback>()
/**
 * 监听 `document.body` 上的所有变化, 包括自身及子孙元素的元素增减, 属性变化, 文本内容变化
 * @param callback 回调函数
 */
export const allMutations = (callback: MutationCallback) => {
  if (!measuredSubscribers.has(callback)) {
    measuredSubscribers.set(callback, traceMutationCallback(callback, 'allMutations subscriber'))
  }
  if (!everyNodesObserver.observer) {
    const [observer, config] = allMutationsOn(document.body, (records, source) => {
      // A one-shot query may remove itself during dispatch.
      const subscribers = everyNodesObserver.callbacks.slice()
      for (const subscriber of subscribers) {
        const handler = measuredSubscribers.get(subscriber) ?? subscriber
        handler(records, source)
      }
    })
    everyNodesObserver.observer = observer
    everyNodesObserver.config = config
    everyNodesObserver.callbacks.push(callback)
    measuredSubscribers.get(callback)([], observer)
  } else {
    // Extensions use this list to unsubscribe by function identity.
    everyNodesObserver.callbacks.push(callback)
  }
  return everyNodesObserver
}

/** Subscribe only to future changes. The caller handles its own initial lookup. */
export const onDomMutation = (callback: () => void) => {
  const subscriber: MutationCallback = records => {
    if (records.length) {
      callback()
    }
  }
  const state = allMutations(subscriber)
  return () => {
    const index = state.callbacks.indexOf(subscriber)
    if (index < 0) {
      return
    }
    state.callbacks.splice(index, 1)
    if (!state.callbacks.length) {
      state.observer.disconnect()
      state.observer = null
    }
  }
}

export const intersectionObserve = (
  targets: Element[],
  config: IntersectionObserverInit,
  callback: IntersectionObserverCallback,
) => {
  const observer = new IntersectionObserver(callback, config)
  targets.forEach(it => observer.observe(it))
  return [observer, config] as const
}
/**
 * 监听元素进入视图内/变为可见
 * @param target 监听目标
 * @param callback 回调函数
 */
export const visible = (target: ObserverTarget, callback: IntersectionObserverCallback) =>
  intersectionObserve(resolveTargets(target), {}, callback)
/**
 * 监听元素进入指定容器内/变为可见
 * @param target 监听目标
 * @param container 容器
 * @param margin 检测边距
 * @param callback 回调函数
 */
export const visibleInside = (
  target: ObserverTarget,
  container: HTMLElement,
  margin: string,
  callback: IntersectionObserverCallback,
) =>
  intersectionObserve(
    resolveTargets(target),
    {
      root: container,
      rootMargin: margin,
    },
    callback,
  )

export const resizeObserve = (
  targets: Element[],
  config: ResizeObserverOptions,
  callback: ResizeObserverCallback,
) => {
  const observer = new ResizeObserver(callback)
  targets.forEach(it => observer.observe(it, config))
  return [observer, config] as const
}
/**
 * 监听元素自身的尺寸变化
 * @param target 监听目标
 * @param callback 回调函数
 */
export const sizeChange = (target: ObserverTarget, callback: ResizeObserverCallback) =>
  resizeObserve(
    resolveTargets(target),
    {
      box: 'border-box',
    },
    callback,
  )

const setupUrlChangeListener = lodash.once(() => {
  let lastUrl = document.URL
  const checkUrl = () => {
    if (lastUrl !== document.URL) {
      lastUrl = document.URL
      window.dispatchEvent(new CustomEvent('urlChange', { detail: lastUrl }))
    }
  }
  const { navigation } = window as Window & { navigation?: EventTarget }
  if (navigation?.addEventListener) {
    navigation.addEventListener('currententrychange', checkUrl)
  } else {
    // Older browsers expose no pushState event. Never subscribe to every DOM mutation
    // just to compare two URLs, especially while a feed is rendering or a video is playing.
    let poll: number | undefined
    const stop = () => {
      window.clearInterval(poll)
      poll = undefined
    }
    const sync = () => {
      if (document.hidden) {
        stop()
        return
      }
      checkUrl()
      poll ??= window.setInterval(checkUrl, 300)
    }
    window.addEventListener('popstate', checkUrl)
    window.addEventListener('hashchange', checkUrl)
    window.addEventListener('pagehide', stop)
    window.addEventListener('pageshow', sync)
    document.addEventListener('visibilitychange', sync)
    sync()
  }
})
/**
 * 监听 URL 变化
 * @param callback 回调函数
 * @param config 事件监听选项
 */
export const urlChange = (callback: (url: string) => void, config?: AddEventListenerOptions) => {
  setupUrlChangeListener()
  callback(document.URL)
  window.addEventListener('urlChange', () => callback(document.URL), config)
}

/** Watch the media area and its direct ancestry so replacing the player still triggers discovery. */
export const observeMediaTree = (doc: Document, callback: () => void) => {
  let root: Element
  let parents: Element[] = []
  const findRoot = () =>
    doc.querySelector('.bpx-player-video-area, .bilibili-player-video') ??
    doc.querySelector('.bpx-player-container, #bilibili-player') ??
    doc.body
  const bind = (observer: MutationObserver) => {
    observer.disconnect()
    root = findRoot()
    parents = []
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: root !== doc.body,
      ...(root !== doc.body ? { attributeFilter: ['src', 'data-cid', 'data-aid'] } : {}),
    })
    for (let node = root.parentElement; node; node = node.parentElement) {
      parents.push(node)
      observer.observe(node, { childList: true })
    }
  }
  const [observer] = mutationObserve([doc.body], { childList: true }, (records, source) => {
    if (!root || !root.isConnected || parents.some(node => !node.isConnected)) {
      bind(source)
    } else if (!records.some(record => record.target === root || root.contains(record.target))) {
      // Ignore unrelated siblings such as danmaku, recommendations and live comments.
      if (root.parentElement === parents[0]) {
        return
      }
      bind(source)
    } else if (
      !root.matches('.bpx-player-video-area, .bilibili-player-video') &&
      findRoot() !== root
    ) {
      bind(source)
    }
    callback()
  })
  return observer
}

const playerUpdates = new Map<() => void, (() => void) | undefined>()
const failedUpdates = new WeakSet<() => void>()
const runPlayerUpdate = (callback: () => void) => {
  try {
    callback()
    failedUpdates.delete(callback)
  } catch (error) {
    // A temporarily unavailable site API must not prevent media rebinding or cid detection.
    if (!failedUpdates.has(callback)) {
      failedUpdates.add(callback)
      console.warn('[Bilibili Clear] 播放器状态读取失败，将在下一次变化时重试。', error)
    }
  }
}
const startPlayerUpdates = lodash.once(() => {
  let observer: MutationObserver | undefined
  let timer: number | undefined
  let queued = false
  const update = () => {
    if (!queued) {
      queued = true
      queueMicrotask(() => {
        queued = false
        if (observer) {
          for (const listener of playerUpdates.keys()) {
            runPlayerUpdate(listener)
          }
        }
      })
    }
  }
  const stop = () => {
    observer?.disconnect()
    observer = undefined
    window.clearInterval(timer)
    timer = undefined
    for (const cleanup of playerUpdates.values()) {
      if (cleanup) {
        runPlayerUpdate(cleanup)
      }
    }
  }
  const sync = () => {
    if (!document.body || !matchCurrentPage(playerUrls)) {
      stop()
      return
    }
    observer ??= observeMediaTree(document, update)
    // Some players change only JS metadata. Share a low-frequency fallback while visible.
    if (document.hidden) {
      window.clearInterval(timer)
      timer = undefined
    } else {
      timer ??= window.setInterval(update, 1500)
    }
    update()
  }
  urlChange(sync)
  document.addEventListener('loadedmetadata', update, true)
  document.addEventListener('loadstart', update, true)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pagehide', stop)
  window.addEventListener('pageshow', sync)
  if (!document.body) {
    document.addEventListener('DOMContentLoaded', sync, { once: true })
  }
})

/** Page-lifetime adapters and cid detection share one source of player updates. */
export const onPlayerUpdate = (callback: () => void, cleanup?: () => void) => {
  startPlayerUpdates()
  playerUpdates.set(callback, cleanup)
  if (document.body && matchCurrentPage(playerUrls)) {
    runPlayerUpdate(callback)
  }
  return () => {
    if (playerUpdates.delete(callback)) {
      cleanup?.()
    }
  }
}

let cidHooked = false
export type VideoChangeCallback = (id: { aid: string; cid: string }) => void
/**
 * 监听视频的变化, 等待视频加载并开始监听后 resolve
 * @param callback 回调函数
 * @param config 事件监听选项
 * @returns 是否有视频存在
 */
export const videoChange = async (
  callback: VideoChangeCallback,
  config?: AddEventListenerOptions,
) => {
  if (!matchCurrentPage(playerUrls)) {
    return false
  }
  const cid = await select(() => unsafeWindow.cid || null)
  if (cid === null || config?.signal?.aborted || !matchCurrentPage(playerUrls)) {
    return false
  }
  const getId = () => ({
    aid: unsafeWindow.aid,
    cid: unsafeWindow.cid,
  })
  const fireEvent = () => {
    const detail = getId()
    const event = new CustomEvent('videoChange', { detail })
    window.dispatchEvent(event)
  }
  if (!cidHooked) {
    let lastCid = cid
    onPlayerUpdate(() => {
      const { cid: newCid } = getId()
      // b 站代码的神秘行为, 在更换 cid 时会临时改成一个数组, 做监听要忽略这种值
      if (Array.isArray(newCid)) {
        return
      }
      if (lastCid !== newCid && !lodash.isNil(newCid)) {
        lastCid = newCid
        fireEvent()
      }
    })
    cidHooked = true
  }
  callback(getId())
  window.addEventListener(
    'videoChange',
    (e: CustomEvent<ReturnType<typeof getId>>) => callback(e.detail),
    config,
  )
  return true
}
