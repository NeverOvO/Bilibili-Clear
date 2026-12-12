import { observeMediaTree } from '@/core/observer'
import { addStyle } from '@/core/style'
import nativePlayerStyle from './native-player.scss'

export interface NativePlayerState {
  ready: boolean
  playing: boolean
  muted: boolean
  needsGesture: boolean
  error: string
}
export interface NativePlayerOptions {
  bvid: string
  cid?: number
  /** Load one upcoming native page without starting its media. */
  preload?: boolean
  onState?: (state: NativePlayerState) => void
  onNavigate?: (direction: -1 | 1) => void
  onClose?: () => void
}

const pathClass = 'clear-native-path'
const playerClass = 'clear-native-player'
const frameClass = 'clear-native-frame'
const playerSelector = '.bpx-player-container, #bilibili-player .bilibili-player'
const bwpMediaSelector = '.bpx-player-video-area bwp-video, .bilibili-player-video bwp-video'
const videoMediaSelector = '.bpx-player-video-area video, .bilibili-player-video video'
const controlSelector =
  'input, textarea, select, button, a, [role="button"], [contenteditable="true"], .bpx-player-control-wrap, .bpx-player-sending-area, .bpx-player-dialog-wrap, .bpx-player-ctrl-setting-box, .bilibili-player-control-wrap, .bilibili-player-video-popup'

/**
 * The regular www video page shares the parent page's origin and login session.
 * Only its presentation is changed; permissions, playback and history remain native.
 */
export const mountNativePlayer = (iframe: HTMLIFrameElement, options: NativePlayerOptions) => {
  // Setting src starts navigation asynchronously; a reused frame can still expose
  // its previous page until the requested video document commits.
  const initialDocument = iframe.contentDocument
  let disposed = false
  let stopped = false
  let frameDocument: Document | undefined
  let observer: MutationObserver | undefined
  let style: HTMLStyleElement | undefined
  let player: HTMLElement | undefined
  let media: HTMLVideoElement | undefined
  let markedPath: HTMLElement[] = []
  let mediaAttempted = false
  let scanQueued = false
  let poll: number | undefined
  let preloading = options.preload === true
  let desiredMuted = preloading
  let wantsPlayback = !preloading && !document.hidden
  let playSequence = 0
  let wheelDelta = 0
  let lastNavigation = 0
  let touchStart: { x: number; y: number } | undefined
  let playFeedbackTimer: number | undefined
  let startupTimeout: number | undefined
  let state: NativePlayerState = {
    ready: false,
    playing: false,
    muted: false,
    needsGesture: false,
    error: '',
  }
  const emit = (patch: Partial<NativePlayerState>) => {
    if (disposed) {
      return
    }
    state = { ...state, ...patch }
    options.onState?.({ ...state })
  }
  const pause = () => {
    wantsPlayback = false
    playSequence++
    window.clearTimeout(playFeedbackTimer)
    try {
      media?.pause?.()
    } catch (error) {
      console.warn('[Bilibili Clear] 原生播放器暂停失败。', error)
    }
    emit({ playing: false })
  }
  let stop: (message: string) => void
  const armStartupTimeout = () => {
    window.clearTimeout(startupTimeout)
    startupTimeout = window.setTimeout(() => {
      // An existing native interface may be showing a permission or network prompt
      // without creating media. Leave that interface usable instead of covering it.
      if (!disposed && !state.ready) {
        stop('原生播放器加载超时，请重试或打开原页。')
      }
    }, 25000)
  }
  const correctVideo = () => {
    if (disposed || stopped || !frameDocument) {
      return false
    }
    try {
      // Media/observer callbacks from a replaced document must not compare their
      // old state with the new browsing context's temporary URL.
      const currentDocument = iframe.contentDocument
      if (!currentDocument) {
        stop('无法连接同源播放器，请打开原页播放。')
        return false
      }
      if (currentDocument !== frameDocument) {
        return false
      }
      const win = iframe.contentWindow as Window & { cid?: number | string | number[] }
      const url = new URL(frameDocument.URL)
      const activeBvid = url.pathname.match(/^\/video\/(BV[0-9A-Za-z]{10})(?:\/|$)/)?.[1]
      if (url.origin !== location.origin || activeBvid !== options.bvid) {
        stop('播放器已离开当前推荐视频，请切换下一条或打开原页。')
        return false
      }
      const cid = Array.isArray(win.cid) ? 0 : Number(win.cid)
      if (options.cid && Number.isFinite(cid) && cid > 0 && cid !== options.cid) {
        stop('播放器已切换分 P，请在原页继续观看该合集。')
        return false
      }
      return true
    } catch {
      stop('无法连接同源播放器，请打开原页播放。')
      return false
    }
  }
  const readMediaState = (recoverError = false) => {
    if (!media || !correctVideo()) {
      return
    }
    const playing = !media.paused && !media.ended
    if (playing && !wantsPlayback) {
      if (preloading) {
        media.muted = true
      }
      media.pause()
      return
    }
    const muted = Boolean(media.muted) || media.volume === 0
    if (mediaAttempted) {
      desiredMuted = muted
    }
    // Only confirmed playback of the owned document recovers a media error.
    // Terminal ownership failures cannot reach here because correctVideo rejects stopped.
    emit({
      playing,
      muted,
      ...(playing ? { needsGesture: false } : {}),
      ...(playing && recoverError ? { error: '' } : {}),
    })
  }
  const applySound = () => {
    if (!media) {
      return
    }
    // Do not modify the site's persisted player settings or account preferences.
    media.muted = desiredMuted
    if (!desiredMuted && media.volume === 0) {
      media.volume = 0.5
    }
  }
  const play = async () => {
    if (preloading) {
      preloading = false
      desiredMuted = false
      iframe.allow = 'autoplay; fullscreen; picture-in-picture; encrypted-media'
    }
    wantsPlayback = true
    if (!media || !correctVideo()) {
      return
    }
    mediaAttempted = true
    const currentMedia = media
    const sequence = ++playSequence
    window.clearTimeout(playFeedbackTimer)
    try {
      applySound()
      // Calling play synchronously before the await retains a real button's activation.
      await Promise.resolve(currentMedia.play())
      if (disposed || sequence !== playSequence || currentMedia !== media || !correctVideo()) {
        return
      }
      emit({ needsGesture: false })
      readMediaState()
      // Some BWP builds return void. Wait for their playing event, then expose a real play button.
      playFeedbackTimer = window.setTimeout(() => {
        if (sequence === playSequence && media === currentMedia && currentMedia.paused) {
          emit({ needsGesture: true, playing: false })
        }
      }, 4000)
    } catch (error) {
      if (disposed || sequence !== playSequence || currentMedia !== media) {
        return
      }
      if ((error as Error)?.name === 'NotAllowedError') {
        emit({ needsGesture: true, playing: false })
      } else if ((error as Error)?.name !== 'AbortError') {
        // Native entitlement and network messages stay visible inside the player.
        emit({ needsGesture: true, playing: false })
        console.warn('[Bilibili Clear] 原生播放器未开始播放。', error)
      }
    }
  }
  const autoplay = () => {
    if (!wantsPlayback || mediaAttempted || !media || !correctVideo()) {
      return
    }
    mediaAttempted = true
    play()
  }
  const navigate = (direction: -1 | 1) => {
    if (preloading || disposed || Date.now() - lastNavigation < 650) {
      return
    }
    lastNavigation = Date.now()
    options.onNavigate?.(direction)
  }
  const ended = () => {
    if (!correctVideo()) {
      return
    }
    pause()
    // Leave this native page before its own next-video countdown can show unfiltered content.
    navigate(1)
  }
  const mediaFailed = () => {
    if (!correctVideo()) {
      return
    }
    emit({
      playing: false,
      needsGesture: false,
      error: '原生播放器暂时无法播放，可重试或打开原页。',
    })
  }
  const mediaEvents: [string, EventListener][] = [
    ['loadedmetadata', autoplay],
    ['canplay', autoplay],
    [
      'playing',
      () => {
        autoplay()
        readMediaState(true)
      },
    ],
    ['pause', () => readMediaState()],
    ['volumechange', () => readMediaState()],
    ['ended', ended],
    ['error', mediaFailed],
  ]
  const guardPreloadPlayback = (event: Event) => {
    if (!preloading) {
      return
    }
    const target = event.target as HTMLVideoElement
    if (typeof target?.pause === 'function') {
      target.muted = true
      target.pause()
    }
  }
  const unbindMedia = () => {
    playSequence++
    window.clearTimeout(playFeedbackTimer)
    mediaEvents.forEach(([name, handler]) => media?.removeEventListener(name, handler))
    if (media && !media.isConnected && !media.paused) {
      media.pause()
    }
  }
  const ignoreControl = (event: Event) => {
    const target = event.target as Element | null
    return target?.nodeType === 1 && Boolean(target.closest(controlSelector))
  }
  const onKeydown = (event: KeyboardEvent) => {
    if (ignoreControl(event) || event.altKey || event.ctrlKey || event.metaKey) {
      return
    }
    if (event.key === 'Escape') {
      if (frameDocument?.fullscreenElement) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      options.onClose?.()
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) {
        navigate(event.key === 'ArrowDown' ? 1 : -1)
      }
    }
  }
  const onWheel = (event: WheelEvent) => {
    if (ignoreControl(event) || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      return
    }
    event.preventDefault()
    event.stopImmediatePropagation()
    if (Date.now() - lastNavigation < 650) {
      wheelDelta = 0
      return
    }
    const wheelScale = [1, 16, 100][event.deltaMode] || 1
    wheelDelta += event.deltaY * wheelScale
    if (Math.abs(wheelDelta) >= 80) {
      navigate(wheelDelta > 0 ? 1 : -1)
      wheelDelta = 0
    }
  }
  const onTouchStart = (event: TouchEvent) => {
    touchStart =
      !ignoreControl(event) && event.touches.length === 1
        ? { x: event.touches[0].clientX, y: event.touches[0].clientY }
        : undefined
  }
  const onTouchEnd = (event: TouchEvent) => {
    const start = touchStart
    touchStart = undefined
    if (!start || event.changedTouches.length !== 1) {
      return
    }
    const touch = event.changedTouches[0]
    const dx = start.x - touch.clientX
    const dy = start.y - touch.clientY
    if (Math.abs(dy) >= 70 && Math.abs(dy) > Math.abs(dx) * 1.4) {
      event.preventDefault()
      event.stopImmediatePropagation()
      navigate(dy > 0 ? 1 : -1)
    }
  }
  function clearDocument() {
    observer?.disconnect()
    observer = undefined
    frameDocument?.removeEventListener('keydown', onKeydown, true)
    frameDocument?.removeEventListener('wheel', onWheel, true)
    frameDocument?.removeEventListener('touchstart', onTouchStart, true)
    frameDocument?.removeEventListener('touchend', onTouchEnd, true)
    frameDocument?.removeEventListener('play', guardPreloadPlayback, true)
    unbindMedia()
    markedPath.forEach(element => element.classList.remove(pathClass))
    markedPath = []
    player?.classList.remove(playerClass)
    frameDocument?.documentElement.classList.remove(frameClass)
    style?.remove()
    style = undefined
    media = undefined
    player = undefined
    frameDocument = undefined
  }
  const scan = () => {
    scanQueued = false
    if (disposed || !frameDocument || !correctVideo()) {
      return
    }
    const nextPlayer = frameDocument.querySelector<HTMLElement>(playerSelector)
    if (!nextPlayer) {
      if (player) {
        unbindMedia()
        media = undefined
        player.classList.remove(playerClass)
        markedPath.forEach(element => element.classList.remove(pathClass))
        markedPath = []
        player = undefined
        emit({ ready: false, playing: false })
        armStartupTimeout()
      }
      return
    }
    if (nextPlayer !== player) {
      player?.classList.remove(playerClass)
      player = nextPlayer
      window.clearTimeout(startupTimeout)
      emit({ ready: true })
    }
    // A framework may retain the same player element while replacing its class or
    // parent wrapper during startup. Reconcile the path even when identity is unchanged.
    player.classList.add(playerClass)
    const nextPath: HTMLElement[] = []
    for (
      let ancestor = player.parentElement;
      ancestor && ancestor !== frameDocument.body;
      ancestor = ancestor.parentElement
    ) {
      nextPath.push(ancestor)
      ancestor.classList.add(pathClass)
    }
    markedPath.forEach(element => {
      if (!nextPath.includes(element)) {
        element.classList.remove(pathClass)
      }
    })
    markedPath = nextPath
    // BWP can retain a native video element as an implementation detail. Its public
    // custom element is the active media API, matching the shared player agent.
    const nextMedia =
      player.querySelector<HTMLVideoElement>(bwpMediaSelector) ||
      player.querySelector<HTMLVideoElement>(videoMediaSelector)
    if (!nextMedia && media) {
      unbindMedia()
      media = undefined
      emit({ playing: false })
    }
    if (
      nextMedia &&
      typeof nextMedia.play === 'function' &&
      typeof nextMedia.pause === 'function' &&
      nextMedia !== media
    ) {
      unbindMedia()
      media = nextMedia
      mediaAttempted = false
      mediaEvents.forEach(([name, handler]) => media.addEventListener(name, handler))
      if (preloading) {
        media.muted = true
        media.autoplay = false
        media.preload = 'auto'
        media.pause()
      }
      if (
        media.readyState >= 1 ||
        (media.tagName.toLowerCase() === 'bwp-video' && media.duration > 0)
      ) {
        autoplay()
      }
    }
    if (preloading && media) {
      if (!media.muted) {
        media.muted = true
      }
      if (!media.paused) {
        media.pause()
      }
    }
  }
  const queueScan = () => {
    if (!scanQueued && !disposed) {
      scanQueued = true
      Promise.resolve().then(scan)
    }
  }
  function connectDocument() {
    if (disposed || stopped) {
      return
    }
    try {
      const nextDocument = iframe.contentDocument
      if (!nextDocument) {
        stop('无法连接同源播放器，请打开原页播放。')
        return
      }
      if (!nextDocument?.body || !nextDocument.head || nextDocument.URL === 'about:blank') {
        return
      }
      if (!frameDocument && nextDocument === initialDocument) {
        return
      }
      if (nextDocument !== frameDocument) {
        const resumeAfterDocumentChange = wantsPlayback
        if (frameDocument) {
          pause()
        }
        clearDocument()
        wantsPlayback = resumeAfterDocumentChange
        frameDocument = nextDocument
        if (!correctVideo()) {
          return
        }
        // A same-video reload creates a fresh native app. Do not carry ready/playing
        // from its destroyed document or let an empty replacement wait indefinitely.
        emit({ ready: false, playing: false, needsGesture: false, error: '' })
        armStartupTimeout()
        frameDocument.addEventListener('keydown', onKeydown, true)
        frameDocument.addEventListener('wheel', onWheel, { capture: true, passive: false })
        frameDocument.addEventListener('touchstart', onTouchStart, { capture: true, passive: true })
        frameDocument.addEventListener('touchend', onTouchEnd, { capture: true, passive: false })
        frameDocument.addEventListener('play', guardPreloadPlayback, true)
        observer = observeMediaTree(frameDocument, queueScan)
      } else if (player?.isConnected && style?.isConnected && media?.isConnected) {
        // Poll ownership only. Media discovery is driven by the scoped observer.
        if (!correctVideo()) {
          return
        }
        if (
          player.classList.contains(playerClass) &&
          frameDocument.documentElement.classList.contains(frameClass) &&
          markedPath.every(node => node.isConnected && node.classList.contains(pathClass))
        ) {
          return
        }
      }
      frameDocument.documentElement.classList.add(frameClass)
      if (!style?.isConnected) {
        style = addStyle(nativePlayerStyle, '', frameDocument.head)
      }
      scan()
    } catch {
      stop('播放器页面未能在当前窗口打开，请使用原页播放。')
    }
  }
  stop = (message: string) => {
    if (stopped || disposed) {
      return
    }
    stopped = true
    pause()
    window.clearTimeout(startupTimeout)
    emit({ error: message, needsGesture: false })
    window.clearInterval(poll)
    iframe.removeEventListener('load', connectDocument)
    clearDocument()
    // A replacement page may already have its own unbound player. Release that
    // browsing context too, so a terminal ownership error cannot keep it playing.
    iframe.src = 'about:blank'
  }
  iframe.addEventListener('load', connectDocument)
  poll = window.setInterval(connectDocument, 300)
  armStartupTimeout()
  if (/^BV[0-9A-Za-z]{10}$/.test(options.bvid)) {
    const url = new URL(`/video/${options.bvid}/`, 'https://www.bilibili.com')
    url.searchParams.set('bilibili_clear_shorts', '1')
    url.searchParams.set('autoplay', preloading ? '0' : '1')
    if (preloading) {
      iframe.allow = "autoplay 'none'; fullscreen; picture-in-picture; encrypted-media"
    }
    if (iframe.getAttribute('src') !== url.href) {
      iframe.src = url.href
    }
    connectDocument()
  } else {
    stop('视频编号无效，请切换下一条。')
  }
  const dispose = () => {
    if (disposed) {
      return
    }
    disposed = true
    pause()
    window.clearInterval(poll)
    window.clearTimeout(startupTimeout)
    window.clearTimeout(playFeedbackTimer)
    iframe.removeEventListener('load', connectDocument)
    clearDocument()
    // Release the previous page's player, requests and native recommendation timers.
    iframe.src = 'about:blank'
  }
  return {
    play,
    pause,
    toggleMute() {
      if (media && correctVideo()) {
        desiredMuted = !(Boolean(media.muted) || media.volume === 0)
        applySound()
        readMediaState()
      }
    },
    dispose,
    destroy: dispose,
  }
}
