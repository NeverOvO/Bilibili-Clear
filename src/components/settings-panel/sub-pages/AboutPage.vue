<template>
  <div class="be-about-page">
    <div class="be-about-page-header">
      <VIcon icon="mdi-information-outline" />
      <div class="title-text">关于</div>
    </div>
    <div class="be-about-page-content">
      <div class="script-meta-info">
        <ClearBrandIcon />
        <div class="meta-info-name">
          {{ meta.name }}
        </div>
        <div class="meta-info-version">v{{ meta.version }}</div>
        <div class="meta-info-description">
          {{ meta.description }}
        </div>
        <!-- <div class="meta-info-commit">
          Commit Hash: {{ meta.compilationInfo.commitHash.substring(0, 8) }}
        </div> -->
      </div>
      <div v-if="feedbackSupported" class="script-links">
        <a
          target="_blank"
          href="https://github.com/NeverOvO/Bilibili-Clear"
          class="homepage script-link"
        >
          <VButton>
            <VIcon icon="mdi-home-outline" :size="20" />
            GitHub 项目
          </VButton>
        </a>
        <VButton class="feedback script-link" @click="openFeedback">
          <VIcon icon="mdi-message-text-outline" :size="18" />
          反馈
        </VButton>
        <a
          target="_blank"
          href="https://github.com/NeverOvO/Bilibili-Clear/releases"
          class="releases script-link"
        >
          <VButton>
            <VIcon icon="mdi-update" :size="20" />
            更新日志
          </VButton>
        </a>
      </div>
      <div class="about-page-actions">
        <VButton
          v-for="action of aboutPageActions"
          :key="action.name"
          :disabled="action.disabled"
          class="about-page-action"
          @click="runAction(action, $event)"
        >
          <VIcon :icon="action.icon" :size="action.iconSize || 20" />
          {{ action.displayName }}
        </VButton>
      </div>
      <div class="tip">由 NeverOvO 维护 · 基于 Bilibili Evolved 开发</div>
    </div>
  </div>
</template>

<script lang="ts">
import { meta } from '@/core/meta'
import { formatDateTime } from '@/core/utils/formatters'
import { VButton, VIcon } from '@/ui'
import ClearBrandIcon from '@/ui/clear/ClearBrandIcon.vue'
import { AboutPageAction, aboutPageActions } from './about-page'
import { openFeedback } from './feedback'

const feedbackSupported = (() => {
  const namespace = GM_info.scriptMetaStr.match(/@namespace\s*(.+)/)
  if (!namespace || !namespace[1]) {
    return true
  }
  if (namespace[1].includes('greasyfork')) {
    return false
  }
  return true
})()

export default Vue.extend({
  components: {
    ClearBrandIcon,
    VButton,
    VIcon,
  },
  data() {
    return {
      meta,
      aboutPageActions,
      feedbackSupported,
    }
  },
  methods: {
    formatDateTime,
    openFeedback,
    async runAction(action: AboutPageAction, event: MouseEvent) {
      action.disabled = true
      try {
        await action.run(event)
      } finally {
        action.disabled = false
      }
    },
  },
})
</script>

<style lang="scss">
@import 'common';

.be-about-page {
  flex: 1;
  &-header {
    @include h-center(6px);
    margin-bottom: 12px;
    .title-text {
      font-size: 16px;
      @include semi-bold();
      flex: 1 0 auto;
    }
  }
  &-content {
    @include v-stretch(24px);
    .script-meta-info {
      @include v-center(8px);
      text-align: center;
      padding: 0 24px;
      > .clear-brand-icon {
        width: 64px;
        height: 64px;
      }
      .meta-info {
        &-name {
          font-weight: 500;
          font-size: 22px;
        }
        &-version {
          font-size: 14px;
          color: var(--theme-color);
        }
        &-description {
          opacity: 0.5;
        }
      }
    }
    .script-links {
      .script-link {
        @include h-stretch();
        text-decoration: none;
        .be-button {
          flex: 1;
        }
      }
    }
    .script-links,
    .about-page-actions {
      @include h-stretch(8px);
      flex-wrap: wrap;
      .script-link,
      .about-page-action {
        flex: 1 0 auto;
        .be-icon {
          margin-right: 6px;
        }
      }
    }
  }
  .tip {
    text-align: center;
    margin-top: -12px;
    opacity: 0.5;
  }
}
</style>
