interface PopupOwner {
  trigger?: HTMLElement
  $emit(event: 'popup-change', open: boolean): unknown
}

const owners = new WeakMap<HTMLElement, PopupOwner>()

export const registerPopupOwner = (element: HTMLElement, owner: PopupOwner) => {
  owners.set(element, owner)
}

export const unregisterPopupOwner = (element: HTMLElement, owner: PopupOwner) => {
  if (owners.get(element) === owner) {
    owners.delete(element)
  }
}

/** Vue can associate a shared root element with its wrapper rather than VPopup. */
export const getPopupOwner = (element: HTMLElement): PopupOwner | null => {
  const current = owners.get(element)
  if (current) {
    return current
  }
  // Older, separately built extensions may still expose a Vue 2 wrapper.
  const find = (owner?: Vue): PopupOwner | null => {
    if (!owner || owner.$el !== element) {
      return null
    }
    if (owner.$options.name === 'VPopup') {
      return owner as PopupOwner
    }
    for (const child of owner.$children ?? []) {
      const popup = find(child as Vue)
      if (popup) {
        return popup
      }
    }
    return null
  }
  return find((element as HTMLElement & { __vue__?: Vue }).__vue__)
}
