// Do not intercept site requests or touch the header, login, navigation or the shorts iframe.
const previews = [
  '.bili-feed4-layout video',
  '.bili-feed4 video',
  '#i_cecream .bili-banner video',
  '.international-home .recommend-container video',
].join(',')

export const pauseHomePreviews = () => {
  const changed = new Map<HTMLVideoElement, { autoplay: boolean; preload: string | null }>()
  const pause = (video: HTMLVideoElement) => {
    if ((!video.muted && !video.defaultMuted) || video.controls || !video.matches(previews)) {
      return
    }
    if (changed.size > 32) {
      for (const element of changed.keys()) {
        if (!element.isConnected) {
          changed.delete(element)
        }
      }
    }
    if (!changed.has(video)) {
      changed.set(video, { autoplay: video.autoplay, preload: video.getAttribute('preload') })
    }
    if (video.autoplay) {
      video.autoplay = false
    }
    if (video.preload !== 'none') {
      video.preload = 'none'
    }
    if (!video.paused) {
      video.pause()
    }
  }
  const onPreview = (event: Event) => {
    if (event.target instanceof HTMLVideoElement) {
      pause(event.target)
    }
  }
  document.addEventListener('loadstart', onPreview, true)
  document.addEventListener('play', onPreview, true)
  document.querySelectorAll<HTMLVideoElement>(previews).forEach(pause)
  return () => {
    document.removeEventListener('loadstart', onPreview, true)
    document.removeEventListener('play', onPreview, true)
    for (const [video, previous] of changed) {
      if (!video.autoplay && previous.autoplay) {
        video.autoplay = true
      }
      if (video.preload === 'none') {
        if (previous.preload === null) {
          video.removeAttribute('preload')
        } else {
          video.setAttribute('preload', previous.preload)
        }
      }
    }
    changed.clear()
  }
}
