import { getComponentSettings } from '@/core/settings'
import { visibleInside } from '@/core/observer'
import { dq } from '@/core/utils'
import { ComponentMetadata } from '../component'

export const componentSettingsMixin = Vue.extend({
  props: {
    componentData: {
      type: Object as () => ComponentMetadata,
      required: true,
    },
  },
  data() {
    return {
      settings: getComponentSettings(this.componentData),
    }
  },
})
export const virtualScrollMixin = (containerSelector: string) =>
  Vue.extend({
    data() {
      return {
        virtual: false,
        visibilityObserver: null as IntersectionObserver | null,
      }
    },
    mounted() {
      const element = this.$el as HTMLElement
      const container = dq(containerSelector) as HTMLElement
      if (!container) {
        console.warn('virtual container not found, virtual scroll will be disabled!')
        return
      }
      const [observer] = visibleInside(element, container, '150% 0px', records => {
        records.forEach(record => {
          this.virtual = !record.isIntersecting
        })
      })
      this.visibilityObserver = observer
    },
    beforeUnmount() {
      this.visibilityObserver?.disconnect()
      this.visibilityObserver = null
    },
  })
