import { shallowReactive } from 'vue'
import { videoChange } from '@/core/observer'
import { matchUrlPattern, mountVueApp } from '@/core/utils'
import { playerUrls } from '@/core/utils/urls'

export interface VideoControlBarItem {
  name: string
  displayName: string
  icon: string
  order: number
  action: (event: MouseEvent) => void | Promise<void>
}
const controlBarClass = '.be-video-control-bar-extend'
const items = shallowReactive<VideoControlBarItem[]>([])
let view: ReturnType<typeof mountVueApp> | undefined
let generation = 0

// Keep one component when the site replaces the player, so registered actions survive navigation.
const attachControlBar = async () => {
  if (!items.length) {
    return
  }
  const current = ++generation
  const [{ playerAgent }, component] = await Promise.all([
    import('@/components/video/player-agent'),
    import('./VideoControlBar.vue'),
  ])
  const time = await playerAgent.query.control.buttons.time()
  if (current !== generation || !time?.isConnected || !time.parentElement) {
    return
  }
  if (time.parentElement.querySelector(controlBarClass)) {
    return
  }
  view ??= mountVueApp(component, { items })
  time.insertAdjacentElement('afterend', view.instance.$el)
}

const initControlBar = lodash.once(async () => {
  let initialMount: Promise<void> | undefined
  await videoChange(() => {
    initialMount = attachControlBar().catch(error => {
      console.error('[Bilibili Clear] 视频控制栏挂载失败', error)
    })
  })
  await initialMount
})

/** 向视频控制栏添加按钮 */
export const addControlBarButton = async (button: VideoControlBarItem) => {
  if (!playerUrls.some(url => matchUrlPattern(url))) {
    return
  }
  if (!items.some(item => item.name === button.name)) {
    items.push(button)
  }
  await initControlBar()
  if (!view?.instance.$el.isConnected) {
    await attachControlBar()
  }
}

/** 从视频控制栏移除按钮 */
export const removeControlBarButton = async (name: string) => {
  const index = items.findIndex(item => item.name === name)
  if (index !== -1) {
    items.splice(index, 1)
    if (!items.length) {
      generation++
      view?.unmount()
      view = undefined
    }
  }
}
