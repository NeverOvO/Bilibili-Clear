import { watchPlayerIds } from './identity'

export const v3PlayerPolyfill = lodash.once(() => {
  watchPlayerIds(3, player => player.getUserParams?.()?.input)
})
