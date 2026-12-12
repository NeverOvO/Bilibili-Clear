<template>
  <article
    class="clear-video-tile"
    :class="{
      'is-selectable': selectable,
      'is-selected': selected,
      'has-access-badge': item.accessBadge,
    }"
  >
    <span v-if="selectable && queued" class="clear-video-selection is-queued">已在稍后再看</span>
    <label v-else-if="selectable" class="clear-video-selection">
      <input
        type="checkbox"
        :checked="selected"
        :disabled="selectionDisabled || pending"
        :aria-label="`选择视频：${item.title}`"
        @change="$emit('select-toggle')"
      />
      <span>{{ selected ? '已选择' : '选择' }}</span>
    </label>
    <button
      v-if="showWatchlaterButton"
      class="clear-video-watchlater"
      type="button"
      :class="{
        'is-queued': queued,
        'is-pending': pending,
        'has-error': watchlaterError && !queued,
      }"
      :disabled="selectionDisabled || pending"
      :aria-label="`稍后再看：${item.title}`"
      :aria-pressed="queued ? 'true' : 'false'"
      :aria-busy="pending ? 'true' : 'false'"
      @click.stop="$emit('watchlater-change', !queued)"
    >
      <svg v-if="pending" class="clear-watchlater-pending" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 3.5a8.5 8.5 0 0 1 8.5 8.5" />
      </svg>
      <svg v-else-if="queued" class="clear-watchlater-check" viewBox="0 0 24 24" aria-hidden="true">
        <path d="m6 12 4 4 8-8" />
      </svg>
      <svg
        v-else-if="watchlaterError"
        class="clear-watchlater-error"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7.5v5" />
        <circle cx="12" cy="16" r=".8" fill="currentColor" stroke="none" />
      </svg>
      <svg v-else class="clear-watchlater-clock" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 6.5V12l3.5 2" />
      </svg>
      <span class="clear-watchlater-tooltip" aria-hidden="true">{{ watchlaterLabel }}</span>
    </button>
    <span
      v-if="showWatchlaterButton && watchlaterError"
      class="clear-video-watchlater-error"
      role="alert"
      :title="watchlaterError"
      >{{ queued ? '移除失败' : '添加失败' }}，点击右上角重试</span
    >
    <a
      class="clear-video-cover"
      :class="{
        'is-watched': progress && progress.completed,
        'is-started': progress && !progress.completed && progress.position > 0,
      }"
      :href="watchUrl"
      target="_blank"
      rel="noopener noreferrer"
      :aria-label="item.title + '，' + progressLabel"
      @click="onVideoClick"
    >
      <img :src="item.video.cover" :alt="item.title" loading="lazy" referrerpolicy="no-referrer" />
      <span
        v-if="item.accessBadge && !(showWatchlaterButton && watchlaterError)"
        class="clear-video-access-badge"
        :title="item.accessBadge"
        >{{ item.accessBadge }}</span
      >
      <div v-if="progress && progress.completed" class="clear-watched-mask">
        <span class="clear-watched-stamp"><span>看完了</span><small>Bilibili Clear</small></span>
      </div>
      <div
        v-else-if="progress && progress.position > 0"
        class="clear-started-mask"
        aria-hidden="true"
      ></div>
      <div class="clear-cover-meta">
        <span v-if="item.video.playCount" class="clear-cover-plays"
          >▷ {{ item.video.playCount }}</span
        >
        <span
          class="clear-cover-progress"
          :class="{ 'has-progress': hasWatchProgress, 'is-complete': playbackFinished }"
          :title="progressLabel"
          >{{ compactProgress }}</span
        >
        <span v-if="!hasWatchProgress" class="clear-cover-length">{{
          duration(item.video.duration)
        }}</span>
      </div>
      <div
        v-if="progress && progress.position > 0 && !progress.completed"
        class="clear-watch-track"
        :aria-label="progressLabel"
      >
        <span :style="{ width: progressPercent + '%' }"></span>
      </div>
    </a>
    <h3>
      <a :href="watchUrl" target="_blank" rel="noopener noreferrer" @click="onVideoClick">{{
        item.title
      }}</a>
    </h3>
    <div class="clear-video-byline">
      <a :href="authorUrl" target="_blank" rel="noopener noreferrer">{{ item.author.name }}</a><time
        :datetime="isoDate"
        >{{ time }}</time
      >
    </div>
  </article>
</template>

<script lang="ts">
import type { PropType } from 'vue'
import type { FollowingItem } from './following'
import type { WatchProgress } from './progress'

const duration = (seconds: number) => {
  const n = Math.max(0, Math.floor(Number(seconds) || 0))
  return n >= 3600
    ? `${Math.floor(n / 3600)}:${String(Math.floor(n / 60) % 60).padStart(2, '0')}:${String(
        n % 60,
      ).padStart(2, '0')}`
    : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}
export default {
  compatConfig: { MODE: 3 },
  props: {
    item: { type: Object as PropType<FollowingItem>, required: true },
    progress: { type: Object as PropType<WatchProgress>, default: undefined },
    selectable: { type: Boolean, default: false },
    selected: { type: Boolean, default: false },
    queued: { type: Boolean, default: false },
    selectionDisabled: { type: Boolean, default: false },
    pending: { type: Boolean, default: false },
    watchlaterError: { type: String, default: '' },
  },
  emits: ['select-toggle', 'watchlater-change'],
  computed: {
    authorUrl(): string {
      return `https://space.bilibili.com/${this.item.author.id}`
    },
    isoDate(): string {
      return new Date(this.item.timestamp).toISOString()
    },
    time(): string {
      return new Date(this.item.timestamp).toLocaleTimeString('zh-CN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    },
    showWatchlaterButton(): boolean {
      return !this.progress?.completed
    },
    watchlaterLabel(): string {
      if (this.pending) {
        return '正在更新…'
      }
      if (this.watchlaterError) {
        return this.queued ? '重试移除' : '重试添加'
      }
      return this.queued ? '取消稍后再看' : '稍后再看'
    },
    hasWatchProgress(): boolean {
      return Boolean(this.progress)
    },
    playbackFinished(): boolean {
      const p = this.progress
      return Boolean(p && (p.playbackEnded || (p.duration > 0 && p.position >= p.duration)))
    },
    compactProgress(): string {
      const p = this.progress
      if (!this.hasWatchProgress) {
        return '无观看记录'
      }
      const total = p.duration || this.item.video.duration
      const position = this.playbackFinished && total > 0 ? total : p.position
      const part = p.pages > 1 || p.page > 1 ? `P${p.page || 1} ` : ''
      const clock = (value: number) => duration(value).padStart(5, '0')
      return `${part}${clock(position)}/${total > 0 ? clock(total) : '--:--'}`
    },
    progressLabel(): string {
      if (!this.hasWatchProgress) {
        return '无观看记录'
      }
      return `${this.playbackFinished ? '已播放结束，' : '观看进度：'}${this.compactProgress}`
    },
    progressPercent(): number {
      return Math.min(
        100,
        Math.max(
          0,
          (this.progress.position / (this.progress.duration || this.item.video.duration || 1)) *
            100,
        ),
      )
    },
    watchUrl(): string {
      const url = new URL(this.item.url)
      const p = this.progress
      if (p && !p.completed) {
        if (p.page > 1) {
          url.searchParams.set('p', String(p.page))
        }
        if (p.position > 0 && !p.partCompleted) {
          url.searchParams.set('t', String(Math.floor(p.position)))
        }
      }
      return url.href
    },
  },
  methods: {
    duration,
    onVideoClick(event: MouseEvent) {
      if (!this.selectable) {
        return
      }
      event.preventDefault()
      if (!this.selectionDisabled && !this.queued && !this.pending) {
        this.$emit('select-toggle')
      }
    },
  },
}
</script>
