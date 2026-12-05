import { childList } from '@/core/observer'
import { homeSnapshotScript, homeViewMode } from '@/core/performance/home-snapshot-diagnostics'
import { recordRuntimeDiagnostic } from '@/core/performance/runtime-diagnostics'

interface WhiteScreenOptions {
  checkDom?: unknown
  isSkeleton?: boolean
}
type MonitorWindow = Window & {
  Array: ArrayConstructor
  __MIRROR_CONFIG__?: { config?: { whiteScreen?: WhiteScreenOptions } }
}

// This class is on the actual foreground view, never on the bootstrap mask or the native page.
const viewSelector = '.bilibili-clear-home-view'
const defaultTargets = ['html', 'body', '#app']

export const startHomeWhiteScreenSupport = (view: Element) => {
  const ownedLists = new Set<string[]>()
  const restoreDefaults: (() => void)[] = []
  const retryDelays = [1000, 3000, 4000]
  let retry: number | undefined
  let attempt = 0
  let lastStatus = 'unobserved'
  const register = (trigger: string) => {
    if (!view.isConnected) {
      return
    }
    let status = 'no-config'
    let targetCount = 0
    let skeleton = false
    try {
      const page = (typeof unsafeWindow === 'undefined' ? window : unsafeWindow) as MonitorWindow
      const options = page.__MIRROR_CONFIG__?.config?.whiteScreen
      const list = options?.checkDom
      skeleton = options?.isSkeleton === true
      if (!view.querySelector(viewSelector)) {
        status = 'view-pending'
      } else if (options && typeof options === 'object' && (list === undefined || list === null)) {
        // Preserve Mirror's implicit targets, including in a detector that keeps this array.
        const original = list
        const hadProperty = Object.prototype.hasOwnProperty.call(options, 'checkDom')
        const targets = page.Array.of(...defaultTargets, viewSelector)
        options.checkDom = targets
        ownedLists.add(targets)
        restoreDefaults.push(() => {
          if (
            options.checkDom === targets &&
            targets.length === defaultTargets.length &&
            targets.every((target, index) => target === defaultTargets[index])
          ) {
            if (hadProperty) {
              options.checkDom = original
            } else {
              delete options.checkDom
            }
          }
        })
        targetCount = targets.length
        status = 'defaults-extended'
      } else if (Array.isArray(list)) {
        targetCount = list.length
        if (!list.length) {
          status = 'empty-list'
        } else if (list.includes(viewSelector)) {
          status = ownedLists.has(list) ? 'registered' : 'already-present'
        } else {
          // The monitor shallow-copies its options and keeps this array for later sample points.
          list.push(viewSelector)
          ownedLists.add(list)
          targetCount = list.length
          status = 'registered'
        }
      }
    } catch {
      status = 'inaccessible'
    }
    if (status !== lastStatus || trigger === 'capture-load') {
      lastStatus = status
      recordRuntimeDiagnostic('home-white-screen-target', {
        status,
        trigger,
        targetCount,
        skeleton,
        mode: homeViewMode(),
      })
    }
    if (
      (status === 'no-config' || status === 'view-pending') &&
      retry === undefined &&
      attempt < retryDelays.length
    ) {
      const delay = retryDelays[attempt]
      attempt++
      retry = window.setTimeout(() => {
        retry = undefined
        register('config-retry')
      }, delay)
    }
  }
  const onScriptLoad = (event: Event) => {
    const kind = homeSnapshotScript(event.target)
    if (kind) {
      register(`${kind}-load`)
    }
  }
  const onReady = (event: Event) => register(event.type)
  // Mirror adds its capture script directly to head before starting the expensive initial clone.
  const onHeadChildren = (records: MutationRecord[]) => {
    for (const mutation of records) {
      for (const node of mutation.addedNodes) {
        const kind = homeSnapshotScript(node)
        if (kind) {
          register(`${kind}-added`)
          recordRuntimeDiagnostic(
            `home-${kind}-script-added`,
            { mode: homeViewMode(), targetStatus: lastStatus },
            kind === 'capture',
          )
        }
      }
    }
  }
  const headObserver = document.head ? childList(document.head, onHeadChildren)[0] : undefined
  document.addEventListener('load', onScriptLoad, true)
  document.addEventListener('DOMContentLoaded', onReady, { once: true })
  window.addEventListener('load', onReady, { once: true })
  window.addEventListener('pageshow', onReady)
  register('view-mounted')

  return () => {
    window.clearTimeout(retry)
    headObserver?.disconnect()
    document.removeEventListener('load', onScriptLoad, true)
    document.removeEventListener('DOMContentLoaded', onReady)
    window.removeEventListener('load', onReady)
    window.removeEventListener('pageshow', onReady)
    for (const list of ownedLists) {
      try {
        const index = list.indexOf(viewSelector)
        if (index !== -1) {
          list.splice(index, 1)
        }
      } catch {
        // A page may freeze its configuration later. An absent view can no longer match.
      }
    }
    ownedLists.clear()
    for (const restore of restoreDefaults) {
      try {
        restore()
      } catch {
        // The page now owns a read-only configuration.
      }
    }
  }
}
