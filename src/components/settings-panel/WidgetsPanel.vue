<template>
  <section
    class="widgets-panel"
    :aria-busy="loading && widgets.length === 0"
    @keydown.esc.capture="closeLocalPopup"
  >
    <header class="widgets-panel-header">
      <div class="widgets-panel-mark" aria-hidden="true">
        <ClearActionIcon name="widgets" :size="24" />
      </div>
      <div class="widgets-panel-heading">
        <h2 id="bilibili-clear-widgets-title">页面功能</h2>
      </div>
      <button
        type="button"
        class="widgets-panel-close"
        title="关闭功能窗口（Esc）"
        aria-label="关闭功能窗口"
        @click="$emit('close')"
      >
        <ClearActionIcon name="close" :size="20" />
      </button>
    </header>

    <div class="widgets-panel-body">
      <div v-if="loading && widgets.length === 0" class="widgets-panel-state" role="status">
        <ClearActionIcon name="widgets" :size="30" />
        <p>正在整理本页功能…</p>
      </div>
      <div v-else-if="loading" class="widgets-panel-progress" role="status">
        正在加载其余 {{ pendingWidgets }} 项功能，已显示的功能可以直接使用。
      </div>
      <div
        v-if="failedWidgets > 0 || registrationFailed"
        class="widgets-panel-notice"
        role="status"
      >
        <span>{{
          registrationFailed
            ? '部分功能入口注册失败，请刷新页面后重试。'
            : '部分功能加载超时或失败。'
        }}</span>
        <button
          v-if="failedWidgets > 0"
          type="button"
          class="widgets-panel-text-action"
          @click="retryFailed"
        >
          重试
        </button>
      </div>
      <div
        v-if="!home && !loading && widgets.length === 0"
        class="widgets-panel-state"
        role="status"
      >
        <ClearActionIcon name="widgets" :size="30" />
        <h3>
          {{
            failedWidgets > 0 || registrationFailed ? '暂时未能加载功能' : '当前页面暂无可用操作'
          }}
        </h3>
        <p>到视频、动态或直播页面查看相应功能，也可在设置中开启需要的功能。</p>
      </div>
      <div
        v-show="home || widgets.length > 0"
        ref="widgetItems"
        class="widget-items"
        :class="{ 'widget-items-many': renderedTileCount >= 6 }"
      >
        <template v-if="home">
          <DefaultWidget
            class="widget-item"
            name="同步观看记录"
            icon="mdi-history"
            :disabled="!home.accountId || home.historyLoading"
            @click="runHomeAction('sync')"
          />
          <DefaultWidget
            class="widget-item"
            name="批量添加稍后再看"
            icon="mdi-playlist-plus"
            :disabled="!home.accountId || home.batchBusy"
            @click="runHomeAction('select')"
          />
          <DefaultWidget
            class="widget-item"
            name="切换到原版精简"
            icon="mdi-home-outline"
            @click="runHomeAction('native')"
          />
        </template>
        <WidgetBoundary v-for="w of widgets" :key="w.name">
          <component :is="w.component" class="widget-item" :options="w.options" />
        </WidgetBoundary>
      </div>
    </div>

    <footer class="widgets-panel-footer">
      <span>{{ home ? '关注首页' : 'Bilibili Clear' }}</span>
      <button type="button" class="widgets-panel-settings" @click="$emit('settings')">
        <ClearActionIcon name="settings" :size="18" />
        打开设置
      </button>
    </footer>
  </section>
</template>

<script lang="ts">
import { markRaw } from 'vue'
import WidgetBoundary from './WidgetBoundary.vue'
import { Widget } from '@/components/widget'
import { childListSubtree } from '@/core/observer'
import { getComponentSettings } from '@/core/settings'
import { feedTools } from './page-tools'
import DefaultWidget from '@/ui/DefaultWidget.vue'
import ClearActionIcon from '@/ui/clear/ClearActionIcon.vue'
import { getPopupOwner } from '@/ui/popup-owner'

const conditionTimeout = 8000
interface WidgetCheck {
  widget: Widget
  state: 'pending' | 'available' | 'hidden' | 'failed'
  cancel: () => void
}

const widgetFilter = async (widget: Widget) => {
  return widget.condition ? (await widget.condition()) === true : true
}

export default Vue.extend({
  components: { ClearActionIcon, WidgetBoundary, DefaultWidget },
  props: {
    registrationFailed: Boolean,
    allWidgets: { type: Array, required: true },
    active: {
      type: Boolean,
      default: true,
    },
  },
  data() {
    return {
      widgets: [] as Widget[],
      pendingWidgets: 0,
      failedWidgets: 0,
      renderedTileCount: 0,
      tileObserver: null as MutationObserver | null,
      // A completed request must compare equal to the exact token that started it.
      checks: markRaw(new Map<string, WidgetCheck>()),
      refreshQueued: false,
      disposed: false,
    }
  },
  computed: {
    home() {
      return feedTools.value?.active ? feedTools.value : null
    },
    loading(): boolean {
      return this.pendingWidgets > 0
    },
  },
  watch: {
    allWidgets: {
      deep: 1,
      handler() {
        this.queueRefresh()
      },
    },
    active(value: boolean) {
      if (value) {
        this.queueRefresh()
      } else {
        this.cancelChecks()
      }
    },
  },
  created() {
    this.queueRefresh()
  },
  mounted() {
    const grid = this.$refs.widgetItems as HTMLElement
    const [observer] = childListSubtree(grid, () => this.updateTileCount())
    this.tileObserver = observer
  },
  beforeUnmount() {
    this.disposed = true
    this.tileObserver?.disconnect()
    this.cancelChecks()
  },
  methods: {
    updateTileCount() {
      const grid = this.$refs.widgetItems as HTMLElement
      // One provider can render several entry buttons. Count the flattened grid,
      // excluding its local popups, so six actions get the same three-column layout.
      const countTiles = (element: Element): number =>
        Array.from(element.children).reduce((count, child) => {
          if (child.classList.contains('be-popup')) {
            return count
          }
          return count + (child.classList.contains('multiple-widgets') ? countTiles(child) : 1)
        }, 0)
      this.renderedTileCount = countTiles(grid)
    },
    closeLocalPopup(event: KeyboardEvent) {
      if (event.isComposing || event.defaultPrevented || !(event.target instanceof Element)) {
        return
      }
      const element = event.target.closest('.be-popup.open') as HTMLElement | null
      if (!element || !this.$el.contains(element)) {
        return
      }
      const popup = getPopupOwner(element)
      if (!popup) {
        return
      }
      const { trigger } = popup
      event.preventDefault()
      event.stopPropagation()
      popup.$emit('popup-change', false)
      this.$nextTick(() => {
        if (trigger instanceof HTMLElement && trigger.isConnected) {
          trigger.focus({ preventScroll: true })
        }
      })
    },
    queueRefresh() {
      if (!this.active || this.disposed || this.refreshQueued) {
        return
      }
      this.refreshQueued = true
      this.$nextTick(() => {
        this.refreshQueued = false
        if (this.active && !this.disposed) {
          this.refreshWidgets()
        }
      })
    },
    runHomeAction(action: 'sync' | 'select' | 'native') {
      const { home } = this
      if (!home) {
        return
      }
      this.$emit('close')
      if (action === 'sync' && home.accountId && !home.historyLoading) {
        home.syncHistory(true)
      } else if (action === 'select') {
        home.startSelection()
      } else if (action === 'native') {
        getComponentSettings('clearHome').options.mode = '原版精简'
      }
    },
    cancelChecks() {
      this.checks.forEach(check => check.cancel())
      this.checks.clear()
      this.pendingWidgets = 0
    },
    publishResults() {
      const snapshot = lodash.uniqBy(this.allWidgets as Widget[], widget => widget.name)
      const current = snapshot
        .map(widget => this.checks.get(widget.name))
        .filter(check => check !== undefined)
      // Updating this keyed list keeps existing widget components mounted during partial retries.
      this.widgets = markRaw(
        current.filter(check => check.state === 'available').map(check => check.widget),
      )
      this.pendingWidgets = current.filter(check => check.state === 'pending').length
      this.failedWidgets = current.filter(check => check.state === 'failed').length
    },
    startCheck(widget: Widget) {
      const check: WidgetCheck = {
        widget,
        state: 'pending',
        cancel: () => undefined,
      }
      let settled = false
      let timer: ReturnType<typeof setTimeout>
      const isCurrent = () =>
        !this.disposed && this.active && this.checks.get(widget.name) === check
      const settle = (state: WidgetCheck['state'], error?: unknown) => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timer)
        if (!isCurrent()) {
          return
        }
        check.state = state
        if (error !== undefined) {
          console.warn(`[Bilibili Clear] 功能入口加载失败: ${widget.name}`, error)
        }
        this.publishResults()
      }
      timer = setTimeout(
        () => settle('failed', new Error('等待功能可用条件超时，可稍后重试。')),
        conditionTimeout,
      )
      check.cancel = () => {
        settled = true
        clearTimeout(timer)
      }
      this.checks.set(widget.name, check)
      // Conditions do not expose cancellation. Ignore their late result after timeout/close,
      // while attaching both handlers so late rejections do not become unhandled.
      Promise.resolve()
        .then(() => (isCurrent() && !settled ? widgetFilter(widget) : false))
        .then(
          available => settle(available ? 'available' : 'hidden'),
          error => settle('failed', error),
        )
    },
    refreshWidgets() {
      const snapshot = lodash.uniqBy(this.allWidgets as Widget[], widget => widget.name)
      const currentByName = new Map(snapshot.map(widget => [widget.name, widget]))
      // Registry additions only start new checks; they cannot restart another check's deadline.
      this.checks.forEach((check, name) => {
        if (currentByName.get(name) !== check.widget) {
          check.cancel()
          this.checks.delete(name)
        }
      })
      snapshot.forEach(widget => {
        if (!this.checks.has(widget.name)) {
          this.startCheck(widget)
        }
      })
      this.publishResults()
    },
    retryFailed() {
      if (!this.active || this.disposed) {
        return
      }
      this.checks.forEach((check, name) => {
        if (check.state === 'failed') {
          check.cancel()
          this.checks.delete(name)
        }
      })
      this.queueRefresh()
    },
  },
})
</script>

<style lang="scss">
@import 'common';

.widgets-panel {
  --widgets-surface: #fff;
  --widgets-field: #f4f7f9;
  --widgets-line: #dfe7ec;
  --widgets-ink: #243442;
  --widgets-muted: #6b7a86;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  min-height: 280px;
  max-height: var(--panel-height, calc(100vh - 64px));
  overflow: hidden;
  background: var(--widgets-surface);
  color: var(--widgets-ink);
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  font-size: 14px;
  line-height: 1.5;

  body.dark & {
    --widgets-surface: var(--be-color-panel-bg, #222);
    --widgets-field: var(--be-color-card-bg, #2b2d31);
    --widgets-line: #ffffff1f;
    --widgets-ink: var(--be-color-text-title, #eee);
    --widgets-muted: #a1acb8;
  }

  &-header {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-shrink: 0;
    padding: 24px 28px 20px;
    border-bottom: 1px solid var(--widgets-line);
  }

  &-mark {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 42px;
    height: 42px;
    border: 1px solid var(--widgets-line);
    border-radius: 12px;
    color: var(--theme-color, #009bc9);
  }

  &-heading {
    flex: 1;
    min-width: 0;

    h2 {
      margin: 0;
      color: inherit;
      font-size: 22px;
      font-weight: 600;
      line-height: 1.4;
    }

    p {
      margin: 3px 0 0;
      color: var(--widgets-muted);
      font-size: 13px;
    }
  }

  &-close,
  &-settings,
  &-text-action {
    appearance: none;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;

    &:focus-visible {
      outline: 2px solid var(--theme-color, #00a0d8);
      outline-offset: 3px;
    }
  }

  &-close {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 0 0 36px;
    height: 36px;
    padding: 0;
    border-radius: 9px;
    color: var(--widgets-muted);

    &:hover {
      background: var(--widgets-field);
      color: var(--widgets-ink);
    }
  }

  &-body {
    min-height: 0;
    padding: 24px 28px;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    scrollbar-color: #93a5b14d transparent;
  }

  &-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    min-height: 150px;
    padding: 20px;
    box-sizing: border-box;
    text-align: center;
    color: var(--widgets-muted);

    h3 {
      margin: 16px 0 0;
      color: var(--widgets-ink);
      font-size: 16px;
      font-weight: 600;
    }

    p {
      max-width: 320px;
      margin: 10px 0 0;
      font-size: 13px;
      line-height: 1.7;
    }
  }

  &-notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    margin-bottom: 16px;
    border-radius: 8px;
    background: var(--widgets-field);
    color: var(--widgets-muted);
    font-size: 13px;
  }

  &-progress {
    margin: 0 0 14px;
    color: var(--widgets-muted);
    font-size: 12px;
    line-height: 1.7;
  }

  &-text-action {
    flex-shrink: 0;
    padding: 4px;
    color: var(--theme-color, #00a0d8);
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .widget-items {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
    gap: 12px;

    > .widget-item,
    > .multiple-widgets > :not(.be-popup) {
      box-sizing: border-box;
      width: 100%;
      min-width: 0;
      max-width: 100%;
      margin: 0;
      font-size: 14px;
    }

    > .multiple-widgets,
    > .multiple-widgets > .multiple-widgets {
      display: contents;
    }

    // Style only the entry controls, never buttons inside their option popups.
    > .widget-item.be-button,
    > .multiple-widgets > .be-button,
    > .multiple-widgets > .multiple-widgets > .be-button,
    > .switch-options > .be-button,
    > .option-widget-layout > .be-button,
    > .multiple-widgets > .switch-options > .be-button,
    > .multiple-widgets > .option-widget-layout > .be-button {
      box-sizing: border-box;
      width: 100%;
      height: 80px;
      min-height: 80px;
      margin: 0;
      padding: 14px 16px;
      border-radius: 10px;
      font-size: 14px;
      text-align: left;
      color: var(--widgets-ink);
      box-shadow: 0 0 0 1px var(--widgets-line);

      > .content-container {
        justify-content: flex-start;
        min-width: 0;
        white-space: normal;
        overflow-wrap: anywhere;
        line-height: 1.5;
      }

      .widget-icon,
      .switch-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        flex: 0 0 24px;
        width: 24px;
        height: 24px;
        margin-right: 10px;
        color: var(--theme-color, #009bc9);
        opacity: 1;
        transform: none;
      }

      .widget-name {
        min-width: 0;
        white-space: normal;
        overflow-wrap: anywhere;
      }

      &:focus-visible {
        box-shadow: 0 0 0 2px var(--theme-color, #00a0d8);
      }
    }

    > .option-widget-layout,
    > .multiple-widgets > .option-widget-layout {
      display: flex;
      flex-direction: column-reverse;
    }

    // Expand local options inside the window instead of beyond the scroll viewport.
    > .switch-options > .switch-options-popup,
    > .option-widget-layout > .option-widget-popup,
    > .multiple-widgets > .switch-options > .switch-options-popup,
    > .multiple-widgets > .option-widget-layout > .option-widget-popup {
      position: static;
      inset: auto;
      display: none;
      width: 100%;
      min-width: 0;
      max-height: none;
      margin: 10px 0 0;
      padding: 12px;
      box-sizing: border-box;
      transform: none;
      transition: none;
      box-shadow: none;
      border: 1px solid var(--widgets-line);
      border-radius: 10px;
      background: var(--widgets-field);
      color: var(--widgets-ink);
      white-space: normal;
      overflow: visible;
      grid-template-columns: minmax(0, 1fr);
      gap: 6px 12px;

      &.open {
        display: grid;
        transform: none;
      }
    }
  }

  &-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-shrink: 0;
    padding: 16px 28px;
    border-top: 1px solid var(--widgets-line);
    color: var(--widgets-muted);
    font-size: 12px;
  }

  &-settings {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
    padding: 6px 0;
    color: var(--widgets-ink);
    font-size: 13px;
    font-weight: 500;

    &:hover {
      color: var(--theme-color, #00a0d8);
    }
  }

  @media (min-width: 900px) {
    .widget-items-many {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  @media (max-width: 540px) {
    &-header {
      gap: 10px;
      padding: 20px;
    }

    &-body {
      padding: 20px;
    }

    &-footer {
      padding: 14px 20px;
    }

    .widget-items {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .widget-items .be-button,
    .widget-items .be-button * {
      transition: none;
    }
  }
}
</style>
