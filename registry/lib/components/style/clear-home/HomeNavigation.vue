<template>
  <div class="clear-home-navigation">
    <div class="clear-home-search" role="search" aria-label="B 站搜索">
      <LaunchBar input-label="搜索 B 站" submit-label="搜索" />
    </div>
    <a
      class="clear-home-navigation-link clear-home-messages"
      href="https://message.bilibili.com/?spm_id_from=333.1007.0.0#/whisper"
      target="_blank"
      rel="noopener noreferrer"
      :title="messageLabel"
      :aria-label="messageLabel"
      :aria-busy="loading ? 'true' : 'false'"
    >
      <span class="clear-home-navigation-icon clear-home-message-icon" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="m4 7 8 6 8-6" />
        </svg>
        <span v-if="count !== null && count > 0" class="clear-home-message-count">{{
          count > 99 ? '99+' : count
        }}</span>
        <span v-else-if="error && accountId" class="clear-home-message-unknown">?</span>
      </span>
      <span>消息</span>
    </a>
    <HomeMenu label="个人空间与历史">
      <template #trigger>
        <img v-if="avatar" class="clear-avatar" :src="avatar" alt="" @error="avatar = ''" />
        <svg v-else class="clear-avatar" viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="12" r="5" fill="currentColor" />
          <path d="M6 28a10 10 0 0 1 20 0" fill="currentColor" />
        </svg>
      </template>
      <a
        :href="personalSpaceUrl"
        target="_blank"
        rel="noopener noreferrer"
        :title="personalSpaceLabel"
      >
        {{ accountId ? '个人空间' : '登录 B 站' }}
      </a>
      <a
        v-if="accountId"
        href="https://www.bilibili.com/account/history"
        target="_blank"
        rel="noopener noreferrer"
      >
        观看历史
      </a>
    </HomeMenu>
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue'
import { getUID } from '@/core/utils'
import { getUserInfo } from '@/core/user-info'
import HomeMenu from './HomeMenu.vue'
import LaunchBar from '@/components/launch-bar/LaunchBar.vue'
import { fetchMessageUnread } from './messages'

const refreshInterval = 60_000
const minimumInterval = 10_000

export default defineComponent({
  compatConfig: { MODE: 3 },
  components: { LaunchBar, HomeMenu },
  props: { active: { type: Boolean, default: true } },
  data() {
    return {
      accountId: getUID() || '',
      avatar: '',
      count: null as number | null,
      notificationsEnabled: true,
      loading: false,
      error: '',
      disposed: false,
      request: null as AbortController | null,
      refreshTimer: undefined as number | undefined,
      lastRequestAt: 0,
    }
  },
  computed: {
    personalSpaceUrl(): string {
      return this.accountId
        ? `https://space.bilibili.com/${this.accountId}`
        : 'https://passport.bilibili.com/login'
    },
    personalSpaceLabel(): string {
      return this.accountId ? '打开我的个人空间' : '登录后访问个人空间'
    },
    messageLabel(): string {
      if (!this.accountId) {
        return '打开消息，登录后查看未读数量'
      }
      if (this.error) {
        return '未读数量暂时不可用，点击打开消息'
      }
      if (this.count === null) {
        return '打开消息，正在读取未读数量'
      }
      if (!this.notificationsEnabled) {
        return '打开消息，账号已关闭消息提醒'
      }
      return this.count > 0 ? `打开消息，共 ${this.count} 条未读` : '打开消息，暂无未读'
    },
  },
  watch: {
    accountId: {
      immediate: true,
      async handler(uid: string) {
        this.avatar = ''
        if (!uid) {
          return
        }
        try {
          const info = await getUserInfo()
          if (this.disposed || uid !== this.accountId || String(info?.mid) !== uid || !info?.face) {
            return
          }
          const avatar = new URL(info.face, location.origin)
          if (/(^|\.)hdslb\.com$/i.test(avatar.hostname) && /^https?:$/.test(avatar.protocol)) {
            avatar.protocol = 'https:'
            this.avatar = avatar.href
          }
        } catch {
          // The account menu remains accessible with the local silhouette.
          if (uid === this.accountId) {
            this.avatar = ''
          }
        }
      },
    },
    active() {
      this.syncActivity()
    },
  },
  mounted() {
    document.addEventListener('visibilitychange', this.syncActivity)
    window.addEventListener('pagehide', this.pauseRefresh)
    window.addEventListener('pageshow', this.syncActivity)
    window.addEventListener('focus', this.refreshMessages)
    this.syncActivity()
  },
  beforeUnmount() {
    this.disposed = true
    this.pauseRefresh()
    document.removeEventListener('visibilitychange', this.syncActivity)
    window.removeEventListener('pagehide', this.pauseRefresh)
    window.removeEventListener('pageshow', this.syncActivity)
    window.removeEventListener('focus', this.refreshMessages)
  },
  methods: {
    pauseRefresh() {
      window.clearTimeout(this.refreshTimer)
      this.refreshTimer = undefined
      this.request?.abort()
      this.request = null
      this.loading = false
    },
    scheduleRefresh(delay: number) {
      window.clearTimeout(this.refreshTimer)
      if (this.disposed || !this.active || document.hidden) {
        return
      }
      this.refreshTimer = window.setTimeout(this.refreshMessages, delay)
    },
    syncActivity() {
      if (this.disposed || !this.active || document.hidden) {
        this.pauseRefresh()
        return
      }
      this.refreshMessages()
    },
    async refreshMessages() {
      if (this.disposed || !this.active || document.hidden) {
        return
      }
      const uid = getUID() || ''
      if (uid !== this.accountId) {
        this.pauseRefresh()
        this.accountId = uid
        this.count = null
        this.error = ''
        this.notificationsEnabled = true
        this.lastRequestAt = 0
      }
      if (!uid) {
        this.scheduleRefresh(refreshInterval)
        return
      }
      if (this.request) {
        return
      }
      const elapsed = Date.now() - this.lastRequestAt
      if (elapsed < minimumInterval) {
        this.scheduleRefresh(minimumInterval - elapsed)
        return
      }
      window.clearTimeout(this.refreshTimer)
      const controller = new AbortController()
      this.request = controller
      this.loading = true
      this.lastRequestAt = Date.now()
      try {
        const snapshot = await fetchMessageUnread(controller.signal)
        if (this.disposed || controller.signal.aborted || this.request !== controller) {
          return
        }
        if (snapshot.accountId !== (getUID() || '')) {
          return
        }
        this.count = snapshot.count
        this.notificationsEnabled = snapshot.notificationsEnabled
        this.error = ''
      } catch (error) {
        if (this.disposed || controller.signal.aborted || this.request !== controller) {
          return
        }
        this.count = null
        this.error = error instanceof Error ? error.message : '未读数量暂时不可用'
      } finally {
        if (this.request === controller) {
          this.request = null
          this.loading = false
          const accountChanged = uid !== (getUID() || '')
          if (accountChanged) {
            this.count = null
          }
          this.scheduleRefresh(accountChanged ? 0 : refreshInterval)
        }
      }
    },
  },
})
</script>
