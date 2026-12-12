import { Executable, VueModule } from '../common-types'
import { mountVueApp } from '../utils'
import Dialog from './Dialog.vue'

export interface DialogInputs {
  icon?: string
  title?: string | Executable<VueModule>
  zIndex?: number
  content: string | Executable<VueModule>
  contentProps?: Record<string, unknown>
}
export interface DialogInstance extends Required<DialogInputs> {
  open: boolean
  closing: Promise<void> | null
  close(): Promise<void>
  closeListeners: (() => void)[]
}
export const showDialog = (inputs: DialogInputs) => {
  const { instance: dialogElement, unmount } = mountVueApp<DialogInstance>(Dialog, { ...inputs })
  dialogElement.closeListeners.push(unmount)
  document.body.appendChild(dialogElement.$el)
  const openTimer = window.setTimeout(() => {
    if (!dialogElement.closing) {
      dialogElement.open = true
    }
  })
  dialogElement.closeListeners.push(() => window.clearTimeout(openTimer))
  return dialogElement
}
