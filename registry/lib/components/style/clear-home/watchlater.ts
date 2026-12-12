import { getCsrf, getUID } from '@/core/utils'
import { watchlaterList } from '@/components/video/watchlater'

export interface WatchlaterSnapshot {
  count: number
  aids: number[]
}
export type WatchlaterChanges = Map<number, { queued: boolean; expiresAt: number }>
export interface WatchlaterBatchResult {
  added: number[]
  existing: number[]
  failed: { aid: number; message: string }[]
  cancelled: boolean
}
class WatchlaterError extends Error {
  constructor(
    message: string,
    public stopBatch = false,
  ) {
    super(message)
  }
}
interface PendingWatchlaterSnapshot {
  uid: string
  changes: Map<number, { queued: boolean }>
  signal?: AbortSignal
}
// Each in-flight reader remembers the last confirmed operation for each video.
const pendingSnapshots = new Set<PendingWatchlaterSnapshot>()
const requireAccount = (expected?: string) => {
  const uid = getUID() || ''
  if (!uid) {
    throw new WatchlaterError('请登录 B 站后使用稍后再看。', true)
  }
  if (expected && uid !== expected) {
    throw new WatchlaterError('登录账号已变化，请刷新页面后操作。', true)
  }
  return uid
}
const abortError = () => new DOMException('操作已取消', 'AbortError')
const reflectWatchlaterChange = (
  aid: number,
  queued: boolean,
  uid: string,
  signal?: AbortSignal,
) => {
  requireAccount(uid)
  if (signal?.aborted) {
    throw abortError()
  }
  for (const snapshot of pendingSnapshots) {
    if (snapshot.uid === uid && !snapshot.signal?.aborted) {
      snapshot.changes.set(aid, { queued })
    }
  }
  const index = watchlaterList.indexOf(aid)
  if (queued && index === -1) {
    watchlaterList.push(aid)
  } else if (!queued && index !== -1) {
    watchlaterList.splice(index, 1)
  }
}
const request = async (path: string, uid: string, signal?: AbortSignal, body?: URLSearchParams) => {
  requireAccount(uid)
  if (signal?.aborted) {
    throw abortError()
  }
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  let timedOut = false
  const timer = window.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, 12000)
  try {
    const response = await fetch(`https://api.bilibili.com/x/v2/history/toview/${path}`, {
      method: body ? 'POST' : 'GET',
      credentials: 'include',
      signal: controller.signal,
      ...(body ? { body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } } : {}),
    })
    requireAccount(uid)
    if (!response.ok) {
      throw new WatchlaterError(`稍后再看请求失败（HTTP ${response.status}），请稍后重试。`, true)
    }
    const json = await response.json()
    if (json?.code !== 0) {
      const detail = typeof json?.message === 'string' ? json.message : '请稍后重试'
      throw new WatchlaterError(
        `稍后再看操作失败：${detail}`,
        [-101, -111, -352, -412, -509].includes(json?.code) ||
          /上限|已满|频繁|登录|验证/.test(detail),
      )
    }
    return json.data
  } catch (error) {
    if (signal?.aborted) {
      throw abortError()
    }
    if (timedOut) {
      throw new WatchlaterError(
        body ? '请求超时，请刷新稍后再看列表确认结果。' : '读取稍后再看超时，请重试。',
        true,
      )
    }
    if (error instanceof WatchlaterError) {
      throw error
    }
    throw new WatchlaterError(
      body ? '请求中断，请刷新稍后再看列表确认结果。' : '无法读取稍后再看，请重试。',
      true,
    )
  } finally {
    window.clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}
export const fetchWatchlater = async (
  signal?: AbortSignal,
  recentChanges?: WatchlaterChanges,
): Promise<WatchlaterSnapshot> => {
  const uid = requireAccount()
  const snapshot: PendingWatchlaterSnapshot = { uid, changes: new Map(), signal }
  const now = Date.now()
  recentChanges?.forEach((change, aid) => {
    if (change.expiresAt > now) {
      snapshot.changes.set(aid, change)
    } else {
      recentChanges.delete(aid)
    }
  })
  pendingSnapshots.add(snapshot)
  try {
    const data = await request('web', uid, signal)
    requireAccount(uid)
    if (signal?.aborted) {
      throw abortError()
    }
    if (
      !data ||
      (data.list != null && !Array.isArray(data.list)) ||
      (data.list == null && Number(data.count) !== 0)
    ) {
      throw new WatchlaterError('稍后再看列表格式变化，请打开原版页面查看。', true)
    }
    const aids: number[] = [
      ...new Set<number>(
        (data.list || [])
          .map((item: any) => Number(item?.aid))
          .filter((aid: number) => Number.isSafeInteger(aid) && aid > 0),
      ),
    ]
    const total = Number(data.count)
    const count = Number.isSafeInteger(total) && total >= aids.length ? total : aids.length
    const sharedAids = new Set(aids)
    for (const [aid, change] of snapshot.changes) {
      // Only a read started with this exact change can acknowledge the write.
      if (sharedAids.has(aid) === change.queued && recentChanges?.get(aid) === change) {
        recentChanges.delete(aid)
      }
      if (change.queued) {
        sharedAids.add(aid)
      } else {
        sharedAids.delete(aid)
      }
    }
    watchlaterList.splice(0, watchlaterList.length, ...sharedAids)
    // Callers supplying local changes need the same reconciled list and count as the cache.
    return recentChanges
      ? { aids: [...sharedAids], count: count + sharedAids.size - aids.length }
      : { aids, count }
  } finally {
    pendingSnapshots.delete(snapshot)
  }
}
const pauseBetweenRequests = (signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }
    let timer: number
    const abort = () => {
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      reject(abortError())
    }
    // Native watch-later orders by addition time, with second-level timestamps. Keep each
    // addition in a separate second so a batch cannot fall back to an unstable tie order.
    timer = window.setTimeout(() => {
      signal?.removeEventListener('abort', abort)
      resolve()
    }, 1100)
    signal?.addEventListener('abort', abort, { once: true })
  })

/** Apply the cover button's explicit target state with a single request. */
export const setWatchlaterVideo = async (
  aid: number,
  queued: boolean,
  signal?: AbortSignal,
  expectedUid?: string,
): Promise<void> => {
  const uid = requireAccount(expectedUid)
  if (!Number.isSafeInteger(aid) || aid <= 0) {
    throw new WatchlaterError('视频编号无效，请刷新后重试。')
  }
  const csrf = getCsrf()
  if (!csrf) {
    throw new WatchlaterError('登录凭据已失效，请重新登录后重试。', true)
  }
  await request(
    queued ? 'add' : 'del',
    uid,
    signal,
    new URLSearchParams({ aid: String(aid), csrf }),
  )
  reflectWatchlaterChange(aid, queued, uid, signal)
}

export const addWatchlaterVideo = (aid: number, signal?: AbortSignal, expectedUid?: string) =>
  setWatchlaterVideo(aid, true, signal, expectedUid)

/** Only called by an explicit selection/day-add click. Never removes or clears existing entries. */
export const addWatchlaterBatch = async (
  videos: { aid: number; bvid: string; publishedAt: number }[],
  options: {
    signal?: AbortSignal
    recentChanges?: WatchlaterChanges
    onProgress?: (completed: number, total: number) => void
    onAdded?: (aid: number) => void
  } = {},
): Promise<WatchlaterBatchResult> => {
  const result: WatchlaterBatchResult = { added: [], existing: [], failed: [], cancelled: false }
  const uid = requireAccount()
  const unique = [
    ...new Map(
      videos
        .filter(video => Number.isSafeInteger(video.aid) && video.aid > 0)
        .map(video => [video.aid, video]),
    ).values(),
  ]
  if (!unique.length) {
    return result
  }
  const snapshot = await fetchWatchlater(options.signal, options.recentChanges)
  requireAccount(uid)
  const existing = new Set(snapshot.aids)
  result.existing = unique.filter(video => existing.has(video.aid)).map(video => video.aid)
  // The original page defaults to "最近添加" (new additions first). Submit newer
  // publications first and older ones last, so this batch appears oldest first there.
  // Existing entries keep their original position; do not delete/re-add them to sort.
  const pending = unique
    .filter(video => !existing.has(video.aid))
    .sort((a, b) => (Number(b.publishedAt) || 0) - (Number(a.publishedAt) || 0) || b.aid - a.aid)
  for (let index = 0; index < pending.length; index++) {
    const video = pending[index]
    try {
      requireAccount(uid)
      if (index > 0) {
        await pauseBetweenRequests(options.signal)
      }
      await addWatchlaterVideo(video.aid, options.signal, uid)
      result.added.push(video.aid)
      options.onAdded?.(video.aid)
      options.onProgress?.(
        result.added.length + result.existing.length + result.failed.length,
        unique.length,
      )
    } catch (error) {
      if (options.signal?.aborted) {
        result.cancelled = true
        result.failed.push(
          ...pending
            .slice(index)
            .map(item => ({ aid: item.aid, message: '操作已取消，请刷新列表确认添加结果。' })),
        )
        break
      }
      const message = error instanceof Error ? error.message : '添加失败，请重试。'
      result.failed.push({ aid: video.aid, message })
      if (!(error instanceof WatchlaterError) || error.stopBatch) {
        result.failed.push(
          ...pending
            .slice(index + 1)
            .map(item => ({ aid: item.aid, message: '批量添加已停止，请稍后重试。' })),
        )
        break
      }
    }
  }
  return result
}
