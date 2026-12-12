<template>
  <div class="single-video-info download-video-config-section">
    <img v-if="imageUrl" class="shadow" :src="imageUrl" />
    <img v-if="imageUrl" :src="imageUrl" />
    <button v-else-if="failed" type="button" @click="loadCover">重新加载封面</button>
  </div>
</template>
<script setup lang="ts">
import { ref, onBeforeUnmount, onMounted } from 'vue'
import { getVideoCoverUrlByAid } from '@/components/video/video-cover'
import { videoChange } from '@/core/observer'

const imageUrl = ref('')
const failed = ref(false)
const controller = new AbortController()
let generation = 0
const loadCover = async () => {
  const current = ++generation
  const { aid } = unsafeWindow
  imageUrl.value = ''
  failed.value = false
  try {
    const url = await getVideoCoverUrlByAid(aid)
    if (current === generation && aid === unsafeWindow.aid) {
      imageUrl.value = url
    }
  } catch {
    if (current === generation && aid === unsafeWindow.aid) {
      failed.value = true
    }
  }
}
onMounted(() => {
  videoChange(loadCover, { signal: controller.signal })
})
onBeforeUnmount(() => {
  generation++
  controller.abort()
})
</script>
<style lang="scss">
.single-video-info.download-video-config-section {
  position: relative;
  height: 125px;
  display: flex;
  align-items: center;
  justify-content: center;
  img {
    height: 125px;
    object-fit: contain;
    border-radius: 8px;
    &.shadow {
      position: absolute;
      filter: blur(8px) brightness(0.8);
      transform: scaleY(0.95) translateY(4px);
      z-index: -1;
      opacity: 0.3;
    }
  }
}
</style>
