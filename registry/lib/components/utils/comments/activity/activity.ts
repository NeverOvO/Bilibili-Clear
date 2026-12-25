import type { CommentReplyItem } from '@/components/utils/comment-apis'
import { normalizeUid } from '../author-info/identity'

export interface Post {
  uid: string
  id: string | HTMLElement
  author: string
  message: string
  time: number | string
  reply: boolean
}

interface ReplyData {
  member?: { mid?: unknown; uname?: unknown }
  mid?: unknown
  rpid_str?: unknown
  rpid?: unknown
  content?: { message?: unknown; pictures?: unknown }
  ctime?: unknown
}

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export const readPost = (item: CommentReplyItem, reply: boolean): Post | undefined => {
  // The page can recycle a thread without replacing the element or its original props.
  const host = item.element as HTMLElement & { __data?: ReplyData }
  const data: ReplyData | undefined = item.shadowDomEntry
    ? host.__data
    : item.frameworkSpecificProps
  const uid = normalizeUid(data ? (data.member?.mid ?? data.mid) : item.userId)
  if (!uid || (item.shadowDomEntry && !data)) {
    return undefined
  }
  const id = normalizeUid(data ? (data.rpid_str ?? data.rpid) : item.id)
  const message = text(data ? data.content?.message : item.content)
  const pictures = data?.content?.pictures
  const seconds = typeof data?.ctime === 'number' ? data.ctime : Number(text(data?.ctime))
  const timestamp = data ? seconds * 1000 : item.time
  return {
    uid,
    // When the ID is absent, different nodes must not merge just because their text matches.
    id: id || item.element,
    author: text(data ? data.member?.uname : item.userName) || `UID ${uid}`,
    message:
      message || (Array.isArray(pictures) && pictures.length ? '［图片］' : '［请查看原评论］'),
    time: timestamp > 0 && timestamp <= 8.64e15 ? timestamp : text(item.timeText),
    reply,
  }
}

interface Entry {
  post: Post
  countChanged: (count: number) => void
}

/** Each comment area owns its index. Pinned copies share an ID but keep their own buttons. */
export class ActivityIndex {
  private authors = new Map<string, Set<Entry>>()
  private pending = new Set<string>()

  constructor(private changed: (uid: string, posts: Post[]) => void) {}

  add(post: Post, countChanged: Entry['countChanged']) {
    const { uid } = post
    const entries = this.authors.get(uid) ?? new Set<Entry>()
    this.authors.set(uid, entries)
    const entry = { post, countChanged }
    entries.add(entry)
    this.schedule(uid)
    return () => {
      if (!entries.delete(entry)) {
        return
      }
      if (!entries.size) {
        this.authors.delete(uid)
      }
      this.schedule(uid)
    }
  }

  list(uid: string) {
    const unique = new Map<Post['id'], Post>()
    this.authors.get(uid)?.forEach(({ post }) => unique.set(post.id, post))
    return [...unique.values()]
  }

  // Coalesce a page of additions/removals. Only revisit authors whose comments changed.
  private schedule(uid: string) {
    if (this.pending.size === 0) {
      queueMicrotask(() => {
        const batch = this.pending
        this.pending = new Set()
        batch.forEach(author => {
          const posts = this.list(author)
          this.authors.get(author)?.forEach(entry => entry.countChanged(posts.length))
          this.changed(author, posts)
        })
      })
    }
    this.pending.add(uid)
  }
}
