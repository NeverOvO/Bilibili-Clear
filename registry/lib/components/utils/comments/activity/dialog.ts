import type { Post } from './activity'

// Keep the list text-only. Cloning the original content would also load images and embeds.
export const showActivity = (posts: Post[]) => {
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  const dialog = document.createElement('dialog')
  dialog.className = 'clear-activity-dialog'
  const header = document.createElement('header')
  const title = document.createElement('strong')
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '关闭'
  close.addEventListener('click', () => dialog.close())
  header.append(title, close)

  const summary = document.createElement('p')
  summary.setAttribute('role', 'status')
  const list = document.createElement('ol')
  list.tabIndex = 0
  list.setAttribute('aria-label', '已加载的发言')
  dialog.append(header, summary, list)
  dialog.addEventListener('keydown', event => event.stopPropagation())
  dialog.addEventListener('click', event => {
    event.stopPropagation()
    if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect()
      const { clientX: x, clientY: y } = event
      if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
        dialog.close()
      }
    }
  })
  const render = (items: Post[]) => {
    if (items.length === 0) {
      dialog.close()
      return
    }
    title.textContent = `${items[0].author} 的发言`
    dialog.setAttribute('aria-label', title.textContent)
    summary.textContent = `仅限当前评论区已加载的 ${items.length} 条评论和回复`
    const position = list.scrollTop
    const fragment = document.createDocumentFragment()
    items.forEach(post => {
      const row = document.createElement('li')
      const meta = document.createElement('small')
      const time = typeof post.time === 'number' ? formatter.format(post.time) : post.time
      meta.textContent = [post.reply ? '回复' : '评论', time].filter(Boolean).join(' · ')
      const message = document.createElement('p')
      message.textContent = post.message
      row.append(meta, message)
      fragment.append(row)
    })
    list.replaceChildren(fragment)
    list.scrollTop = position
  }
  render(posts)
  document.body.append(dialog)
  dialog.showModal()
  return { dialog, render }
}
