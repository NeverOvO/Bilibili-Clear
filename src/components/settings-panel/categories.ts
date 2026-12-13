import type { ComponentMetadata } from '../types'

// These labels describe user tasks. Component IDs remain stable storage and extension keys.
export const categories = [
  {
    name: 'frequent',
    displayName: '常用设置',
    icon: 'mdi-tune',
    groups: [
      { title: '首页与内容', ids: ['clearHome', 'removePromotions', 'blackList'] },
      { title: '播放与阅读', ids: ['removePlayerPopup', 'hideRelatedVideos', 'simplifyComments'] },
    ],
  },
  {
    name: 'home',
    displayName: '首页与导航',
    icon: 'mdi-home-outline',
    groups: [
      { title: '关注首页', ids: ['clearHome'] },
      { title: '首页净化', ids: ['simplifyHome', 'removePromotions', 'blackList'] },
      { title: '导航与个人空间', ids: ['customNavbar', 'subscribeTimeShow'] },
    ],
  },
  {
    name: 'video',
    displayName: '视频播放',
    icon: 'mdi-play-circle-outline',
    groups: [
      { title: '播放操作', ids: ['keymap', 'disableScrollVolume'] },
      {
        title: '播放器净化',
        ids: ['removePlayerPopup', 'hideVideoTopMask', 'disableSpecialDanmaku'],
      },
      {
        title: '视频页面',
        ids: ['hideRelatedVideos', 'hideRecommendedLive', 'fullVideoDescription'],
      },
    ],
  },
  {
    name: 'feeds',
    displayName: '动态与评论',
    icon: 'mdi-message-text-outline',
    groups: [
      {
        title: '动态阅读',
        ids: ['fullFeedsContent', 'unfoldFeeds', 'disableFeedsDetails', 'copyFeedsLink'],
      },
      {
        title: '评论区',
        ids: ['commentAuthorInfo', 'commentActivity', 'ipShow', 'simplifyComments', 'foldComments'],
      },
      { title: '专栏', ids: ['columnUnlock'] },
    ],
  },
  {
    name: 'live',
    displayName: '直播',
    icon: 'mdi-video-wireless-outline',
    groups: [
      {
        title: '直播间净化',
        ids: ['simplifyLiveroom', 'collapseLiveSideBar', 'removeLiveWatermark'],
      },
      { title: '全屏操作', ids: ['liveDanmakuSendbar', 'liveGiftBox'] },
    ],
  },
  {
    name: 'resources',
    displayName: '下载与资源',
    icon: 'mdi-download-outline',
    groups: [
      { title: '视频与音频', ids: ['downloadVideo', 'downloadAudio'] },
      { title: '配套资源', ids: ['downloadSubtitle', 'downloadDanmaku', 'viewCover'] },
    ],
  },
  {
    name: 'advanced',
    displayName: '高级设置',
    icon: 'mdi-progress-wrench',
    groups: [
      { title: '通用与兼容性', ids: ['settingsPanel', 'compatibilities'] },
      { title: '更新与通知', ids: ['notifyNewVersion', 'autoUpdate'] },
    ],
  },
]

const indexed = new Set(categories.flatMap(category => category.groups.flatMap(group => group.ids)))

export const settingsGroups = (name: string, items: ComponentMetadata[]) => {
  const category = categories.find(item => item.name === name)
  if (!category) {
    return [{ title: '', items }]
  }
  const byName = new Map(items.map(item => [item.name, item]))
  const groups = category.groups.map(group => ({
    title: group.title,
    items: group.ids.flatMap(id => (byName.has(id) ? [byName.get(id)] : [])),
  }))
  // Unclassified and external components must always stay reachable.
  if (name === 'advanced') {
    groups.push({ title: '其他功能与扩展', items: items.filter(item => !indexed.has(item.name)) })
  }
  return groups.filter(group => group.items.length > 0)
}

export const featureHints: Record<string, string> = {
  clearHome: '按天浏览关注更新，记录视频观看进度',
  hideRecommendedLive: '隐藏视频页的直播推荐，可单独设置首页',
  fullFeedsContent: '自动显示长动态的完整正文',
  unfoldFeeds: '展开被合并或折叠的多条动态',
  disableFeedsDetails: '选取文字时不跳转，点击时间仍可打开原帖',
  commentAuthorInfo: '在普通评论中显示认证类型和说明，点击 UID 复制号码',
  commentActivity: '统计当前评论区已加载的发言，点击次数查看此人的评论和回复',
  ipShow: '在评论和回复时间旁显示 B 站提供的 IP 属地，切换后刷新页面生效',
  simplifyComments: '显示粉丝勋章，调整账号等级、装扮和回复布局',
  liveGiftBox: '在直播全屏控制栏里访问包裹',
  downloadAudio: '在音频详情页保存音频',
  subscribeTimeShow: '在个人空间查看关注时间',
}
