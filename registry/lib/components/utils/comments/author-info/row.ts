import { verificationInfo } from './identity'

const makeText = (className: string, value: string) => {
  const span = document.createElement('span')
  span.className = className
  span.textContent = value
  return span
}

const appendUid = (row: HTMLElement, uid: string) => {
  const button = document.createElement('button')
  button.type = 'button'
  button.className = 'clear-comment-uid'
  button.title = '复制 UID'
  button.setAttribute('aria-label', `复制 UID ${uid}`)
  button.textContent = `UID ${uid}`
  const feedback = makeText('clear-comment-feedback', '')
  feedback.setAttribute('role', 'status')
  let manual: HTMLInputElement | undefined
  let timer: number | undefined

  button.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.stopPropagation()
    }
  })
  button.addEventListener('click', async event => {
    event.preventDefault()
    event.stopPropagation()
    if (button.hasAttribute('aria-busy')) {
      return
    }
    window.clearTimeout(timer)
    button.setAttribute('aria-busy', 'true')
    feedback.textContent = ''
    try {
      await navigator.clipboard.writeText(uid)
      if (!row.isConnected) {
        return
      }
      manual?.remove()
      manual = undefined
      feedback.textContent = '已复制'
      timer = window.setTimeout(() => {
        feedback.textContent = ''
      }, 1600)
    } catch {
      if (!row.isConnected) {
        return
      }
      if (!manual) {
        manual = document.createElement('input')
        manual.type = 'text'
        manual.className = 'clear-comment-manual'
        manual.readOnly = true
        manual.value = uid
        manual.setAttribute('aria-label', '手动复制 UID')
        manual.addEventListener('click', e => {
          e.stopPropagation()
          manual?.select()
        })
        row.append(manual)
      }
      feedback.textContent = '请手动复制'
      manual.focus({ preventScroll: true })
      manual.select()
    } finally {
      button.removeAttribute('aria-busy')
    }
  })
  row.append(button, feedback)
  return () => window.clearTimeout(timer)
}

// The level can be a link or live in the user-info component's own shadow root.
// Keep the copy button outside profile links, including when the level is hidden.
const uidPosition = (header: HTMLElement) => {
  const info = header.matches('bili-comment-user-info')
    ? header
    : header.querySelector('bili-comment-user-info')
  const scope = info?.shadowRoot ?? header
  const label =
    scope.querySelector('#user-level, .user-level, .level-link, .level') ??
    scope.querySelector('#user-name, .user-name, .name')
  const link = label?.closest('a, button')
  const anchor = link && scope.contains(link) ? link : label
  const parent = anchor?.parentElement ?? scope
  const host = anchor?.parentElement ?? (info?.shadowRoot ? info : header)
  return { anchor, parent, host }
}

const createVerification = (verified: ReturnType<typeof verificationInfo>) => {
  if (!verified) {
    return undefined
  }
  const row = document.createElement('div')
  row.className = 'clear-comment-author'
  const badge = document.createElement('span')
  badge.className = 'clear-comment-verification'
  badge.classList.add(verified.label === '个人认证' ? 'is-personal' : 'is-organization')
  badge.append(makeText('clear-comment-type', verified.label))
  if (verified.description) {
    badge.append(makeText('clear-comment-description', verified.description))
  }
  row.append(badge)
  return row
}

export const createAuthorRow = (uid: string, verified: ReturnType<typeof verificationInfo>) => {
  const verification = createVerification(verified)
  const group = uid ? makeText('clear-comment-uid-group', '') : undefined
  const disposeUid = group ? appendUid(group, uid) : undefined
  let lastHeader: HTMLElement | undefined
  let lastAnchor: Element | null
  let host: Element | undefined

  return {
    place(header: HTMLElement) {
      if (
        verification &&
        (lastHeader !== header || verification.parentNode !== header.parentNode)
      ) {
        header.after(verification)
      }
      lastHeader = header
      if (!group) {
        return
      }
      const position = uidPosition(header)
      if (lastAnchor === position.anchor && group.parentNode === position.parent) {
        return
      }
      host?.classList.remove('clear-comment-uid-host')
      host = position.host
      host.classList.add('clear-comment-uid-host')
      lastAnchor = position.anchor
      if (position.anchor) {
        position.anchor.after(group)
      } else {
        position.parent.append(group)
      }
    },
    remove() {
      disposeUid?.()
      group?.remove()
      host?.classList.remove('clear-comment-uid-host')
      verification?.remove()
    },
  }
}
