import { watchPlayerIds } from './identity'

export const v2PlayerPolyfill = lodash.once(() => {
  watchPlayerIds(2, player => player.getVideoMessage?.())
})
