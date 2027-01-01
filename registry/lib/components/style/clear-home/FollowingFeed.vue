<template>
  <main class="clear-following-content" aria-label="关注更新">
    <p v-if="!accountId" class="clear-feed-notice">
      登录 B 站后显示关注内容。<a
        href="https://passport.bilibili.com/login"
        target="_blank"
        rel="noopener noreferrer"
        >前往登录</a
      >，完成后点击刷新动态。
    </p>
    <p v-if="error" class="clear-feed-notice is-error" role="alert">
      {{ error }} <button type="button" :disabled="loading" @click="retryPages">重试</button>
    </p>
    <p v-if="historyError" class="clear-feed-notice" role="status">
      {{ historyError }}
      <button type="button" :disabled="historyLoading" @click="syncHistory(true)">重试同步</button>
    </p>
    <p v-if="watchlaterError" class="clear-feed-notice" role="status">
      {{ watchlaterError }}
      <button type="button" :disabled="watchlaterLoading" @click="syncWatchlater">
        重试读取稍后再看
      </button>
    </p>
    <p v-if="historySummary" class="clear-sync-status" role="status">{{ historySummary }}</p>
    <div class="clear-feed-tabbar">
      <div class="clear-feed-tabs" role="tablist" aria-label="关注内容" @keydown="onTabKeydown">
        <button
          id="clear-video-tab"
          ref="videoTab"
          type="button"
          role="tab"
          aria-controls="clear-video-panel"
          :aria-selected="section === 'video'"
          :tabindex="section === 'video' ? 0 : -1"
          @click="switchSection('video')"
        >
          视频 <span>{{ videos.length }}</span>
        </button>
        <button
          id="clear-post-tab"
          ref="postTab"
          type="button"
          role="tab"
          aria-controls="clear-post-panel"
          :aria-selected="section === 'post'"
          :tabindex="section === 'post' ? 0 : -1"
          @click="switchSection('post')"
        >
          帖子 <span>{{ posts.length }}</span>
        </button>
      </div>
      <div class="clear-feed-actions">
        <select
          v-if="section === 'video'"
          class="clear-feed-filter"
          aria-label="按观看状态筛选"
          :value="videoFilter"
          :disabled="batchBusy || selectionMode"
          @change="filterVideos"
        >
          <option value="all">全部视频</option>
          <option value="unfinished">未看完</option>
          <option value="completed">已看完</option>
        </select>
        <select
          v-else
          class="clear-feed-filter"
          aria-label="筛选帖子"
          :value="lotteryOnly ? 'lottery' : 'all'"
          @change="toggleLotteryFilter"
        >
          <option value="all">全部帖子</option>
          <option value="lottery">只看抽奖（{{ lotteryPosts.length }}）</option>
        </select>
        <a
          class="clear-watchlater-entry"
          href="https://www.bilibili.com/watchlater/list#/list"
          target="_blank"
          rel="noopener noreferrer"
          :title="watchlaterError || '打开稍后再看列表'"
          >稍后再看 <span>{{ watchlaterCount === null ? '—' : watchlaterCount }}</span></a
        >
        <button
          v-if="section === 'video' && accountId"
          type="button"
          :disabled="batchBusy"
          @click="toggleSelectionMode"
        >
          {{ selectionMode ? '取消选择' : '批量添加' }}
        </button>
        <button type="button" :disabled="loading || batchBusy" @click="reload">
          {{ loading ? '加载中…' : '刷新' }}
        </button>
        <HomeMenu label="更多操作">
          <template #trigger><span class="clear-more-icon">•••</span></template>
          <button type="button" :disabled="historyLoading || !accountId" @click="syncHistory(true)">
            {{ historyLoading ? '同步中…' : '同步观看记录' }}
          </button>
          <button v-if="isBeta" type="button" @click="showHomeDiagnostics">查看诊断日志</button>
          <small>{{ lastSync || '向前补充最近 7 天，最多 900 条' }}</small>
        </HomeMenu>
      </div>
    </div>
    <div
      class="clear-following-panels"
      :data-section="section"
      :aria-busy="loading ? 'true' : 'false'"
    >
      <section
        v-show="section === 'video'"
        id="clear-video-panel"
        :data-html2canvas-ignore="section === 'video' ? null : ''"
        class="clear-followed-videos"
        role="tabpanel"
        aria-labelledby="clear-video-tab"
        tabindex="0"
      >
        <div v-if="selectionMode" class="clear-batch-toolbar">
          <span>已选择 {{ selectedVideos.length }} 个视频</span>
          <div class="clear-batch-actions">
            <button type="button" :disabled="batchBusy" @click="selectUnfinished">
              选择已加载的未看完
            </button>
            <button
              type="button"
              :disabled="batchBusy || !selectedVideos.length"
              @click="selectedBvids = []"
            >
              清空选择
            </button>
            <button
              type="button"
              :disabled="batchBusy || singleBusy || !selectedVideos.length"
              @click="submitSelected"
            >
              {{ batchBusy ? '正在添加…' : '一键添加所选' }}
            </button>
          </div>
        </div>
        <div
          v-if="batchMessage"
          class="clear-batch-status"
          :class="{ 'is-error': batchError }"
          role="status"
        >
          <p>{{ batchMessage }}</p>
          <p v-if="batchError">{{ batchError }}</p>
        </div>
        <section v-for="group in videoDays" :key="group.key" class="clear-day-group">
          <div class="clear-day-actions">
            <h3 class="clear-day-title">
              <time :datetime="group.key">{{ group.label }}</time><span
                >{{ group.items.length }} 条视频</span
              >
            </h3>
            <button
              v-if="videoFilter !== 'completed' && !selectionMode"
              type="button"
              :disabled="batchBusy || singleBusy || !group.unfinishedCount"
              title="仅添加当前已加载的当天未看完视频，自动跳过列表中已有视频"
              @click="submitDay(group.items)"
            >
              添加当天未看完（{{ group.unfinishedCount }}）
            </button>
          </div>
          <FeedBlock
            v-for="block in group.blocks"
            :key="block[0].id"
            :items="block"
            :active="viewActive && section === 'video'"
            class="clear-video-grid"
          >
            <VideoTile
              v-for="item in block"
              :key="item.id"
              :item="item"
              :progress="progressFor(item)"
              :selectable="selectionMode"
              :selected="selectedIds.has(item.video.bvid)"
              :queued="watchlaterAids.has(item.video.aid)"
              :selection-disabled="batchBusy"
              :pending="
                Boolean(singleRequests[item.video.bvid]) ||
                (addingIds.has(item.video.bvid) && !watchlaterAids.has(item.video.aid))
              "
              :watchlater-error="watchlaterErrorFor(item)"
              @select-toggle="toggleSelected(item)"
              @watchlater-change="setSingleWatchlater(item, $event)"
            />
          </FeedBlock>
        </section>
        <p v-if="!visibleVideos.length && accountId" class="clear-feed-empty">
          {{
            loading
              ? '正在读取关注视频…'
              : videoFilter === 'all'
                ? '当前没有关注视频。'
                : '已加载的视频中没有符合筛选条件的内容。'
          }}
          <button
            v-if="videoFilter !== 'all' && !selectionMode"
            type="button"
            @click="videoFilter = 'all'"
          >
            显示全部
          </button>
        </p>
      </section>
      <section
        v-if="postPanelMounted"
        v-show="section === 'post'"
        id="clear-post-panel"
        :data-html2canvas-ignore="section === 'post' ? null : ''"
        class="clear-followed-posts"
        role="tabpanel"
        aria-labelledby="clear-post-tab"
        tabindex="0"
      >
        <p
          v-if="detailsPaused || (!postDetailPending && postDetailIssueCount)"
          class="clear-feed-notice"
          role="status"
        >
          <span v-if="detailsPaused">{{ detailPauseMessage }} 已暂停后续读取，已有内容保留。</span>
          <span v-else>{{ postDetailIssueCount }} 条动态的信息尚未完整读取。</span>
          <button type="button" :disabled="Boolean(detailsRequest)" @click="retryPostBodies">
            {{ detailsPaused ? '继续读取' : '重试未读信息' }}
          </button>
        </p>
        <p
          v-if="lotteryOnly && unconfirmedLotteryCount"
          class="clear-history-summary"
          role="status"
        >
          {{ unconfirmedLotteryCount }} 条动态的抽奖信息尚未确认，符合条件的内容会加入列表。
        </p>
        <details
          v-if="filteredPosts.folded.length"
          class="clear-suspected-posts"
          :open="suspectedOpen"
          @toggle="onSuspectedToggle"
        >
          <summary>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7" /></svg>
            <strong>疑似广告</strong
            ><span
              >{{ filteredPosts.folded.length }} 组<span v-if="duplicatePostCount">
                · 已合并 {{ duplicatePostCount }} 条重复内容</span
              ></span
            >
            <small>{{ suspectedOpen ? '收起' : '展开查看' }}</small>
          </summary>
          <div
            v-if="foldedContentMounted"
            class="clear-suspected-content"
            :data-html2canvas-ignore="suspectedOpen ? null : ''"
          >
            <PostDay
              v-for="group in foldedPostDays"
              :key="group.key"
              :group="group"
              :folded-meta="foldedPostMeta"
              layout-key="folded"
              :detail-states="postDetailStates"
              :details-busy="detailsPaused && Boolean(detailsRequest)"
              :active="viewActive && section === 'post' && suspectedOpen"
              @card-change="trackCard"
              @load-detail="loadPostBodies"
              @before-layout="preservePostPosition"
              @layout-ready="installObservers"
              @open-lottery="lotteryItem = $event"
            />
          </div>
        </details>
        <PostDay
          v-for="group in postDays"
          :key="group.key"
          :group="group"
          :layout-key="lotteryOnly ? 'lottery' : 'posts'"
          :detail-states="postDetailStates"
          :details-busy="detailsPaused && Boolean(detailsRequest)"
          :active="viewActive && section === 'post'"
          @card-change="trackCard"
          @load-detail="loadPostBodies"
          @before-layout="preservePostPosition"
          @layout-ready="installObservers"
          @open-lottery="lotteryItem = $event"
        />
        <p v-if="!selectedPosts.length" class="clear-feed-empty" role="status">
          {{
            loading
              ? '正在读取关注帖子…'
              : lotteryOnly
                ? postDetailPending
                  ? '正在查找已加载动态中的抽奖内容…'
                  : '当前尚未识别到抽奖动态，可重试未读信息或继续查找更早的动态。'
                : '已加载的内容暂无关注帖子，可继续加载更早的动态。'
          }}
        </p>
      </section>
    </div>
    <div ref="sentinel" class="clear-feed-sentinel" aria-hidden="true"></div>
    <footer class="clear-feed-pagination">
      <button v-if="hasMore && accountId" type="button" :disabled="loading" @click="loadMore">
        {{
          loading
            ? pagesLoaded < 4
              ? `正在加载首批内容（${pagesLoaded} / 4 页）…`
              : '正在加载…'
            : section === 'post' && lotteryOnly
              ? '继续查找更早的抽奖动态（最多 4 页）'
              : '加载更早的关注内容'
        }}
      </button>
      <p v-else-if="accountId && !loading">已到底。</p>
    </footer>
    <LotteryDialog v-if="lotteryItem && active" :item="lotteryItem" @close="lotteryItem = null" />
  </main>
</template>

<script lang="ts">
import { getUID } from '@/core/utils'
import { visibleInside } from '@/core/observer'
import {
  recordRuntimeDiagnostic,
  runtimeDiagnostics,
  startRuntimeWork,
} from '@/core/performance/runtime-diagnostics'
import {
  fetchFollowingPage,
  fetchFollowingPostDetail,
  FollowingItem,
  FollowingApiError,
  mergeFollowingItem,
} from './following'
import { createFeedIndex } from './feed-index'
import { selectFeedAccount } from './feed-cache'
import { getProgressStore } from './runtime'
import {
  addWatchlaterBatch,
  fetchWatchlater,
  setWatchlaterVideo,
  type WatchlaterChanges,
} from './watchlater'
import { groupSuspectedPosts } from './post-filter'
import { showHomeDiagnostics } from '@/client/clear-home-diagnostics'
import { feedTools } from '@/components/settings-panel/page-tools'
import HomeMenu from './HomeMenu.vue'
import FeedBlock from './FeedBlock.vue'
import VideoTile from './VideoTile.vue'
import PostDay from './PostDay.vue'
import LotteryDialog from './LotteryDialog.vue'

const dateKey = (timestamp: number) => {
  const d = new Date(timestamp)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}
const groupDays = (items: FollowingItem[]) => {
  const groups: { key: string; label: string; items: FollowingItem[] }[] = []
  const today = dateKey(Date.now())
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  for (const item of items) {
    const key = dateKey(item.timestamp)
    let group = groups[groups.length - 1]
    if (!group || group.key !== key) {
      let label = key.replace(/-/g, '.')
      if (key === today) {
        label = '今天'
      } else if (key === dateKey(yesterday.getTime())) {
        label = '昨天'
      }
      group = { key, label, items: [] }
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}
const uniqueVideos = (items: FollowingItem[]) => {
  const aids = new Set<number>()
  const bvids = new Set<string>()
  return items.filter(item => {
    const { video } = item
    if (!video || video.aid <= 0 || !video.bvid || aids.has(video.aid) || bvids.has(video.bvid)) {
      return false
    }
    aids.add(video.aid)
    bvids.add(video.bvid)
    return true
  })
}

export default {
  compatConfig: { MODE: 3 },
  components: { HomeMenu, FeedBlock, VideoTile, PostDay, LotteryDialog },
  props: { active: { type: Boolean, default: true } },
  data() {
    return {
      isBeta: webpackGitInfo.branch === 'beta',
      accountId: getUID() || '',
      items: [] as readonly FollowingItem[],
      pageVisible: true,
      offset: '',
      hasMore: true,
      loading: false,
      error: '',
      retryRefresh: false,
      pagesLoaded: 0,
      started: false,
      historyLoading: false,
      historyError: '',
      historySummary: '',
      lastSync: '',
      syncTimer: undefined as number | undefined,
      videoFilter: 'all',
      revision: 0,
      section: 'video',
      postPanelMounted: false,
      disposed: false,
      suspectedOpen: false,
      foldedContentMounted: false,
      lotteryOnly: false,
      lotteryItem: null as FollowingItem | null,
      postDetailStates: {} as Record<
        string,
        'queued' | 'loading' | 'loaded' | 'failed' | 'unavailable'
      >,
      postDetailQueue: [] as string[],
      detailsPaused: false,
      detailFailureCount: 0,
      detailPauseMessage: '',
      detailsRequest: null as AbortController | null,
      request: null as AbortController | null,
      historyRequest: null as AbortController | null,
      watchlaterRequest: null as AbortController | null,
      watchlaterLoading: false,
      watchlaterError: '',
      watchlaterCount: null as number | null,
      watchlaterAids: new Set<number>(),
      lastWatchlaterSync: 0,
      selectionMode: false,
      selectedBvids: [] as string[],
      batchBusy: false,
      batchMessage: '',
      batchError: '',
      addingBvids: [] as string[],
      batchRequest: null as AbortController | null,
      singleRequests: {} as Record<string, AbortController>,
      singleErrors: {} as Record<string, { queued: boolean; message: string }>,
      recentWatchlaterChanges: new Map() as WatchlaterChanges,
      watchlaterRefreshTimer: null as number | null,
      unsubscribe: null as (() => void) | null,
      scrollRoot: null as HTMLElement | null,
      pageObserver: null as IntersectionObserver | null,
      postObserver: null as IntersectionObserver | null,
      nearBottom: false,
      autoLoadArmed: false,
      userScrollUntil: 0,
      lastScrollTop: 0,
      pointerScrolling: false,
      scrollPositions: { video: 0, post: 0 },
      restoringScroll: false,
      postAnchorFrame: null as number | null,
    }
  },
  computed: {
    viewActive(): boolean {
      return this.active && this.pageVisible
    },
    videos(): FollowingItem[] {
      return this.postRuntime.index.read(this.items).videos
    },
    posts(): FollowingItem[] {
      return Array.from(this.postRuntime.index.read(this.items).posts.values())
    },
    postsById(): Map<string, FollowingItem> {
      return this.postRuntime.index.read(this.items).posts
    },
    lotteryPosts(): FollowingItem[] {
      return this.posts.filter((item: FollowingItem) => Boolean(item.lottery))
    },
    selectedPosts(): FollowingItem[] {
      return this.lotteryOnly ? this.lotteryPosts : this.posts
    },
    postDetailPending(): number {
      return Object.values(this.postDetailStates).filter(
        state => state === 'queued' || state === 'loading',
      ).length
    },
    postDetailIssueCount(): number {
      return Object.values(this.postDetailStates).filter(
        state => state === 'failed' || state === 'unavailable',
      ).length
    },
    unconfirmedLotteryCount(): number {
      return this.posts.filter((item: FollowingItem) => !item.lottery && !item.lotteryChecked)
        .length
    },
    videoProgress() {
      void this.revision
      const finish = startRuntimeWork('progress-read')
      const progress = getProgressStore().getMany(
        this.videos.map((item: FollowingItem) => item.video.bvid),
        this.accountId,
      )
      finish(this.videos.length)
      return progress
    },
    visibleVideos(): FollowingItem[] {
      if (this.videoFilter === 'all') {
        return this.videos
      }
      const completed = this.videoFilter === 'completed'
      // Unknown progress and a single finished part do not prove whole-video completion.
      return this.videos.filter(
        (item: FollowingItem) => Boolean(this.progressFor(item)?.completed) === completed,
      )
    },
    videoDays() {
      return groupDays(this.visibleVideos).map(group => ({
        ...group,
        // 60 is divisible by every responsive grid width (one through five columns).
        blocks: lodash.chunk(group.items, 60),
        unfinishedCount: this.unfinishedVideos(group.items).length,
      }))
    },
    filteredPosts() {
      // An explicit lottery search shows all matches, including marketing posts.
      if (this.lotteryOnly) {
        return { visible: this.lotteryPosts, folded: [] }
      }
      return groupSuspectedPosts(this.posts)
    },
    postDays() {
      return groupDays(this.filteredPosts.visible)
    },
    foldedPostDays() {
      // Keep the original timeline even when one group spans multiple dates.
      const ids = new Set(Object.keys(this.foldedPostMeta))
      return groupDays(this.posts.filter((item: FollowingItem) => ids.has(item.id)))
    },
    foldedPostMeta(): Record<string, string> {
      return Object.fromEntries(
        this.filteredPosts.folded.flatMap(group =>
          group.items.map((item: FollowingItem) => [item.id, group.reasons.join(' · ')]),
        ),
      )
    },
    duplicatePostCount(): number {
      return this.filteredPosts.folded.reduce((total, group) => total + group.items.length - 1, 0)
    },
    selectedIds(): Set<string> {
      return new Set(this.selectedBvids)
    },
    addingIds(): Set<string> {
      return new Set(this.addingBvids)
    },
    selectedVideos(): FollowingItem[] {
      return this.visibleVideos.filter((item: FollowingItem) =>
        this.selectedIds.has(item.video.bvid),
      )
    },
    singleBusy(): boolean {
      return Object.keys(this.singleRequests).length > 0
    },
  },
  watch: {
    viewActive(value: boolean) {
      if (!value) {
        this.lotteryItem = null
        this.request?.abort()
        this.request = null
        this.loading = false
        if (this.watchlaterRequest) {
          this.watchlaterRequest.abort()
          this.watchlaterRequest = null
          this.watchlaterLoading = false
          this.lastWatchlaterSync = 0
        }
        window.clearTimeout(this.watchlaterRefreshTimer)
        if (this.historyRequest && !this.postRuntime.extendedHistory) {
          this.historyRequest.abort()
          this.historyRequest = null
          this.historyLoading = false
          this.postRuntime.resumeHistory = true
        }
        this.cancelPostBodies()
        this.disconnectFeedObservers()
        this.autoLoadArmed = false
        this.pointerScrolling = false
        return
      }
      this.onFocus()
      this.ensureStarted()
      if (this.postRuntime.resumeHistory) {
        this.postRuntime.resumeHistory = false
        this.syncHistory()
      }
      this.$nextTick(() => {
        this.restoreScroll()
        this.installObservers()
      })
    },
  },
  beforeCreate() {
    // Scheduling and DOM bookkeeping do not belong in Vue's reactive render graph.
    this.postRuntime = {
      index: createFeedIndex(mergeFollowingItem),
      remainingPages: 0,
      extendedHistory: false,
      resumeHistory: false,
      observerFrame: null as number | null,
      observedCards: new Set<HTMLElement>(),
      reads: new Map<string, AbortController>(),
      explicit: new Set<string>(),
      nearbyCards: new Map<string, HTMLElement>(),
      pendingDetails: new Map<string, FollowingItem>(),
      detailTimer: null as number | null,
    }
  },
  created() {
    this.unsubscribe = getProgressStore().subscribe(() => {
      this.revision++
    })
    window.addEventListener('focus', this.onFocus)
    window.addEventListener('pagehide', this.suspendFeed)
    window.addEventListener('pageshow', this.syncVisibility)
    document.addEventListener('freeze', this.suspendFeed)
    document.addEventListener('resume', this.syncVisibility)
    document.addEventListener('visibilitychange', this.syncVisibility)
    this.syncVisibility()
    this.ensureStarted()
  },
  mounted() {
    feedTools.value = this
    this.scrollRoot = (this.$el as HTMLElement).closest('.clear-home-shell') as HTMLElement
    this.scrollRoot?.addEventListener('scroll', this.onScroll, { passive: true })
    this.scrollRoot?.addEventListener('wheel', this.onUserScroll, { passive: true })
    this.scrollRoot?.addEventListener('touchmove', this.onUserScroll, { passive: true })
    this.scrollRoot?.addEventListener('keydown', this.onScrollKey)
    this.scrollRoot?.addEventListener('pointerdown', this.onPointerDown, { passive: true })
    window.addEventListener('pointerup', this.onPointerUp, { passive: true })
    window.addEventListener('pointercancel', this.onPointerUp, { passive: true })
    this.installObservers()
  },
  beforeUnmount() {
    this.disposed = true
    if (feedTools.value === this) {
      feedTools.value = undefined
    }
    window.clearTimeout(this.syncTimer)
    selectFeedAccount('')
    window.cancelAnimationFrame(this.postAnchorFrame)
    this.cancelPostBodies()
    this.request?.abort()
    this.historyRequest?.abort()
    this.watchlaterRequest?.abort()
    this.batchRequest?.abort()
    this.cancelSingleRequests()
    window.clearTimeout(this.watchlaterRefreshTimer)
    this.unsubscribe?.()
    this.disconnectFeedObservers()
    this.scrollRoot?.removeEventListener('scroll', this.onScroll)
    this.scrollRoot?.removeEventListener('wheel', this.onUserScroll)
    this.scrollRoot?.removeEventListener('touchmove', this.onUserScroll)
    this.scrollRoot?.removeEventListener('keydown', this.onScrollKey)
    this.scrollRoot?.removeEventListener('pointerdown', this.onPointerDown)
    window.removeEventListener('pointerup', this.onPointerUp)
    window.removeEventListener('pointercancel', this.onPointerUp)
    window.removeEventListener('focus', this.onFocus)
    window.removeEventListener('pagehide', this.suspendFeed)
    window.removeEventListener('pageshow', this.syncVisibility)
    document.removeEventListener('freeze', this.suspendFeed)
    document.removeEventListener('resume', this.syncVisibility)
    document.removeEventListener('visibilitychange', this.syncVisibility)
  },
  methods: {
    showHomeDiagnostics,
    suspendFeed() {
      this.pageVisible = false
    },
    syncVisibility() {
      this.pageVisible = !document.hidden
    },
    filterVideos(event: Event) {
      if (this.batchBusy || this.selectionMode) {
        return
      }
      this.videoFilter = (event.target as HTMLSelectElement).value
      this.autoLoadArmed = false
      this.nearBottom = false
      this.$nextTick(this.installObservers)
    },
    toggleLotteryFilter() {
      this.lotteryOnly = !this.lotteryOnly
      this.trimPostReads()
      this.autoLoadArmed = false
      this.nearBottom = false
      // Reuse cursor pages, but discover missing lottery metadata even for hidden cards.
      this.$nextTick(this.installObservers)
    },
    onSuspectedToggle(event: Event) {
      this.suspectedOpen = (event.currentTarget as HTMLDetailsElement).open
      if (this.suspectedOpen) {
        this.foldedContentMounted = true
      }
      this.$nextTick(this.installObservers)
    },
    ensureStarted() {
      if (!this.viewActive || !this.accountId || this.disposed) {
        return
      }
      if (!this.started) {
        this.started = true
        this.loadPages(4)
        this.syncHistory()
        this.syncWatchlater()
      } else if (!this.loading && !this.error && this.hasMore) {
        const remaining = this.postRuntime.remainingPages || Math.max(0, 4 - this.pagesLoaded)
        if (remaining) {
          this.loadPages(remaining)
        }
      }
    },
    disconnectFeedObservers() {
      const runtime = this.postRuntime
      if (runtime.observerFrame !== null) {
        window.cancelAnimationFrame(runtime.observerFrame)
        runtime.observerFrame = null
      }
      this.pageObserver?.disconnect()
      this.pageObserver = null
      this.postObserver?.disconnect()
      this.postObserver = null
      runtime.nearbyCards.clear()
    },
    installObservers() {
      if (this.disposed || !this.viewActive || this.postRuntime.observerFrame !== null) {
        return
      }
      // Several day groups can finish layout together; reconcile targets once per frame.
      this.postRuntime.observerFrame = window.requestAnimationFrame(() => {
        this.postRuntime.observerFrame = null
        const finish = startRuntimeWork('feed-observers')
        this.refreshFeedObservers()
        finish(this.postRuntime.observedCards.size)
      })
    },
    trackCard(element: HTMLElement, active: boolean) {
      const runtime = this.postRuntime
      if (active && !this.disposed) {
        runtime.observedCards.add(element)
        this.postObserver?.observe(element)
      } else if (runtime.observedCards.delete(element)) {
        this.postObserver?.unobserve(element)
        const id = element.dataset.postId
        if (runtime.nearbyCards.get(id) === element) {
          runtime.nearbyCards.delete(id)
          this.installObservers()
        }
      }
    },
    refreshFeedObservers() {
      if (!this.viewActive || this.disposed || !this.scrollRoot || !this.$refs.sentinel) {
        return
      }
      if (!this.pageObserver) {
        ;[this.pageObserver] = visibleInside(
          this.$refs.sentinel as HTMLElement,
          this.scrollRoot,
          '0px 0px 800px 0px',
          entries => {
            this.nearBottom = entries.some(entry => entry.isIntersecting)
            this.tryAutoLoad()
          },
        )
      }
      const runtime = this.postRuntime
      if (this.section !== 'post') {
        this.postObserver?.disconnect()
        this.postObserver = null
        runtime.nearbyCards.clear()
        return
      }
      if (!this.postObserver) {
        ;[this.postObserver] = visibleInside([], this.scrollRoot, '1600px 0px', entries => {
          if (!this.viewActive || this.disposed || this.section !== 'post') {
            return
          }
          for (const entry of entries) {
            const element = entry.target as HTMLElement
            if (!runtime.observedCards.has(element)) {
              continue
            }
            const id = element.dataset.postId
            if (entry.isIntersecting) {
              runtime.nearbyCards.set(id, element)
            } else if (runtime.nearbyCards.get(id) === element) {
              runtime.nearbyCards.delete(id)
            }
          }
          this.trimPostReads()
          // Bodies start farther ahead than thumbnails, and reading-area work goes first.
          this.loadPostBodies(undefined, [...runtime.nearbyCards.keys()])
        })
        for (const element of runtime.observedCards) {
          this.postObserver.observe(element)
        }
      }
      this.trimPostReads()
      if (this.lotteryOnly) {
        this.loadPostBodies()
      } else {
        this.drainPostQueue()
      }
    },
    onUserScroll() {
      this.userScrollUntil = Date.now() + 1200
    },
    onPointerDown(event: PointerEvent) {
      if (event.button === 0) {
        this.pointerScrolling = true
      }
    },
    onPointerUp() {
      this.pointerScrolling = false
    },
    onScrollKey(event: KeyboardEvent) {
      if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key)) {
        this.onUserScroll()
      }
    },
    onScroll() {
      if (!this.viewActive || !this.scrollRoot || this.restoringScroll) {
        return
      }
      const top = this.scrollRoot.scrollTop
      if (
        top > this.lastScrollTop + 1 &&
        (this.pointerScrolling || Date.now() < this.userScrollUntil)
      ) {
        this.autoLoadArmed = true
      }
      this.lastScrollTop = top
      this.scrollPositions[this.section] = top
      // One scroll arms one bounded batch; filtering never starts a fill-the-viewport loop.
      this.tryAutoLoad()
    },
    tryAutoLoad() {
      if (
        !this.viewActive ||
        !this.nearBottom ||
        !this.autoLoadArmed ||
        this.loading ||
        this.error ||
        this.pagesLoaded < 4 ||
        !this.hasMore
      ) {
        return
      }
      this.autoLoadArmed = false
      this.loadPages(this.section === 'post' && this.lotteryOnly ? 4 : 1)
    },
    restoreScroll() {
      if (!this.scrollRoot || !this.viewActive) {
        return
      }
      this.restoringScroll = true
      this.userScrollUntil = 0
      this.scrollRoot.scrollTop = this.scrollPositions[this.section] || 0
      this.lastScrollTop = this.scrollRoot.scrollTop
      this.$nextTick(() => {
        this.restoringScroll = false
      })
    },
    preservePostPosition() {
      const root = this.scrollRoot
      if (
        this.postAnchorFrame !== null ||
        !root ||
        !this.viewActive ||
        this.section !== 'post' ||
        root.scrollTop <= 0
      ) {
        return
      }
      const viewport = root.getBoundingClientRect()
      const readingTop = viewport.top + 72
      const cards = [...(this.postRuntime.nearbyCards.values() as Iterable<HTMLElement>)]
        .filter(element => element.isConnected)
        .slice(0, 48)
        .map(element => ({ element, rect: element.getBoundingClientRect() }))
        .filter(({ rect }) => rect.bottom > readingTop && rect.top < viewport.bottom)
        .sort((a, b) => Math.abs(a.rect.top - readingTop) - Math.abs(b.rect.top - readingTop))
      const anchors = cards.slice(0, 8)
      if (!anchors.length) {
        return
      }
      const { scrollTop } = root
      // Vue flushes the content change before the next frame. Do not override a user
      // scroll or the browser's own scroll anchoring when either already moved it.
      this.postAnchorFrame = window.requestAnimationFrame(() => {
        this.postAnchorFrame = null
        if (
          this.disposed ||
          !this.viewActive ||
          this.section !== 'post' ||
          Math.abs(root.scrollTop - scrollTop) > 1
        ) {
          return
        }
        // A newly recognized promotion can move into the collapsed group. Keep a
        // neighbouring card as the reading anchor if the original card disappeared.
        const anchor = anchors.find(
          ({ element }) => element.isConnected && element.getClientRects().length > 0,
        )
        if (!anchor) {
          return
        }
        const delta = anchor.element.getBoundingClientRect().top - anchor.rect.top
        if (Math.abs(delta) <= 1) {
          return
        }
        root.scrollTop += delta
        this.lastScrollTop = root.scrollTop
        this.scrollPositions.post = root.scrollTop
      })
    },
    switchSection(section: 'video' | 'post', focus = false) {
      if (section !== this.section) {
        if (this.scrollRoot) {
          this.scrollPositions[this.section] = this.scrollRoot.scrollTop
        }
        if (section === 'post') {
          this.postPanelMounted = true
        }
        this.section = section
        this.autoLoadArmed = false
        this.nearBottom = false
        this.trimPostReads()
        this.$nextTick(() => {
          this.restoreScroll()
          this.installObservers()
        })
      }
      if (focus) {
        this.$nextTick(() =>
          (this.$refs[`${section}Tab`] as HTMLButtonElement)?.focus({ preventScroll: true }),
        )
      }
    },
    onTabKeydown(event: KeyboardEvent) {
      const sections = {
        ArrowLeft: this.section === 'video' ? 'post' : 'video',
        ArrowRight: this.section === 'video' ? 'post' : 'video',
        Home: 'video',
        End: 'post',
      }
      const section = sections[event.key]
      if (section) {
        event.preventDefault()
        this.switchSection(section, true)
      }
    },
    queuePostDetail(detail: FollowingItem) {
      const runtime = this.postRuntime
      const pending = runtime.pendingDetails.get(detail.id)
      runtime.pendingDetails.set(detail.id, pending ? mergeFollowingItem(pending, detail) : detail)
      if (runtime.detailTimer === null) {
        runtime.detailTimer = window.setTimeout(this.flushPostDetails, 100)
      }
    },
    flushPostDetails() {
      const runtime = this.postRuntime
      window.clearTimeout(runtime.detailTimer)
      runtime.detailTimer = null
      if (!runtime.pendingDetails.size || this.disposed) {
        return
      }
      if ((getUID() || '') !== this.accountId) {
        // Account cookies can change during the 100 ms render batch.
        runtime.pendingDetails.clear()
        this.onFocus()
        return
      }
      const finish = startRuntimeWork('post-merge')
      this.preservePostPosition()
      this.items = runtime.index.update(this.items, runtime.pendingDetails.values(), true)
      finish(runtime.pendingDetails.size)
      runtime.pendingDetails.clear()
    },
    trimPostReads() {
      const runtime = this.postRuntime
      if (this.section === 'post' && this.lotteryOnly) {
        return
      }
      const keep = (id: string) =>
        runtime.explicit.has(id) || (this.section === 'post' && runtime.nearbyCards.has(id))
      if (this.postDetailQueue.some((id: string) => !keep(id))) {
        this.postDetailQueue = this.postDetailQueue.filter((id: string) => {
          if (keep(id)) {
            return true
          }
          delete this.postDetailStates[id]
          return false
        })
      }
      for (const [id, request] of runtime.reads) {
        if (!keep(id)) {
          runtime.reads.delete(id)
          delete this.postDetailStates[id]
          request.abort()
        }
      }
    },
    cancelPostBodies() {
      // A successful response is marked loaded before the 100 ms render batch flushes.
      // Keep that response when hiding this view, otherwise its loaded state prevents retry.
      if (!this.disposed && (getUID() || '') === this.accountId) {
        this.flushPostDetails()
      }
      window.clearTimeout(this.postRuntime.detailTimer)
      this.postRuntime.detailTimer = null
      this.postRuntime.pendingDetails.clear()
      this.detailsRequest?.abort()
      this.postRuntime.reads.clear()
      this.postRuntime.explicit.clear()
      this.detailsRequest = null
      this.postDetailQueue = []
      Object.keys(this.postDetailStates).forEach(id => {
        if (['queued', 'loading'].includes(this.postDetailStates[id])) {
          delete this.postDetailStates[id]
        }
      })
    },
    loadPostBodies(requestedItem?: FollowingItem, visibleIds?: string[]) {
      if (!this.viewActive || this.section !== 'post' || !this.accountId || this.disposed) {
        return
      }
      if (requestedItem) {
        this.postRuntime.explicit.add(requestedItem.id)
        this.detailsPaused = false
        this.detailFailureCount = 0
        this.detailPauseMessage = ''
      } else if (this.detailsPaused) {
        return
      }
      // A filtered-out post may reveal a lottery only in its full detail response.
      const priority = new Set(requestedItem ? [requestedItem.id] : visibleIds || [])
      const candidates =
        this.lotteryOnly && !requestedItem
          ? this.posts
          : Array.from(priority, id => this.postsById.get(id)).filter(Boolean)
      this.enqueuePostBodies(candidates, Boolean(requestedItem))
      if (priority.size) {
        this.postDetailQueue = [
          ...this.postDetailQueue.filter((id: string) => priority.has(id)),
          ...this.postDetailQueue.filter((id: string) => !priority.has(id)),
        ]
      }
      this.drainPostQueue()
    },
    enqueuePostBodies(candidates: FollowingItem[], force = false) {
      for (const item of candidates) {
        const state = this.postDetailStates[item.id]
        if (state === 'queued' || state === 'loading') {
          continue
        }
        if (!force) {
          if (state === 'loaded' || state === 'failed' || state === 'unavailable') {
            continue
          }
          if (
            item.postContentStatus === 'resolved' &&
            (!this.lotteryOnly || item.lotteryChecked || item.lottery)
          ) {
            // No mutation for already complete cards: observing them must stay a read-only path.
            continue
          }
        }
        this.postDetailStates[item.id] = 'queued'
        this.postDetailQueue.push(item.id)
      }
    },
    retryPostBodies() {
      if (this.detailsRequest) {
        return
      }
      this.detailsPaused = false
      this.detailFailureCount = 0
      this.detailPauseMessage = ''
      for (const item of this.posts as FollowingItem[]) {
        if (['failed', 'unavailable'].includes(this.postDetailStates[item.id])) {
          this.postRuntime.explicit.add(item.id)
          delete this.postDetailStates[item.id]
        }
      }
      this.loadPostBodies(
        undefined,
        this.posts.map((item: FollowingItem) => item.id),
      )
    },
    async drainPostQueue() {
      if (
        !this.viewActive ||
        this.disposed ||
        this.detailsPaused ||
        this.detailsRequest ||
        !this.postDetailQueue.length
      ) {
        return
      }
      const controller = new AbortController()
      const { accountId } = this
      this.detailsRequest = controller
      const worker = async () => {
        while (
          this.postDetailQueue.length &&
          !controller.signal.aborted &&
          this.viewActive &&
          !this.detailsPaused
        ) {
          const queueIndex =
            this.section === 'post'
              ? 0
              : this.postDetailQueue.findIndex((id: string) => this.postRuntime.explicit.has(id))
          if (queueIndex < 0) {
            return
          }
          const [itemId] = this.postDetailQueue.splice(queueIndex, 1)
          const item = this.postsById.get(itemId)
          if (!item) {
            delete this.postDetailStates[itemId]
            continue
          }
          this.postDetailStates[item.id] = 'loading'
          const runtime = this.postRuntime
          const read = new AbortController()
          runtime.reads.set(item.id, read)
          const abort = () => read.abort()
          controller.signal.addEventListener('abort', abort, { once: true })
          try {
            const detail = await fetchFollowingPostDetail(item, accountId, read.signal, partial => {
              if (
                !this.disposed &&
                !read.signal.aborted &&
                this.detailsRequest === controller &&
                this.accountId === accountId
              ) {
                this.queuePostDetail(partial)
              }
            })
            if (read.signal.aborted && !controller.signal.aborted) {
              continue
            }
            if (
              this.disposed ||
              read.signal.aborted ||
              this.detailsRequest !== controller ||
              this.accountId !== accountId
            ) {
              return
            }
            this.queuePostDetail(detail)
            this.detailFailureCount = 0
            this.postDetailStates[item.id] =
              detail.postContentStatus === 'unavailable' ? 'unavailable' : 'loaded'
          } catch (error) {
            if (!this.disposed && !read.signal.aborted && this.detailsRequest === controller) {
              this.preservePostPosition()
              this.postDetailStates[item.id] = 'failed'
              this.detailFailureCount++
              const stop =
                error instanceof FollowingApiError &&
                (error.kind === 'login' ||
                  error.kind === 'account-changed' ||
                  (error.kind === 'api' && error.code === undefined) ||
                  [-101, -111, -403, -412, -352, 401, 403, 412, 429].includes(error.code ?? 0))
              if (stop || this.detailFailureCount >= 3) {
                this.detailsPaused = true
                this.detailPauseMessage =
                  error instanceof Error ? error.message : '正文连续读取失败。'
                controller.abort()
              }
            }
          } finally {
            controller.signal.removeEventListener('abort', abort)
            if (runtime.reads.get(item.id) === read) {
              runtime.reads.delete(item.id)
              if (!read.signal.aborted || !this.detailsPaused) {
                runtime.explicit.delete(item.id)
              }
            }
          }
          // Limit request bursts while scrolling or checking a large set of hidden posts.
          if (!read.signal.aborted) {
            await new Promise<void>(resolve => {
              let timer: number
              const resume = () => {
                controller.signal.removeEventListener('abort', resume)
                window.clearTimeout(timer)
                resolve()
              }
              timer = window.setTimeout(resume, 500)
              controller.signal.addEventListener('abort', resume, { once: true })
            })
          }
        }
      }
      try {
        await Promise.all([worker(), worker()])
      } finally {
        if (this.detailsRequest === controller) {
          this.flushPostDetails()
          this.detailsRequest = null
          // A paused peer request remains queued and can be resumed explicitly.
          Object.keys(this.postDetailStates).forEach(id => {
            if (this.postDetailStates[id] === 'loading') {
              this.postDetailStates[id] = 'queued'
              if (!this.postDetailQueue.includes(id)) {
                this.postDetailQueue.unshift(id)
              }
            }
          })
          this.$nextTick(this.installObservers)
        }
      }
    },
    progressFor(item: FollowingItem) {
      return this.videoProgress.get(item.video.bvid)
    },
    unfinishedVideos(items: FollowingItem[]) {
      return uniqueVideos(items).filter(
        item => !this.progressFor(item)?.completed && !this.watchlaterAids.has(item.video.aid),
      )
    },
    startSelection() {
      if (!this.viewActive || !this.accountId || this.batchBusy) {
        return
      }
      this.switchSection('video')
      if (!this.selectionMode) {
        this.toggleSelectionMode()
      }
      this.$nextTick(() => {
        if (this.scrollRoot) {
          this.scrollRoot.scrollTop = 0
        }
      })
    },
    toggleSelectionMode() {
      this.selectionMode = !this.selectionMode
      this.selectedBvids = []
    },
    toggleSelected(item: FollowingItem) {
      if (!this.selectionMode || this.batchBusy || this.watchlaterAids.has(item.video.aid)) {
        return
      }
      this.selectedBvids = this.selectedIds.has(item.video.bvid)
        ? this.selectedBvids.filter(bvid => bvid !== item.video.bvid)
        : [...this.selectedBvids, item.video.bvid]
    },
    selectUnfinished() {
      this.selectedBvids = this.unfinishedVideos(this.visibleVideos).map(item => item.video.bvid)
    },
    watchlaterErrorFor(item: FollowingItem): string {
      const error = this.singleErrors[item.video.bvid]
      return error && this.watchlaterAids.has(item.video.aid) !== error.queued ? error.message : ''
    },
    cancelSingleRequests() {
      Object.values(this.singleRequests).forEach((controller: AbortController) =>
        controller.abort(),
      )
      this.singleRequests = {}
    },
    markWatchlaterChange(aid: number, queued: boolean) {
      this.recentWatchlaterChanges.set(aid, { queued, expiresAt: Date.now() + 30000 })
      if (this.watchlaterAids.has(aid) !== queued) {
        if (queued) {
          this.watchlaterAids.add(aid)
        } else {
          this.watchlaterAids.delete(aid)
        }
        if (this.watchlaterCount !== null) {
          this.watchlaterCount += queued ? 1 : -1
        }
      }
      this.scheduleWatchlaterSync()
    },
    scheduleWatchlaterSync() {
      window.clearTimeout(this.watchlaterRefreshTimer)
      this.lastWatchlaterSync = 0
      if (!this.viewActive || this.disposed) {
        return
      }
      this.watchlaterRefreshTimer = window.setTimeout(() => {
        this.watchlaterRefreshTimer = null
        if (!this.viewActive || this.disposed) {
          return
        }
        this.watchlaterRequest?.abort()
        this.watchlaterRequest = null
        this.watchlaterLoading = false
        this.syncWatchlater()
      }, 1200)
    },
    async setSingleWatchlater(item: FollowingItem, queued: boolean) {
      const { video } = item
      if (
        !video ||
        this.batchBusy ||
        this.singleRequests[video.bvid] ||
        this.watchlaterAids.has(video.aid) === queued ||
        !this.viewActive ||
        this.disposed
      ) {
        return
      }
      if (!this.accountId || (getUID() || '') !== this.accountId) {
        this.reload()
        return
      }
      const controller = new AbortController()
      const { accountId } = this
      this.singleRequests[video.bvid] = controller
      delete this.singleErrors[video.bvid]
      try {
        await setWatchlaterVideo(video.aid, queued, controller.signal, accountId)
        if (!this.disposed && !controller.signal.aborted && this.accountId === accountId) {
          this.markWatchlaterChange(video.aid, queued)
          if (queued && this.selectedIds.has(video.bvid)) {
            this.selectedBvids = this.selectedBvids.filter(bvid => bvid !== video.bvid)
          }
        }
      } catch (error) {
        if (!this.disposed && !controller.signal.aborted && this.accountId === accountId) {
          this.singleErrors[video.bvid] = {
            queued,
            message: error instanceof Error ? error.message : '操作失败，请重试。',
          }
        }
      } finally {
        if (this.singleRequests[video.bvid] === controller) {
          delete this.singleRequests[video.bvid]
        }
      }
    },
    submitSelected() {
      this.addToWatchlater(this.selectedVideos)
    },
    submitDay(items: FollowingItem[]) {
      this.addToWatchlater(this.unfinishedVideos(items))
    },
    async addToWatchlater(items: FollowingItem[]) {
      const videos = uniqueVideos(items)
      if (
        this.batchBusy ||
        this.singleBusy ||
        !videos.length ||
        !this.viewActive ||
        !this.accountId
      ) {
        return
      }
      if ((getUID() || '') !== this.accountId) {
        this.reload()
        return
      }
      const controller = new AbortController()
      const { accountId } = this
      this.batchRequest = controller
      this.batchBusy = true
      this.addingBvids = videos.map(item => item.video.bvid)
      this.batchMessage = `正在添加 ${videos.length} 个视频…`
      this.batchError = ''
      try {
        const result = await addWatchlaterBatch(
          videos.map(item => ({
            aid: item.video.aid,
            bvid: item.video.bvid,
            publishedAt: item.timestamp,
          })),
          {
            signal: controller.signal,
            recentChanges: this.recentWatchlaterChanges,
            onAdded: (aid: number) => {
              if (
                !this.disposed &&
                this.batchRequest === controller &&
                this.accountId === accountId
              ) {
                this.markWatchlaterChange(aid, true)
              }
            },
            onProgress: (completed, total) => {
              if (!this.disposed && this.batchRequest === controller) {
                this.batchMessage = `正在添加 ${completed} / ${total} 个视频…`
              }
            },
          },
        )
        if (this.disposed || this.batchRequest !== controller || accountId !== this.accountId) {
          return
        }
        const successful = new Set([...result.added, ...result.existing])
        successful.forEach(aid => this.watchlaterAids.add(aid))
        const completed = new Set(
          videos.filter(item => successful.has(item.video.aid)).map(item => item.video.bvid),
        )
        this.selectedBvids = this.selectedBvids.filter(bvid => !completed.has(bvid))
        this.batchMessage = `${result.cancelled ? '添加已停止。' : ''}已添加 ${
          result.added.length
        } 个，已在列表 ${result.existing.length} 个，失败 ${result.failed.length} 个。`
        this.batchError = result.failed[0]?.message || ''
        // Supersede a focus-triggered snapshot that could predate the batch writes.
        this.watchlaterRequest?.abort()
        this.watchlaterRequest = null
        this.watchlaterLoading = false
        this.lastWatchlaterSync = 0
        this.scheduleWatchlaterSync()
      } catch (error) {
        if (!this.disposed && this.batchRequest === controller) {
          this.batchMessage = '本次添加未完成。'
          this.batchError = error instanceof Error ? error.message : '请稍后重试。'
        }
      } finally {
        if (this.batchRequest === controller) {
          this.batchBusy = false
          this.batchRequest = null
          this.addingBvids = []
        }
      }
    },
    async syncWatchlater() {
      if (!this.viewActive || !this.accountId || this.watchlaterLoading || this.disposed) {
        return
      }
      if ((getUID() || '') !== this.accountId) {
        this.reload()
        return
      }
      const controller = new AbortController()
      const { accountId } = this
      this.watchlaterRequest = controller
      this.watchlaterLoading = true
      this.watchlaterError = ''
      try {
        const result = await fetchWatchlater(controller.signal, this.recentWatchlaterChanges)
        if (
          this.disposed ||
          this.watchlaterRequest !== controller ||
          accountId !== this.accountId
        ) {
          return
        }
        this.watchlaterCount = result.count
        this.watchlaterAids = new Set(result.aids)
        this.lastWatchlaterSync = Date.now()
      } catch (error) {
        if (this.watchlaterRequest === controller && !controller.signal.aborted) {
          this.watchlaterError =
            error instanceof Error ? error.message : '稍后再看数量暂时无法读取。'
        }
      } finally {
        if (this.watchlaterRequest === controller) {
          this.watchlaterLoading = false
          this.watchlaterRequest = null
        }
      }
    },
    onFocus() {
      if (!this.viewActive) {
        return
      }
      const accountId = getUID() || ''
      if (accountId !== this.accountId) {
        this.reload()
      } else {
        this.revision++
        if (this.started && Date.now() - this.lastWatchlaterSync > 30000) {
          this.syncWatchlater()
        }
      }
    },
    reload() {
      if (this.accountId && (getUID() || '') === this.accountId && this.items.length) {
        return this.refreshPages()
      }
      this.resetFeed()
      this.ensureStarted()
      this.$nextTick(this.restoreScroll)
      return undefined
    },
    async refreshPages() {
      if (!this.viewActive || this.disposed || this.loading || this.batchBusy) {
        return
      }
      const controller = new AbortController()
      const account = this.accountId
      const index = createFeedIndex(mergeFollowingItem)
      let items: readonly FollowingItem[] = []
      let offset = ''
      let hasMore = true
      let pages = 0
      this.request = controller
      this.loading = true
      this.error = ''
      this.retryRefresh = false
      try {
        // Stage the same initial window as ensureStarted. Do not invalidate live cards
        // or their selection and cursors if a later page in this window fails.
        while (pages < 4 && hasMore) {
          const result = await fetchFollowingPage(offset, controller.signal)
          if (
            this.request !== controller ||
            controller.signal.aborted ||
            this.disposed ||
            !this.viewActive
          ) {
            return
          }
          if (result.accountId !== account || (getUID() || '') !== account) {
            throw new FollowingApiError('登录账号已变化，请刷新动态。', 'account-changed')
          }
          items = index.update(items, result.items)
          hasMore = result.hasMore && result.offset !== offset
          offset = result.offset
          pages++
        }
        this.resetFeed()
        this.postRuntime.index = index
        this.items = items
        this.offset = offset
        this.hasMore = hasMore
        this.pagesLoaded = pages
        this.started = true
        this.syncHistory()
        this.syncWatchlater()
        this.$nextTick(() => {
          this.restoreScroll()
          this.installObservers()
        })
      } catch (error) {
        if (this.request !== controller || controller.signal.aborted || this.disposed) {
          return
        }
        if (
          (getUID() || '') !== account ||
          (error instanceof FollowingApiError && ['login', 'account-changed'].includes(error.kind))
        ) {
          this.resetFeed()
        } else {
          this.retryRefresh = true
        }
        this.error = error instanceof Error ? error.message : '读取关注内容失败，请重试。'
      } finally {
        if (this.request === controller) {
          this.request = null
          this.loading = false
        }
      }
    },
    resetFeed() {
      this.retryRefresh = false
      this.lotteryItem = null
      this.cancelSingleRequests()
      window.clearTimeout(this.watchlaterRefreshTimer)
      this.singleErrors = {}
      if ((getUID() || '') !== this.accountId) {
        this.recentWatchlaterChanges.clear()
      }
      this.cancelPostBodies()
      this.request?.abort()
      this.request = null
      this.loading = false
      this.historyRequest?.abort()
      this.historyRequest = null
      this.historyLoading = false
      this.historyError = ''
      window.clearTimeout(this.syncTimer)
      this.historySummary = ''
      this.lastSync = ''
      this.watchlaterRequest?.abort()
      this.watchlaterRequest = null
      this.watchlaterLoading = false
      this.batchRequest?.abort()
      this.batchRequest = null
      this.batchBusy = false
      this.addingBvids = []
      this.postDetailStates = {}
      selectFeedAccount(getUID() || '')
      this.postRuntime.remainingPages = 0
      this.postRuntime.resumeHistory = false
      this.disconnectFeedObservers()
      this.detailsPaused = false
      this.detailFailureCount = 0
      this.detailPauseMessage = ''
      this.items = []
      this.selectedBvids = []
      this.selectionMode = false
      this.suspectedOpen = false
      this.accountId = getUID() || ''
      this.offset = ''
      this.hasMore = true
      this.error = ''
      this.pagesLoaded = 0
      this.started = false
      this.autoLoadArmed = false
      this.nearBottom = false
      this.batchMessage = ''
      this.batchError = ''
      this.watchlaterCount = null
      this.watchlaterAids.clear()
      this.lastWatchlaterSync = 0
      this.watchlaterError = ''
      this.scrollPositions = { video: 0, post: 0 }
    },
    loadMore() {
      this.loadPages(this.section === 'post' && this.lotteryOnly ? 4 : 1)
    },
    retryPages() {
      if (this.retryRefresh) {
        this.reload()
        return
      }
      this.loadPages(
        this.section === 'post' && this.lotteryOnly ? 4 : Math.max(1, 4 - this.pagesLoaded),
      )
    },
    async loadPages(count = 1) {
      if (!this.viewActive || this.loading || !this.hasMore || !this.accountId || this.disposed) {
        return
      }
      const controller = new AbortController()
      this.request = controller
      this.postRuntime.remainingPages = count
      this.retryRefresh = false
      this.loading = true
      this.error = ''
      this.autoLoadArmed = false
      try {
        for (let page = 0; page < count && this.hasMore && this.viewActive; page++) {
          const trace = runtimeDiagnostics.isEnabled()
          const requestedAt = trace ? performance.now() : 0
          const result = await fetchFollowingPage(this.offset, controller.signal)
          if (this.disposed || this.request !== controller || controller.signal.aborted) {
            return
          }
          if (result.accountId !== this.accountId || (getUID() || '') !== this.accountId) {
            this.items = []
            throw new Error('登录账号已变化，请刷新动态。')
          }
          const receivedAt = trace ? performance.now() : 0
          const finishMerge = startRuntimeWork('feed-merge')
          this.items = this.postRuntime.index.update(this.items, result.items)
          finishMerge(this.items.length)
          this.hasMore = result.hasMore && result.offset !== this.offset
          this.offset = result.offset
          this.pagesLoaded++
          this.postRuntime.remainingPages--
          if (trace) {
            const updatedAt = performance.now()
            const pageNumber = this.pagesLoaded
            const itemCount = this.items.length
            this.$nextTick(() => {
              const flushWaitMs = Math.round(performance.now() - updatedAt)
              const updateMs = Math.round(updatedAt - receivedAt)
              if (
                !this.disposed &&
                !controller.signal.aborted &&
                (pageNumber <= 4 || updateMs >= 50 || flushWaitMs >= 100)
              ) {
                recordRuntimeDiagnostic('home-feed-page-flushed', {
                  page: pageNumber,
                  items: itemCount,
                  requestMs: Math.round(receivedAt - requestedAt),
                  updateMs,
                  flushWaitMs,
                })
              }
            })
          }
          this.$nextTick(this.installObservers)
        }
      } catch (error) {
        if (this.request === controller && !controller.signal.aborted) {
          this.error = error instanceof Error ? error.message : '读取关注内容失败，请重试。'
        }
      } finally {
        if (this.request === controller) {
          this.postRuntime.remainingPages = 0
          this.loading = false
          this.request = null
          this.$nextTick(this.installObservers)
        }
      }
    },
    async syncHistory(extended = false) {
      this.historyRequest?.abort()
      if (!this.viewActive || !this.accountId) {
        this.historyLoading = false
        this.historyError = ''
        return
      }
      const controller = new AbortController()
      this.historyRequest = controller
      this.postRuntime.extendedHistory = extended
      this.postRuntime.resumeHistory = false
      this.historyLoading = true
      this.historyError = ''
      try {
        const result = await getProgressStore().syncHistory(controller.signal, { extended })
        if (this.disposed || this.historyRequest !== controller) {
          return
        }
        this.revision++
        const covered = result.oldestAt
          ? `，已读取至 ${new Date(result.oldestAt).toLocaleString('zh-CN', {
              month: 'numeric',
              day: 'numeric',
              hour: '2-digit',
              minute: '2-digit',
            })}`
          : ''
        let end = '。更早记录可点击“同步观看记录”补充。'
        if (result.retentionLimited) {
          end = '。已达到本地 1000 个视频保留上限，更早记录请打开“观看历史”。'
        } else if (result.reachedEnd) {
          end = '。已到接口返回的历史末尾。'
        } else if (result.reachedWindow) {
          end = '。已覆盖最近 7 天的可用历史。'
        } else if (result.limited) {
          end = '。本次达到读取上限，可再次同步继续补充。'
        }
        window.clearTimeout(this.syncTimer)
        this.lastSync = `本次同步 ${result.importedRecords} 个视频${covered}${end}`
        this.historySummary = this.lastSync
        this.syncTimer = window.setTimeout(() => {
          this.historySummary = ''
        }, 3500)
      } catch (error) {
        if (this.historyRequest === controller && !controller.signal.aborted) {
          this.historyError =
            error instanceof Error ? error.message : '观看历史同步失败，已保存的本地记录仍可使用。'
        }
      } finally {
        if (this.historyRequest === controller) {
          this.historyLoading = false
          this.historyRequest = null
        }
      }
    },
  },
}
</script>
