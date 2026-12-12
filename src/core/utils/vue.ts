import { createApp, defineComponent, h, type Component, type ComponentPublicInstance } from 'vue'
import type { VueComponent, VueModule } from '../common-types'

/** Userscript roots are placed next to site elements. Keep the Vue host detached. */
export const mountVueApp = <T = unknown>(module: VueModule, props?: Record<string, unknown>) => {
  const component = 'default' in module ? module.default : module
  const app = createApp(component as Component, props)
  const instance = app.mount(document.createElement('div')) as ComponentPublicInstance & T
  let mounted = true
  const unmount = () => {
    if (mounted) {
      mounted = false
      app.unmount()
    }
  }
  return { instance, unmount }
}

/** Legacy extensions expect an instance, target replacement and a working $destroy(). */
export const mountVueComponent = <T>(module: VueModule, target?: Element | string): Vue & T => {
  const { instance, unmount } = mountVueApp<T>(module)
  const element = typeof target === 'string' ? document.querySelector(target) : target
  element?.replaceWith(instance.$el)
  return new Proxy(instance as Vue & T, {
    get(vm, key) {
      return key === '$destroy' ? unmount : Reflect.get(vm, key)
    },
  })
}

/** Supply fixed props to a component used as a widget or extra settings panel. */
export const createComponentWithProps = (component: VueComponent, props: Record<string, unknown>) =>
  defineComponent({
    compatConfig: { MODE: 3 },
    render() {
      return h(component as Component, props)
    },
  })
