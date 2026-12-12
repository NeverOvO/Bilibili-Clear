<template>
  <button
    v-if="failed"
    type="button"
    class="widget-item widgets-panel-text-action"
    @click="failed = false"
  >
    功能加载异常，点击重试
  </button>
  <slot v-else />
</template>

<script lang="ts">
import { recordRuntimeDiagnostic } from '@/core/performance/runtime-diagnostics'

export default {
  compatConfig: { MODE: 3 },
  data: () => ({ failed: false }),
  errorCaptured() {
    this.failed = true
    recordRuntimeDiagnostic('component-failed', { phase: 'widget' }, true)
    return false
  },
}
</script>
