import type { recordRuntimeDiagnostic } from './runtime-diagnostics'

const scriptBase = 'https://s1.hdslb.com/bfs/seed/jinkela/short/'
const mirrorUrl = `${scriptBase}b-mirror/biliMirror.umd.mini.js`
const captureUrl = `${scriptBase}html2canvas/html2canvas.min.js`

export const homeSnapshotScript = (target: EventTarget | null) => {
  const script = target as HTMLScriptElement | null
  if (script?.localName !== 'script' || typeof script.src !== 'string') {
    return undefined
  }
  const path = script.src.split(/[?#]/, 1)[0]
  if (path === mirrorUrl) {
    return 'mirror'
  }
  return path === captureUrl ? 'capture' : undefined
}

export const homeViewMode = () => {
  const classes = document.documentElement?.classList
  if (classes?.contains('clear-shorts-active')) {
    return 'shorts'
  }
  return classes?.contains('clear-following-active') ? 'following' : 'native'
}

export const startHomeSnapshotDiagnostics = (
  record: typeof recordRuntimeDiagnostic,
  includeStartupResources: boolean,
) => {
  const onScript = (event: Event) => {
    const kind = homeSnapshotScript(event.target)
    if (kind) {
      // Capture runs before the page's script.onload can start synchronous cloning.
      record(
        `home-${kind}-script-${event.type}`,
        { mode: homeViewMode(), visible: !document.hidden },
        true,
      )
    }
  }
  document.addEventListener('load', onScript, true)
  document.addEventListener('error', onScript, true)

  let longTasks: PerformanceObserver | undefined
  try {
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      longTasks = new PerformanceObserver(list => {
        if (!document.hidden) {
          for (const entry of list.getEntries()) {
            if (entry.duration >= 250) {
              record('home-long-task', {
                startMs: Math.round(entry.startTime),
                durationMs: Math.round(entry.duration),
              })
            }
          }
        }
      })
      longTasks.observe({ type: 'longtask' })
    }
  } catch {
    longTasks?.disconnect()
    longTasks = undefined
  }
  let frames: PerformanceObserver | undefined
  try {
    if (PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame')) {
      frames = new PerformanceObserver(list => {
        if (document.hidden) {
          return
        }
        for (const entry of list.getEntries()) {
          if (entry.duration < 250) {
            continue
          }
          const frame = entry as PerformanceEntry & {
            blockingDuration?: number
            renderStart?: number
            styleAndLayoutStart?: number
            scripts?: { duration: number; forcedStyleAndLayoutDuration?: number }[]
          }
          // Only numeric timing fields. Script names, URLs and source positions stay private.
          let longestScriptMs = 0
          let forcedLayoutMs = 0
          for (const script of frame.scripts ?? []) {
            longestScriptMs = Math.max(longestScriptMs, script.duration)
            forcedLayoutMs += script.forcedStyleAndLayoutDuration ?? 0
          }
          record('home-long-frame', {
            startMs: Math.round(frame.startTime),
            durationMs: Math.round(frame.duration),
            blockingMs: Math.round(frame.blockingDuration ?? 0),
            renderStartMs: Math.round(frame.renderStart ?? 0),
            layoutStartMs: Math.round(frame.styleAndLayoutStart ?? 0),
            longestScriptMs: Math.round(longestScriptMs),
            forcedLayoutMs: Math.round(forcedLayoutMs),
          })
        }
      })
      frames.observe({ type: 'long-animation-frame' })
    }
  } catch {
    frames?.disconnect()
    frames = undefined
  }
  record('home-snapshot-diagnostics', {
    longTasks: Boolean(longTasks),
    longFrames: Boolean(frames),
  })

  // A manager may inject after the monitor has loaded. Replay only on initial collection.
  if (includeStartupResources) {
    try {
      const urls = new Map([
        [mirrorUrl, 'mirror'],
        [captureUrl, 'capture'],
      ])
      for (const script of document.scripts) {
        const kind = homeSnapshotScript(script)
        if (kind) {
          urls.set(script.src, kind)
        }
      }
      for (const [url, script] of urls) {
        const entry = performance.getEntriesByName(url, 'resource').pop()
        if (entry) {
          record('home-script-resource', {
            script,
            startMs: Math.round(entry.startTime),
            durationMs: Math.round(entry.duration),
          })
        }
      }
    } catch {
      // Resource Timing is optional. The live capture listeners still work.
    }
  }
  return () => {
    document.removeEventListener('load', onScript, true)
    document.removeEventListener('error', onScript, true)
    longTasks?.disconnect()
    frames?.disconnect()
  }
}
