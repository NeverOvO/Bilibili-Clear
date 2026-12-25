import { defineComponentMetadata } from '@/components/define'
import { forEachCommentItem } from '@/components/utils/comment-apis'
import type { CommentArea, CommentItem, CommentReplyItem } from '@/components/utils/comment-apis'
import { ShadowRootEvents } from '@/core/shadow-root'
import { ActivityIndex, readPost } from './activity'
import type { Post } from './activity'
import { showActivity } from './dialog'

const name = 'commentActivity'
const mounted = new Map<CommentItem, () => void>()
const areas = new WeakMap<CommentArea, ActivityIndex>()
let unsubscribe: (() => void) | undefined
let viewer: (ReturnType<typeof showActivity> & { index: ActivityIndex; uid: string }) | undefined

const getIndex = (area: CommentArea) => {
  const existing = areas.get(area)
  if (existing) {
    return existing
  }
  const index = new ActivityIndex((uid, posts) => {
    if (viewer?.index === index && viewer.uid === uid && viewer.dialog.open) {
      viewer.render(posts)
    }
  })
  areas.set(area, index)
  return index
}

const openList = (index: ActivityIndex, uid: string) => {
  const posts = index.list(uid)
  if (!posts.length) {
    return
  }
  viewer?.dialog.close()
  const current = { ...showActivity(posts), index, uid }
  viewer = current
  current.dialog.addEventListener('close', () => {
    current.dialog.remove()
    if (viewer === current) {
      viewer = undefined
    }
  })
}

const findTime = (item: CommentReplyItem, reply: boolean) => {
  const shadow = item.shadowDomEntry
  if (shadow) {
    // Never search the entire thread for a timestamp, which can belong to a reply.
    if (reply) {
      return shadow.querySelector('#pubdate')
    }
    const renderer = shadow.querySelectorAsEntry('bili-comment-renderer')
    return renderer?.querySelector('#pubdate') ?? shadow.shadowRoot.querySelector('#pubdate')
  }
  const time = item.element.querySelector(
    reply
      ? '.sub-reply-info > .sub-reply-time, .info > .time, .info > .time-location'
      : '.reply-info > .reply-time, :scope > .con > .info > .time, :scope > .con > .info > .time-location',
  )
  return time?.nextElementSibling?.matches('.reply-location') ? time.nextElementSibling : time
}

const track = (index: ActivityIndex, item: CommentReplyItem, reply: boolean) => {
  const shadow = item.shadowDomEntry
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'clear-comment-count'
  button.title = '查看此人在当前评论区已加载的全部发言'
  button.setAttribute('aria-haspopup', 'dialog')
  let post: Post | undefined
  let remove: (() => void) | undefined
  const updateCount = (count: number) => {
    const label = `发言 ${count} 次`
    if (button.textContent !== label) {
      button.textContent = label
      button.setAttribute('aria-label', `${label}，${button.title}`)
    }
  }
  button.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation()
    }
  })
  button.addEventListener('click', event => {
    event.preventDefault()
    event.stopPropagation()
    if (post && button.isConnected) {
      openList(index, post.uid)
    }
  })

  const sync = () => {
    const next = item.element.isConnected ? readPost(item, reply) : undefined
    if (
      next?.id !== post?.id ||
      next?.uid !== post?.uid ||
      next?.message !== post?.message ||
      next?.author !== post?.author ||
      next?.time !== post?.time
    ) {
      remove?.()
      post = next
      remove = post && index.add(post, updateCount)
    }
    if (!post) {
      button.remove()
    } else if (!button.isConnected) {
      findTime(item, reply)?.after(button)
    }
  }
  shadow?.addEventListener(ShadowRootEvents.Added, sync)
  shadow?.addEventListener(ShadowRootEvents.Updated, sync)
  sync()
  return () => {
    shadow?.removeEventListener(ShadowRootEvents.Added, sync)
    shadow?.removeEventListener(ShadowRootEvents.Updated, sync)
    remove?.()
    button.remove()
  }
}

const mount = (item: CommentItem) => {
  if (!item?.element || mounted.has(item)) {
    return
  }
  const index = getIndex(item.parent)
  const removeRoot = track(index, item, false)
  const replies = new Map<HTMLElement, () => void>()
  const syncReplies = () => {
    const current = new Set<HTMLElement>()
    item.replies.forEach(reply => {
      if (!reply?.element?.isConnected) {
        return
      }
      current.add(reply.element)
      if (!replies.has(reply.element)) {
        replies.set(reply.element, track(index, reply, true))
      }
    })
    replies.forEach((remove, element) => {
      if (!current.has(element)) {
        remove()
        replies.delete(element)
      }
    })
  }
  item.addEventListener('repliesUpdate', syncReplies)
  syncReplies()
  mounted.set(item, () => {
    item.removeEventListener('repliesUpdate', syncReplies)
    removeRoot()
    replies.forEach(remove => remove())
  })
}

const unmount = (item: CommentItem) => {
  mounted.get(item)?.()
  mounted.delete(item)
}

const start = () => {
  unsubscribe ??= forEachCommentItem({ added: mount, removed: unmount })
}

export const component = defineComponentMetadata({
  name,
  displayName: '同一用户发言',
  author: { name: 'NeverOvO', link: 'https://github.com/NeverOvO' },
  tags: [componentsTags.utils],
  entry: start,
  reload: start,
  unload: () => {
    unsubscribe?.()
    unsubscribe = undefined
    viewer?.dialog.close()
    mounted.forEach(remove => remove())
    mounted.clear()
  },
  instantStyles: [
    { name, style: () => import('./activity.scss') },
    { name, style: () => import('./activity.scss'), shadowDom: true },
  ],
})
