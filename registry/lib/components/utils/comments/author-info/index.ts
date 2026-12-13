import { defineComponentMetadata } from '@/components/define'
import { forEachCommentItem } from '@/components/utils/comment-apis'
import type { CommentItem } from '@/components/utils/comment-apis'
import { ShadowRootEvents } from '@/core/shadow-root'
import { normalizeUid, verificationInfo } from './identity'
import type { CommentData } from './identity'
import { createAuthorRow } from './row'

const name = 'commentAuthorInfo'
const mounted = new Map<CommentItem, () => void>()
let unsubscribe: (() => void) | undefined

// Stay within the top-level renderer. A recursive search can pick up a reply's username.
const findHeader = (item: CommentItem) => {
  const root = item.shadowDomEntry?.shadowRoot
  if (root) {
    const renderer = root.querySelector('bili-comment-renderer')
    const scope = renderer ? renderer.shadowRoot : root
    return scope?.querySelector<HTMLElement>('#header, bili-comment-user-info, #user-info')
  }
  return item.element.querySelector<HTMLElement>(
    ':scope > .con > .user, .root-reply .user-info, .user-info',
  )
}

const mount = (item: CommentItem) => {
  if (!item?.element || mounted.has(item)) {
    return
  }
  const shadow = item.shadowDomEntry
  let row: ReturnType<typeof createAuthorRow> | undefined
  let lastHeader: HTMLElement | undefined
  let lastUid: string | undefined
  let lastVerification: ReturnType<typeof verificationInfo>

  const render = () => {
    if (!item.element.isConnected) {
      return
    }
    const source: CommentData | undefined = shadow
      ? (item.element as HTMLElement & { __data?: CommentData }).__data
      : item.frameworkSpecificProps
    const uid = normalizeUid(source?.member?.mid ?? source?.mid ?? (shadow ? null : item.userId))
    const header = findHeader(item)
    const verified = verificationInfo(
      source?.member?.official_verify ?? {
        type: header?.dataset.clearVerifyType,
        desc: header?.dataset.clearVerifyDesc,
      },
    )
    if (
      row?.element.isConnected &&
      lastHeader === header &&
      row.element.parentNode === header?.parentNode &&
      lastUid === uid &&
      lastVerification?.label === verified?.label &&
      lastVerification?.description === verified?.description
    ) {
      return
    }
    row?.remove()
    row = undefined
    if (!header || (!uid && !verified)) {
      return
    }
    lastHeader = header
    lastUid = uid
    lastVerification = verified
    row = createAuthorRow(uid, verified)
    header.after(row.element)
  }

  // Reuse the thread's existing shadow observer for late headers and recycled comments.
  shadow?.addEventListener(ShadowRootEvents.Updated, render)
  mounted.set(item, () => {
    shadow?.removeEventListener(ShadowRootEvents.Updated, render)
    row?.remove()
  })
  render()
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
  displayName: '评论认证与 UID',
  author: { name: 'NeverOvO', link: 'https://github.com/NeverOvO' },
  tags: [componentsTags.utils],
  entry: start,
  reload: start,
  unload: () => {
    unsubscribe?.()
    unsubscribe = undefined
    mounted.forEach(remove => remove())
    mounted.clear()
  },
  instantStyles: [
    { name, style: () => import('./author-info.scss') },
    { name, style: () => import('./author-info.scss'), shadowDom: true },
  ],
})
