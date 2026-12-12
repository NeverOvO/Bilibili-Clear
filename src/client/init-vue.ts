import VueLibrary, { type ObjectDirective } from 'vue'

type HitHandler = (event: MouseEvent | KeyboardEvent) => void
const activeHandlers = new WeakMap<HTMLElement, HitHandler>()

const onClick = function (this: HTMLElement, event: MouseEvent) {
  const handler = activeHandlers.get(this)
  handler?.call(this, event)
}
const onKeydown = function (this: HTMLElement, event: KeyboardEvent) {
  const handler = activeHandlers.get(this)
  if (handler && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault()
    handler.call(this, event)
  }
}
const hit: ObjectDirective<HTMLElement, HitHandler> = {
  mounted(element, { value }) {
    if (typeof value === 'function') {
      activeHandlers.set(element, value)
    }
    element.addEventListener('click', onClick)
    element.addEventListener('keydown', onKeydown)
  },
  updated(element, { value }) {
    if (typeof value === 'function') {
      activeHandlers.set(element, value)
    } else {
      activeHandlers.delete(element)
    }
  },
  beforeUnmount(element) {
    activeHandlers.delete(element)
    element.removeEventListener('click', onClick)
    element.removeEventListener('keydown', onKeydown)
  },
}

export const initVue = () => {
  // Registry bundles expect both the constructor and named Vue APIs on this same object.
  VueLibrary.configureCompat({ MODE: 2 })
  VueLibrary.directive('hit', hit)
  window.Vue = VueLibrary
}
