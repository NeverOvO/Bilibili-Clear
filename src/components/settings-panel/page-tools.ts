import { shallowReactive, shallowRef } from 'vue'
import type { Widget } from '../widget'
import { matchUrlPattern } from '@/core/utils'
import { columnUrls, feedsUrls, playerUrls } from '@/core/utils/urls'

interface FeedTools {
  active: boolean
  accountId: string
  historyLoading: boolean
  batchBusy: boolean
  selectionMode: boolean
  syncHistory: (extended: boolean) => Promise<void>
  startSelection: () => void
}

// Keep actions local to the userscript. A page script cannot dispatch a DOM event to run them.
export const feedTools = shallowRef<FeedTools>()
export const registeredWidgets = shallowReactive<Widget[]>([])

// Fast eligibility for the launcher. Expensive player checks run only on panel open.
export const matchesPage = (widget: Widget, following: boolean) => {
  if (
    widget.urlExclude?.some(matchUrlPattern) ||
    (widget.urlInclude && !widget.urlInclude.some(matchUrlPattern))
  ) {
    return false
  }
  switch (widget.name) {
    case 'simplifyHome.widget':
    case 'customNavbar.widget':
      return (
        !following &&
        location.hostname === 'www.bilibili.com' &&
        /^\/(?:index\.html)?$/.test(location.pathname)
      )
    case 'simplifyComments.widget':
      return !following && [...playerUrls, ...feedsUrls, ...columnUrls].some(matchUrlPattern)
    case 'removePromotions.widget':
      return !following
    default:
      return true
  }
}
