<template>
  <details
    ref="root"
    class="clear-home-menu"
    @keydown.esc.stop.prevent="close(true)"
    @focusout="leave"
  >
    <summary :aria-label="label" :title="label"><slot name="trigger" /></summary>
    <div class="clear-menu-items" @click="activate"><slot /></div>
  </details>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'

defineOptions({ compatConfig: { MODE: 3 } })
defineProps<{ label: string }>()
const root = ref<HTMLDetailsElement>()
const close = (focus = false) => {
  if (root.value?.open) {
    root.value.open = false
    if (focus) {
      root.value.querySelector('summary')?.focus({ preventScroll: true })
    }
  }
}
const leave = (event: FocusEvent) => {
  if (event.relatedTarget && !root.value?.contains(event.relatedTarget as Node)) {
    close()
  }
}
const outside = (event: Event) => {
  if (!root.value?.contains(event.target as Node)) {
    close()
  }
}
const activate = (event: MouseEvent) => {
  if ((event.target as Element).closest('a, button:not(:disabled)')) {
    close(true)
  }
}
onMounted(() => document.addEventListener('pointerdown', outside, true))
onBeforeUnmount(() => document.removeEventListener('pointerdown', outside, true))
</script>
