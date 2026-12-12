import { onDomMutation, videoChange } from './observer'
import { bwpVideoFilter, waitForForeground } from './utils'

/** 轮询设置 */
export interface SpinQueryConfig {
  /** 最大重试次数 */
  maxRetry?: number
  /** 重试间隔(ms) */
  queryInterval?: number
}
const defaultConfig: Required<SpinQueryConfig> = {
  maxRetry: 15,
  queryInterval: 1000,
}
/**
 * 基本轮询器, 反复按照一定时间间隔(`config.queryInterval`)进行查询:
 * - 当达成条件时(`condition`返回`true`), 结束并返回目标对象
 * - 超过最大重试次数(`config.maxRetry`)时, 返回`null`
 * - 手动中断时(`condition`中调用`stop()`), 返回最近的一次查询得到的目标对象
 * @param query 查询目标
 * @param condition 判断目标是否符合完成查询的条件, 省略则直接将目标转为`Boolean`
 * @param config 轮询设置
 */
export const sq = <T>(
  query: () => T,
  condition: (
    /** 本轮查询的目标对象 */
    target: T,
    /** 调用此函数可立即中断轮询, 并返回此次的`target` */
    stop: () => void,
  ) => boolean = it => Boolean(it),
  config: SpinQueryConfig = defaultConfig,
) => {
  const combinedConfig: Required<SpinQueryConfig> = {
    ...defaultConfig,
    ...config,
  }
  return new Promise<T | null>((resolve, reject) => {
    let target: T | null = null
    let queryTimes = 0
    let stopped = false
    const stop = () => {
      stopped = true
      resolve(target)
    }
    const tryQuery = () => {
      if (stopped) {
        return
      }
      if (queryTimes > combinedConfig.maxRetry) {
        resolve(null)
        return
      }
      try {
        target = query()
        if (condition(target, stop) || stopped) {
          stop()
          return
        }
      } catch (error) {
        reject(error)
        return
      }
      queryTimes++
      setTimeout(() => {
        if (typeof document === 'undefined') {
          tryQuery()
        } else if (!stopped) {
          waitForForeground(tryQuery)
        }
      }, combinedConfig.queryInterval)
    }
    tryQuery()
  })
}

const pendingSelections = new Map<string, Promise<unknown>>()

// Only coalesce identical waits. A timed poll and a lazy subscription have different lifetimes.
const selectPromise = <T, R>(
  query: string | (() => T),
  selectDom: (selector: string) => T,
  wait: (read: () => T) => Promise<R>,
  kind: string,
): Promise<R> => {
  if (typeof query !== 'string') {
    return wait(query)
  }
  const key = `${kind}:${query}`
  const pending = pendingSelections.get(key)
  if (pending) {
    return pending as Promise<R>
  }
  const selector = bwpVideoFilter(query)
  const promise = wait(() => selectDom(selector)).finally(() => pendingSelections.delete(key))
  pendingSelections.set(key, promise)
  return promise
}

const waitForMutation = <T>(query: () => T, ready: (result: T) => boolean) =>
  new Promise<T>((resolve, reject) => {
    let unsubscribe: () => void
    const check = () => {
      try {
        const result = query()
        if (!ready(result)) {
          return false
        }
        resolve(result)
      } catch (error) {
        reject(error)
      }
      unsubscribe?.()
      return true
    }
    if (!check()) {
      unsubscribe = onDomMutation(check)
    }
  })

const pollKey = (kind: string, config?: SpinQueryConfig) =>
  `${kind}:${config?.maxRetry ?? defaultConfig.maxRetry}:${
    config?.queryInterval ?? defaultConfig.queryInterval
  }`

const present = (value: unknown) => value !== null && value !== undefined
const nonEmpty = (value: { length: number }) => value?.length > 0

/** 轮询单个目标，超时返回 null。 */
export const select = <T = Element>(query: string | (() => T | null), config?: SpinQueryConfig) =>
  selectPromise(
    query,
    selector => document.querySelector(selector) as T | null,
    read => sq(read, present, config),
    pollKey('one', config),
  )

/** 先查询一次，再按 DOM 变化等待目标，完成后移除监听。 */
export const selectLazy = <T = Element>(query: string | (() => T | null)) =>
  selectPromise(
    query,
    selector => document.querySelector(selector) as T | null,
    read => waitForMutation(read, present) as Promise<T>,
    'lazy',
  )

/** 轮询所有目标，超时返回空数组。 */
export const selectAll = <T extends { length: number } = Element[]>(
  query: string | (() => T),
  config?: SpinQueryConfig,
) =>
  selectPromise(
    query,
    selector => Array.from(document.querySelectorAll(selector)) as unknown as T,
    async read => (await sq(read, nonEmpty, config)) ?? ([] as unknown as T),
    pollKey('all', config),
  )

/** 在首批匹配元素出现后停止监听，空集合继续等待。 */
export const selectAllLazy = <T extends { length: number } = Element[]>(
  query: string | (() => T),
) =>
  selectPromise(
    query,
    selector => Array.from(document.querySelectorAll(selector)) as unknown as T,
    read => waitForMutation(read, nonEmpty),
    'lazy-all',
  )

/**
 * 轮询数组并在达到指定元素量后结束, 带有`length`属性的对象也可视为数组
 * @param query 任意返回数组的函数
 * @param targetCount 目标元素数量
 * @param config 轮询设置
 */
export const count = <T extends { length: number }>(
  query: () => T,
  targetCount: number,
  config?: SpinQueryConfig,
) => sq(query, array => array.length === targetCount, config)
// /**
//  * (兼容v1用) 轮询宿主`window`的jQuery, 直到其不为`undefined`
//  *
//  * **结束后不返回任何值, 请使用`unsafeWindow.$`**
//  * @param config 轮询设置
//  */
// export const unsafeJquery = async (
//   config?: SpinQueryConfig,
// ) => {
//   await sq(() => unsafeWindow.$, jq => jq !== undefined, config)
// }

let hasVideoPromiseCache: Promise<string>
/**
 * 等待视频加载, 可获取到 `cid` 时结束, 返回 `boolean` 值代表是否存在视频
 */
export const hasVideo = async () => {
  if (!hasVideoPromiseCache) {
    hasVideoPromiseCache = new Promise(resolve => videoChange(() => resolve(unsafeWindow.cid)))
  }
  const cid = await hasVideoPromiseCache
  return Boolean(cid)
}
