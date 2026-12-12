<template>
  <DefaultWidget
    :disabled="loading"
    :name="loading ? '读取中…' : failed ? '重试查看封面' : '查看封面'"
    icon="mdi-image-outline"
    class="view-cover"
    @click="viewCover"
  />
</template>

<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { getVideoCoverUrlByAid } from '@/components/video/video-cover'
import { showImage, DefaultWidget } from '@/ui'

const loading = ref(false)
const failed = ref(false)
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})

const viewCover = async () => {
  if (loading.value || disposed) {
    return
  }
  const { aid } = unsafeWindow
  loading.value = true
  failed.value = false
  try {
    const url = await getVideoCoverUrlByAid(aid)
    if (!disposed && aid === unsafeWindow.aid) {
      await showImage(url)
    }
  } catch {
    if (!disposed && aid === unsafeWindow.aid) {
      failed.value = true
    }
  } finally {
    loading.value = false
  }
}
</script>
