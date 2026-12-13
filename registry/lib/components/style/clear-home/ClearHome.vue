<template>
  <div class="clear-home-root">
    <div
      ref="scrollShell"
      class="clear-home-shell"
      :class="{ 'is-following': following, 'bilibili-clear-home-view': following }"
      :data-html2canvas-ignore="!following ? '' : null"
      @scroll.passive="scheduleBackToTop"
    >
      <header v-if="following" class="clear-home-toolbar">
        <a
          ref="homeBrand"
          class="clear-home-brand"
          href="https://www.bilibili.com/"
          aria-label="Bilibili Clear 首页"
        >
          <ClearBrandIcon /><span>Bilibili <strong>Clear</strong></span
          ><small v-if="isBeta">Beta</small>
        </a>
        <HomeNavigation :active="following" />
        <select
          ref="modeSelect"
          class="clear-mode-select"
          aria-label="首页模式"
          :value="mode"
          @change="changeMode"
        >
          <option value="关注极简">模式切换-关注极简</option>
          <option value="原版精简">模式切换-原版精简</option>
        </select>
      </header>
      <FollowingFeed v-if="followingMounted" v-show="following" :active="following" />
    </div>
    <div v-if="homeFailed" class="clear-home-recovery" role="alert">
      极简首页加载异常，已暂时切回原版。
      <button type="button" @click="setMode(true)">重试</button>
    </div>
    <button
      v-if="!following && !homeFailed"
      ref="originalMode"
      type="button"
      class="clear-mode-switch"
      title="切换到关注极简首页"
      @click="setMode(true)"
    >
      <ClearBrandIcon />模式切换-关注极简
    </button>
    <button
      v-show="following && showBackToTop"
      :data-html2canvas-ignore="following && showBackToTop ? null : ''"
      class="clear-back-to-top"
      type="button"
      title="返回顶部"
      aria-label="返回顶部"
      @click="backToTop"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path d="m8.5 7-3-3.5M15.5 7l3-3.5M6.5 20v1.5m11-1.5v1.5" />
        <rect x="3" y="7" width="18" height="13" rx="3.7" fill="currentColor" fill-opacity=".07" />
        <path d="M8 10h8m-7.1 5.1L12 12l3.1 3.1M12 12v5.3" />
      </svg>
      <span>顶部</span>
    </button>
  </div>
</template>

<script lang="ts">
import {
  getComponentSettings,
  addComponentListener,
  removeComponentListener,
} from '@/core/settings'
import { sizeChange } from '@/core/observer'
import { isClearHomeBootstrapBypassed } from '@/client/clear-home-bootstrap'
import ClearBrandIcon from '@/ui/clear/ClearBrandIcon.vue'
import { recordRuntimeDiagnostic } from '@/core/performance/runtime-diagnostics'
import { pauseHomePreviews } from './native-home'
import FollowingFeed from './FollowingFeed.vue'
import HomeNavigation from './HomeNavigation.vue'

export default {
  compatConfig: { MODE: 3 },
  components: { ClearBrandIcon, FollowingFeed, HomeNavigation },
  data() {
    const savedMode = getComponentSettings('clearHome').options.mode
    // A one-page startup fallback must not rewrite the user's saved homepage choice.
    const mode = isClearHomeBootstrapBypassed() ? '原版精简' : savedMode
    return {
      isBeta: webpackGitInfo.branch === 'beta',
      mode,
      homeFailed: false,
      followingMounted: mode === '关注极简',
      showBackToTop: false,
    }
  },
  computed: {
    following(): boolean {
      return this.mode === '关注极简'
    },
  },
  watch: {
    following: {
      immediate: true,
      handler(value: boolean) {
        this.backToTopRuntime.resumePreviews?.()
        this.backToTopRuntime.resumePreviews = value ? pauseHomePreviews() : null
        if (value) {
          this.homeFailed = false
          this.followingMounted = true
        }
        document.documentElement.classList.toggle('clear-following-active', value)
        this.$nextTick(this.scheduleBackToTop)
      },
    },
  },
  beforeCreate() {
    // Scheduling state stays outside Vue reactivity; scrolling only updates the threshold flag.
    this.backToTopRuntime = {
      resumePreviews: null as (() => void) | null,
      frame: null as number | null,
      observer: null as ResizeObserver | null,
      disposed: false,
    }
  },
  created() {
    addComponentListener('clearHome.mode', this.onModeChanged)
  },
  mounted() {
    ;[this.backToTopRuntime.observer] = sizeChange(
      this.$refs.scrollShell as HTMLElement,
      this.scheduleBackToTop,
    )
    this.scheduleBackToTop()
  },
  beforeUnmount() {
    const runtime = this.backToTopRuntime
    runtime.disposed = true
    runtime.resumePreviews?.()
    runtime.observer?.disconnect()
    if (runtime.frame !== null) {
      window.cancelAnimationFrame(runtime.frame)
    }
    removeComponentListener('clearHome.mode', this.onModeChanged)
    document.documentElement.classList.remove('clear-following-active')
  },
  errorCaptured() {
    // A failed render must not overwrite the saved mode.
    this.followingMounted = false
    this.mode = '原版精简'
    this.homeFailed = true
    recordRuntimeDiagnostic('component-failed', { phase: 'home' }, true)
    return false
  },
  methods: {
    scheduleBackToTop() {
      const runtime = this.backToTopRuntime
      if (runtime.disposed || runtime.frame !== null) {
        return
      }
      runtime.frame = window.requestAnimationFrame(() => {
        runtime.frame = null
        const shell = this.$refs.scrollShell as HTMLElement | undefined
        const visible = Boolean(this.following && shell && shell.scrollTop > shell.clientHeight)
        if (this.showBackToTop !== visible) {
          this.showBackToTop = visible
        }
      })
    },
    backToTop() {
      const shell = this.$refs.scrollShell as HTMLElement | undefined
      if (!shell || !this.following) {
        return
      }
      // Keep keyboard focus on a visible control when the floating button hides on the way up.
      ;(this.$refs.homeBrand as HTMLElement | undefined)?.focus({ preventScroll: true })
      shell.scrollTo({
        top: 0,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      })
    },
    onModeChanged(value: string) {
      this.mode = value
    },
    setMode(following: boolean) {
      this.homeFailed = false
      const mode = following ? '关注极简' : '原版精简'
      this.mode = mode
      getComponentSettings('clearHome').options.mode = mode
      this.$nextTick(() => {
        const control = following ? this.$refs.modeSelect : this.$refs.originalMode
        control?.focus({ preventScroll: true })
      })
    },
    changeMode(event: Event) {
      this.setMode((event.target as HTMLSelectElement).value === '关注极简')
    },
  },
}
</script>
