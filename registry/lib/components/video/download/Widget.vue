<template>
  <div class="multiple-widgets">
    <DefaultWidget
      ref="button"
      name="下载视频"
      icon="mdi-download"
      @mouseover="createDownloadPanel()"
      @click="toggleDownloadPanel()"
    ></DefaultWidget>
  </div>
</template>
<script setup lang="ts">
import { onBeforeUnmount, shallowRef, type ComponentPublicInstance } from 'vue'
import { Toast } from '@/core/toast'
import { mountVueApp } from '@/core/utils'

const { DefaultWidget } = coreApis.ui
const button = shallowRef<ComponentPublicInstance>()
type Panel = ReturnType<typeof mountVueApp<{ open: boolean }>>
let panel: Panel | undefined
let pending: Promise<Panel | undefined> | undefined
let disposed = false

const createDownloadPanel = async () => {
  if (disposed || panel) {
    return panel
  }
  if (!pending) {
    pending = import('./DownloadVideo.vue')
      .then(module => {
        if (disposed || !button.value) {
          return undefined
        }
        panel = mountVueApp<{ open: boolean }>(module, { triggerElement: button.value })
        document.body.appendChild(panel.instance.$el)
        return panel
      })
      .catch(error => {
        if (!disposed) {
          console.error('[Bilibili Clear] 下载面板加载失败', error)
          Toast.error('下载面板加载失败，请重试。', '下载视频')
        }
        return undefined
      })
      .finally(() => {
        pending = undefined
      })
  }
  return pending
}

const toggleDownloadPanel = async () => {
  const view = await createDownloadPanel()
  if (!disposed && view) {
    view.instance.open = !view.instance.open
  }
}

onBeforeUnmount(() => {
  disposed = true
  panel?.unmount()
  panel = undefined
})
</script>
