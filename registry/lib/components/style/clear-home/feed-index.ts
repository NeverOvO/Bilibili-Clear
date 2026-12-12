import type { FollowingItem } from './following'

type Items = readonly FollowingItem[]
type Merge = (old: FollowingItem, incoming: FollowingItem) => FollowingItem
const order = (a: FollowingItem, b: FollowingItem) =>
  b.timestamp - a.timestamp || b.id.localeCompare(a.id)

/** Frozen snapshots trigger Vue once. The ID index and video set survive post-only updates. */
export const createFeedIndex = (merge: Merge) => {
  const positions = new Map<string, number>()
  const posts = new Map<string, FollowingItem>()
  const aids = new Set<number>()
  const bvids = new Set<string>()
  let current: Items
  let videos: FollowingItem[] = []
  const append = (item: FollowingItem, position: number) => {
    positions.set(item.id, position)
    if (item.kind === 'post') {
      posts.set(item.id, item)
    } else {
      const { video } = item
      if (video?.aid > 0 && video.bvid && !aids.has(video.aid) && !bvids.has(video.bvid)) {
        aids.add(video.aid)
        bvids.add(video.bvid)
        videos.push(item)
      }
    }
  }
  const read = (items: Items) => {
    if (items !== current) {
      positions.clear()
      posts.clear()
      aids.clear()
      bvids.clear()
      videos = []
      items.forEach(append)
      current = items
    }
    return { videos, posts }
  }
  const update = (items: Items, incoming: Iterable<FollowingItem>, detailsOnly = false) => {
    read(items)
    const changes = new Map<string, FollowingItem>()
    for (const item of incoming) {
      const previous = changes.get(item.id) ?? items[positions.get(item.id)]
      if (
        detailsOnly &&
        (previous?.kind !== 'post' ||
          previous.postContentRestricted ||
          previous.author.id !== item.author.id ||
          item.kind !== 'post')
      ) {
        continue
      }
      changes.set(item.id, previous ? merge(previous, item) : item)
    }
    if (!changes.size) {
      return items
    }
    const next = items.slice()
    const additions: FollowingItem[] = []
    let rebuild = false
    for (const item of changes.values()) {
      const position = positions.get(item.id)
      if (position === undefined) {
        additions.push(item)
      } else {
        const previous = next[position]
        rebuild ||=
          previous.timestamp !== item.timestamp || previous.kind !== 'post' || item.kind !== 'post'
        next[position] = item
      }
    }
    additions.sort(order)
    const tail = next[next.length - 1]
    if (rebuild || (tail && additions.length && order(tail, additions[0]) > 0)) {
      // Pinned, reordered or edited entries can invalidate ordering and video deduplication.
      next.push(...additions)
      next.sort(order)
      read(next)
    } else {
      for (const item of changes.values()) {
        if (positions.has(item.id)) {
          posts.set(item.id, item)
        }
      }
      if (additions.some(item => item.kind === 'video')) {
        videos = videos.slice()
      }
      for (const item of additions) {
        append(item, next.length)
        next.push(item)
      }
    }
    current = Object.freeze(next)
    return current
  }
  return { read, update }
}
