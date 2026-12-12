import { mutationObserve, onPlayerUpdate } from '@/core/observer'
import { playerReady } from '@/core/utils'
import { createPlayerModeChangeEvent, PlayerMode } from './events'

const modeClasses = Object.values(PlayerMode).map(mode => `player-mode-${mode}`)

/** Only observe the screen mode attribute and rebind if the site swaps the player. */
export const bpxPlayerPolyfill = lodash.once(async () => {
  await playerReady()
  let container: HTMLElement | null = null
  let observer: MutationObserver | undefined
  let lastScreen = PlayerMode.Normal
  const syncMode = () => {
    const screen = (container?.dataset.screen || PlayerMode.Normal) as PlayerMode
    if (screen === lastScreen || !Object.values(PlayerMode).includes(screen)) {
      return
    }
    document.body.classList.remove(...modeClasses)
    if (screen !== PlayerMode.Normal) {
      document.body.classList.add(`player-mode-${screen}`)
    }
    lastScreen = screen
    window.dispatchEvent(createPlayerModeChangeEvent(screen))
  }
  const detach = () => {
    observer?.disconnect()
    observer = undefined
    container = null
    syncMode()
  }
  onPlayerUpdate(() => {
    if (container?.isConnected) {
      return
    }
    observer?.disconnect()
    observer = undefined
    container = document.querySelector<HTMLElement>('.bpx-player-container')
    if (container) {
      ;[observer] = mutationObserve(
        [container],
        { attributes: true, attributeFilter: ['data-screen'] },
        syncMode,
      )
    } else {
      syncMode()
    }
  }, detach)
})
