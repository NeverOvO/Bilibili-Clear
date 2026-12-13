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

export const createAuthorRow = (uid: string, verified: ReturnType<typeof verificationInfo>) => {
  const element = document.createElement('div')
  element.className = 'clear-comment-author'
  if (verified) {
    const badge = document.createElement('span')
    badge.className = 'clear-comment-verification'
    badge.classList.add(verified.label === '个人认证' ? 'is-personal' : 'is-organization')
    badge.append(makeText('clear-comment-type', verified.label))
    if (verified.description) {
      badge.append(makeText('clear-comment-description', verified.description))
    }
    element.append(badge)
  }
  const disposeUid = uid ? appendUid(element, uid) : undefined
  return {
    element,
    remove() {
      disposeUid?.()
      element.remove()
    },
  }
}
