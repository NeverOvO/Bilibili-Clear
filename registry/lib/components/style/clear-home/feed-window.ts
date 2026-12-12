import { sizeChange, visibleInside } from '@/core/observer'

type WindowListener = (entry: IntersectionObserverEntry) => void
type ResizeListener = (width: number) => boolean
interface Viewport {
  observer: IntersectionObserver
  sizes?: ResizeObserver
  listeners: Map<Element, WindowListener>
  resize: Map<Element, ResizeListener>
  pending: Map<Element, number>
  frame: number
}

const viewports = new WeakMap<HTMLElement, Viewport>()

// A breakpoint can invalidate hundreds of spacers. Rebuild at most one hidden block per frame.
const measureNext = (viewport: Viewport) => {
  viewport.frame = 0
  for (const [element, width] of viewport.pending) {
    viewport.pending.delete(element)
    if (viewport.resize.get(element)?.(width)) {
      break
    }
  }
  if (viewport.pending.size) {
    viewport.frame = requestAnimationFrame(() => measureNext(viewport))
  }
}

const scheduleMeasure = (viewport: Viewport) => {
  if (!viewport.frame && viewport.pending.size) {
    viewport.frame = requestAnimationFrame(() => measureNext(viewport))
  }
}

/** Appending another cursor page can fill the last spacer without changing its width. */
export const invalidateFeedBlock = (element: HTMLElement) => {
  const root = element.closest<HTMLElement>('.clear-home-shell')
  const viewport = root && viewports.get(root)
  if (viewport?.resize.has(element)) {
    viewport.pending.set(element, 0)
    scheduleMeasure(viewport)
  }
}

const createViewport = (root: HTMLElement): Viewport => {
  const listeners = new Map<Element, WindowListener>()
  // Remount before the post-detail observer's 1600px prefetch margin.
  const [observer] = visibleInside([], root, '2200px 0px', entries => {
    for (const entry of entries) {
      listeners.get(entry.target)?.(entry)
    }
  })
  const viewport: Viewport = {
    observer,
    listeners,
    resize: new Map(),
    pending: new Map(),
    frame: 0,
  }
  if (typeof ResizeObserver !== 'undefined') {
    ;[viewport.sizes] = sizeChange([], entries => {
      for (const { target, contentRect } of entries) {
        if (contentRect.width && viewport.resize.has(target)) {
          viewport.pending.set(target, contentRect.width)
        }
      }
      scheduleMeasure(viewport)
    })
  }
  return viewport
}

/** Every video grid and masonry column shares observers on the home scroll shell. */
export const observeFeedBlock = (
  element: HTMLElement,
  listener: WindowListener,
  resize?: ResizeListener,
) => {
  const root = element.closest<HTMLElement>('.clear-home-shell')
  if (!root || typeof IntersectionObserver === 'undefined') {
    return undefined
  }
  let viewport = viewports.get(root)
  if (!viewport) {
    viewport = createViewport(root)
    viewports.set(root, viewport)
  }
  viewport.listeners.set(element, listener)
  viewport.observer.observe(element)
  if (resize) {
    viewport.resize.set(element, resize)
    viewport.sizes?.observe(element)
  }
  return () => {
    viewport.observer.unobserve(element)
    viewport.sizes?.unobserve(element)
    viewport.pending.delete(element)
    viewport.listeners.delete(element)
    viewport.resize.delete(element)
    if (!viewport.listeners.size) {
      if (viewport.frame) {
        cancelAnimationFrame(viewport.frame)
      }
      viewport.observer.disconnect()
      viewport.sizes?.disconnect()
      viewports.delete(root)
    }
  }
}

/** Compensate for height changes above the reading area, unless native anchoring already did it. */
export const captureFeedAnchor = (element: HTMLElement) => {
  const root = element.closest<HTMLElement>('.clear-home-shell')
  if (!root || !root.scrollTop) {
    return undefined
  }
  const rect = root.getBoundingClientRect()
  if (element.getBoundingClientRect().bottom > rect.top + 72) {
    return undefined
  }
  const anchor = document
    .elementFromPoint(rect.left + rect.width * 0.4, rect.top + 140)
    ?.closest('.clear-video-tile, .clear-post, .clear-feed-block, .clear-day-title')
  if (!anchor || !root.contains(anchor)) {
    return undefined
  }
  const { scrollTop } = root
  const { top } = anchor.getBoundingClientRect()
  return () => {
    if (
      anchor.isConnected &&
      anchor.getClientRects().length &&
      Math.abs(root.scrollTop - scrollTop) <= 1
    ) {
      const delta = anchor.getBoundingClientRect().top - top
      if (Math.abs(delta) > 1) {
        root.scrollTop += delta
      }
    }
  }
}
