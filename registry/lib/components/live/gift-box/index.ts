import { defineComponentMetadata } from '@/components/define'
import { liveUrls } from '@/core/utils/urls'

export const component = defineComponentMetadata({
  name: 'liveGiftBox',
  displayName: '直播全屏包裹',
  urlInclude: liveUrls,
  tags: [componentsTags.live],
  entry: async () => (await import('./runtime')).entry(),
  reload: async () => (await import('./runtime')).reload(),
  unload: async () => (await import('./runtime')).unload(),
})
