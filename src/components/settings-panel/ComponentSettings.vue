<template>
  <div class="component-settings" :class="{ selected }">
    <component
      :is="hasDetail ? 'button' : 'div'"
      :type="hasDetail ? 'button' : undefined"
      class="component-settings-select"
      :aria-label="hasDetail ? componentData.displayName + '，查看设置' : undefined"
      @click="hasDetail && $emit('select', componentData)"
    >
      <span class="component-settings-copy">
        <span class="display-name">{{ componentData.displayName }}</span>
        <span v-if="hint" class="component-settings-meta">{{ hint }}</span>
      </span>
      <VIcon
        v-if="hasDetail"
        icon="mdi-chevron-right"
        class="details-arrow"
        :size="16"
        aria-hidden="true"
      />
    </component>
    <select
      v-if="componentData.name === 'clearHome'"
      v-model="settings.options.mode"
      class="clear-default-mode"
      aria-label="默认首页"
      :disabled="!settings.enabled"
    >
      <option
        v-for="mode of Object.values(componentData.options.mode.dropdownEnum)"
        :key="mode"
        :value="mode"
      >
        {{ mode }}
      </option>
    </select>
    <div v-if="componentData.configurable !== false" class="component-settings-toggle" @click.stop>
      <SwitchBox
        v-model="settings.enabled"
        :aria-label="`${componentData.displayName}，${settings.enabled ? '已启用' : '已关闭'}`"
      />
    </div>
  </div>
</template>

<script lang="ts">
import { getComponentSettings, getGeneralSettings, isUserComponent } from '@/core/settings'
import SwitchBox from '@/ui/SwitchBox.vue'
import VIcon from '@/ui/icon/VIcon.vue'
import { featureHints } from './categories'
import { OptionsMetadata } from '../component'

export default Vue.extend({
  components: { SwitchBox, VIcon },
  props: {
    componentData: {
      type: Object,
      required: true,
    },
    selected: {
      type: Boolean,
      default: false,
    },
  },
  data() {
    return {
      settings: getComponentSettings(this.componentData),
    }
  },
  computed: {
    hint() {
      return featureHints[this.componentData.name]
    },
    hasDetail() {
      return (
        isUserComponent(this.componentData) ||
        getGeneralSettings().devMode ||
        this.componentData.configurable === false ||
        this.componentData.extraOptions ||
        (this.componentData.name !== 'clearHome' && this.optionsCount > 0)
      )
    },
    optionsCount() {
      return Object.values((this.componentData.options ?? {}) as OptionsMetadata).filter(
        option => !option.hidden,
      ).length
    },
  },
})
</script>

<style lang="scss">
.settings-panel .component-settings {
  display: flex;
  align-items: stretch;
  width: 100%;
  min-height: 62px;
  position: relative;
  box-sizing: border-box;
  color: var(--clear-panel-ink, #20303d);
  border-bottom: 1px solid var(--clear-panel-border, #e2e9ee);
  transition: background-color 0.16s ease-out;

  .component-settings-select {
    display: flex;
    align-items: center;
    gap: 10px;
    flex: 1;
    min-width: 0;
    padding: 12px 12px 12px 16px;
    border: 0;
    margin: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: default;
    &[type='button'] {
      cursor: pointer;
    }

    &:focus-visible {
      outline: 2px solid var(--theme-color);
      outline-offset: -3px;
      border-radius: 5px;
    }
  }
  .clear-default-mode {
    align-self: center;
    font: inherit;
    font-size: 13px;
    color: inherit;
    border: 1px solid var(--clear-panel-border);
    border-radius: 8px;
    padding: 6px 8px;
    background: var(--clear-panel-bg);
  }
  @media (max-width: 550px) {
    flex-wrap: wrap;
    .component-settings-select {
      flex-basis: 65%;
    }
    .clear-default-mode {
      order: 3;
      margin: 0 0 10px 12px;
    }
  }
  .component-settings-copy {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    flex: 1;
  }
  .display-name {
    font-size: 14px;
    font-weight: 500;
    line-height: 20px;
    overflow-wrap: anywhere;
  }
  .component-settings-meta {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 11px;
    line-height: 16px;
    color: var(--clear-panel-muted, #6b7a86);
  }
  .details-arrow {
    flex-shrink: 0;
    color: var(--clear-panel-muted, #6b7a86);
  }
  .component-settings-toggle {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    width: 54px;
    .be-switch-box {
      margin: 0;
      padding: 9px 0;
      &:focus-visible {
        outline: 2px solid var(--theme-color) !important;
        outline-offset: 4px;
        border-radius: 5px;
      }
    }
  }
  &:hover {
    background-color: var(--clear-panel-soft, #f3f7f9);
  }
  &.selected {
    background-color: var(--theme-color-10, #eef8fc);
    box-shadow: inset 3px 0 0 var(--theme-color);
    .display-name {
      color: var(--theme-color);
    }
  }
  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
}
</style>
