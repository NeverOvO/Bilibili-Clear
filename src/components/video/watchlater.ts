// 移除已观看: https://api.bilibili.com/x/v2/history/toview/del  viewed=true&csrf=csrf
// 清空: https://api.bilibili.com/x/v2/history/toview/clear  csrf=csrf

import { getCsrf, getUID } from '@/core/utils'
import { logError } from '@/core/utils/log'

export interface Rights {
  bp: number
  elec: number
  download: number
  movie: number
  pay: number
  hd5: number
  no_reprint: number
  autoplay: number
  ugc_pay: number
  is_cooperation: number
  ugc_pay_preview: number
}

export interface Owner {
  mid: number
  name: string
  face: string
}

export interface Stat {
  aid: number
  view: number
  danmaku: number
  reply: number
  favorite: number
  coin: number
  share: number
  now_rank: number
  his_rank: number
  like: number
  dislike: number
}

export interface Dimension {
  width: number
  height: number
  rotate: number
}
export interface Page {
  cid: number
  page: number
  from: string
  part: string
  duration: number
  vid: string
  weblink: string
  dimension: Dimension
}

export interface RawWatchlaterItem {
  aid: number
  videos: number
  tid: number
  tname: string
  copyright: number
  pic: string
  title: string
  pubdate: number
  ctime: number
  desc: string
  state: number
  attribute: number
  duration: number
  rights: Rights
  owner: Owner
  stat: Stat
  dynamic: string
  dimension: Dimension
  pages: Page[]
  cid: number
  progress: number
  add_at: number
  bvid: string
}
/** 稍后再看列表 */
export const watchlaterList: number[] = []

// Core widgets and the home feed both update this same reactive array.
let account: string | undefined
const pendingReads = new Set<Map<number, { queued: boolean }>>()

export const watchlaterAccount = () => {
  const uid = getUID()
  if (uid !== account) {
    if (account !== undefined || !uid) {
      watchlaterList.splice(0)
    }
    pendingReads.clear()
    account = uid
  }
  return uid
}

export const confirmWatchlaterChange = (aid: number, queued: boolean) => {
  for (const changes of pendingReads) {
    changes.set(aid, { queued })
  }
  const index = watchlaterList.indexOf(aid)
  if (queued && index === -1) {
    watchlaterList.push(aid)
  } else if (!queued && index !== -1) {
    watchlaterList.splice(index, 1)
  }
}

export const beginWatchlaterRead = () => {
  const changes = new Map<number, { queued: boolean }>()
  pendingReads.add(changes)
  return {
    changes,
    commit(aids: Set<number>) {
      if (!pendingReads.has(changes)) {
        return new Set(watchlaterList)
      }
      // Invalidate earlier reads only once a newer response has succeeded.
      for (const earlier of pendingReads) {
        if (earlier === changes) {
          break
        }
        pendingReads.delete(earlier)
      }
      for (const [aid, change] of changes) {
        if (change.queued) {
          aids.add(aid)
        } else {
          aids.delete(aid)
        }
      }
      watchlaterList.splice(0, watchlaterList.length, ...aids)
      return aids
    },
    close: () => pendingReads.delete(changes),
  }
}

/**
 * 获取稍后再看列表
 * @param raw 是否获取未转换过的数据列表
 */
export async function getWatchlaterList(): Promise<number[]>
export async function getWatchlaterList(raw: true): Promise<RawWatchlaterItem[]>
export async function getWatchlaterList(raw: false): Promise<number[]>
export async function getWatchlaterList(raw = false): Promise<number[] | RawWatchlaterItem[]> {
  const uid = watchlaterAccount()
  if (!uid) {
    console.warn('[稍后再看列表] 账号未登录')
    return []
  }
  const snapshot = beginWatchlaterRead()
  try {
    const api = 'https://api.bilibili.com/x/v2/history/toview/web'
    const { getJsonWithCredentials } = await import('@/core/ajax')
    if (watchlaterAccount() !== uid) {
      return []
    }
    const response = await getJsonWithCredentials(api)
    if (watchlaterAccount() !== uid) {
      return []
    }
    if (response.code !== 0) {
      logError(new Error(`获取稍后再看列表失败: ${response.message}`))
      return []
    }
    const rawList: RawWatchlaterItem[] = response.data.list ?? []
    const aids = snapshot.commit(new Set(rawList.map(item => item.aid)))
    return raw ? rawList.filter(item => aids.has(item.aid)) : [...aids]
  } finally {
    snapshot.close()
  }
}

/**
 * 切换稍后再看
 * @param aid av号
 * @param add 添加/删除
 */
export const updateWatchlater = async (aid: string | number, add?: boolean) => {
  const id = parseInt(aid.toString(), 10)
  const uid = watchlaterAccount()
  if (!uid || Number.isNaN(id)) {
    return false
  }
  if (add === undefined) {
    add = !watchlaterList.includes(id)
  }
  const api = add
    ? 'https://api.bilibili.com/x/v2/history/toview/add'
    : 'https://api.bilibili.com/x/v2/history/toview/del'
  const { postTextWithCredentials } = await import('@/core/ajax')
  if (watchlaterAccount() !== uid) {
    return false
  }
  const csrf = getCsrf()
  const responseText = await postTextWithCredentials(api, `aid=${aid}&csrf=${csrf}`)
  if (watchlaterAccount() !== uid) {
    return false
  }
  const response = JSON.parse(responseText) as {
    code: number
    message: string
  }
  if (response.code !== 0) {
    logError(new Error(`稍后再看操作失败: ${response.message}`))
    return false
  }
  confirmWatchlaterChange(id, add)
  return true
}

// Preserve the existing public Promise<void> contract for other widgets.
export const toggleWatchlater = async (aid: string | number, add?: boolean) => {
  await updateWatchlater(aid, add)
}

requestIdleCallback(() => {
  if (watchlaterAccount()) {
    getWatchlaterList()
  }
})
