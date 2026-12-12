import type { FollowingItem } from './following'

/** A hit updates recency but never extends freshness. No eviction timers in hidden tabs. */
export const createFeedCache = <T>(capacity: number, ttl: number) => {
  const entries = new Map<string, { value: T; until: number }>()
  return {
    get(key: string) {
      const entry = entries.get(key)
      if (!entry) {
        return undefined
      }
      entries.delete(key)
      if (entry.until <= Date.now()) {
        return undefined
      }
      entries.set(key, entry)
      return entry.value
    },
    set(key: string, value: T) {
      entries.delete(key)
      entries.set(key, { value, until: Date.now() + ttl })
      if (entries.size > capacity) {
        entries.delete(entries.keys().next().value)
      }
    },
    delete: (key: string) => entries.delete(key),
    clear: () => entries.clear(),
  }
}

export const relations = createFeedCache<boolean>(1000, 60_000)
export const postDetails = createFeedCache<FollowingItem>(200, 5 * 60_000)
export const naturalSizes = createFeedCache<{ width: number; height: number }>(800, 30 * 60_000)
let account = ''
export const selectFeedAccount = (id: string) => {
  if (account !== id) {
    account = id
    relations.clear()
    postDetails.clear()
    naturalSizes.clear()
  }
}
