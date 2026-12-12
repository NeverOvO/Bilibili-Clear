<template>
  <div
    ref="host"
    class="clear-feed-block"
    :style="height ? { height: height + 'px' } : undefined"
    :tabindex="height ? 0 : undefined"
    :aria-label="height ? '显示此处的动态' : undefined"
    @focus="restore"
    @focusout="onFocusOut"
  >
    <slot v-if="hasBeenVisible && !height" />
  </div>
</template>

<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { captureFeedAnchor, invalidateFeedBlock, observeFeedBlock } from './feed-window'

defineOptions({ compatConfig: { MODE: 3 } })
const props = defineProps<{ active: boolean; pinned?: boolean; items: readonly unknown[] }>()
const emit = defineEmits<{ (event: 'change'): void }>()
const host = ref<HTMLElement>()
const height = ref(0)
// Loading older pages on the other tab must not create hidden cards for the first time.
const hasBeenVisible = ref(props.active)
let outside = false
let measuredWidth = 0

const restore = () => {
  if (height.value) {
    const adjust = captureFeedAnchor(host.value)
    height.value = 0
    if (adjust) {
      nextTick(adjust)
    }
    emit('change')
  }
}

const release = () => {
  const element = host.value
  if (
    !outside ||
    !props.active ||
    props.pinned ||
    height.value ||
    !element?.isConnected ||
    element.contains(document.activeElement)
  ) {
    return
  }
  // Use the current laid-out height, never an estimate from a different column count.
  const measured = element.getBoundingClientRect()
  if (measured.height > 0) {
    measuredWidth = measured.width
    height.value = measured.height
    emit('change')
  }
}

const remeasure = (width: number) => {
  if (!height.value || Math.abs(width - measuredWidth) < 1 || !props.active) {
    return false
  }
  restore()
  nextTick(release)
  return true
}
watch(
  () => props.items,
  (items, previous) => {
    if (
      height.value &&
      (items.length !== previous.length || items.some((item, index) => item !== previous[index]))
    ) {
      measuredWidth = -1
      if (props.active) {
        invalidateFeedBlock(host.value)
      }
    }
  },
  { flush: 'post' },
)

const onFocusOut = () => {
  if (outside) {
    queueMicrotask(release)
  }
}

onMounted(() => {
  watch(
    () => props.active,
    (active, _, onCleanup) => {
      outside = false
      if (!active) {
        return
      }
      hasBeenVisible.value = true
      const unsubscribe = observeFeedBlock(
        host.value,
        entry => {
          outside = !entry.isIntersecting
          if (outside) {
            release()
          } else {
            restore()
          }
        },
        remeasure,
      )
      if (height.value && measuredWidth === -1) {
        invalidateFeedBlock(host.value)
      }
      if (!unsubscribe) {
        restore()
      } else {
        onCleanup(unsubscribe)
      }
    },
    { immediate: true, flush: 'post' },
  )
})
watch(
  () => props.pinned,
  pinned => {
    if (!pinned) {
      release()
    }
  },
)
</script>
