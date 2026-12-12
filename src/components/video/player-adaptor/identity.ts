import { onPlayerUpdate } from '@/core/observer'
import { matchCurrentPage, bangumiUrls } from '@/core/utils/urls'

type PlayerIds = { aid?: unknown; cid?: unknown; bvid?: unknown }
type Reader = (player: Window['player']) => PlayerIds | undefined

const readers = new Map<number, Reader>()
const syncIdentity = () => {
  const { player } = unsafeWindow
  if (!player) {
    return
  }
  const bangumi = matchCurrentPage(bangumiUrls)
  for (const version of bangumi ? [4] : [4, 3, 2]) {
    const input = readers.get(version)?.(player)
    if (!input || Array.isArray(input.cid) || Array.isArray(input.aid)) {
      continue
    }
    const aid = String(input.aid ?? '')
    const cid = String(input.cid ?? '')
    const bvid = typeof input.bvid === 'string' ? input.bvid : ''
    if (!/^[1-9]\d*$/.test(aid) || !/^[1-9]\d*$/.test(cid) || (!bangumi && !bvid)) {
      continue
    }
    if (unsafeWindow.aid !== aid || unsafeWindow.cid !== cid || unsafeWindow.bvid !== bvid) {
      Object.assign(unsafeWindow, { aid, cid, bvid })
    }
    return
  }
}

// Register all available adapters before reading. Always resolve the current SPA player.
const start = lodash.once(() => queueMicrotask(() => onPlayerUpdate(syncIdentity)))
export const watchPlayerIds = (version: 2 | 3 | 4, read: Reader) => {
  if (!readers.size && (unsafeWindow.aid || unsafeWindow.cid)) {
    return
  }
  readers.set(version, read)
  start()
}
