import { watchPlayerIds } from './identity'

export const v4PlayerPolyfill = lodash.once(() => {
  watchPlayerIds(4, player => player.getManifest?.())
})
