// The one right sidebar. Buttons only choose which view it shows; it slides only when opening or closing.
import { h } from './util.js'

export function createSidebar() {
  const el = h('aside', { class: 'settings rs', 'aria-label': 'Sidebar' })
  const views = new Map()
  let current = null
  el.inert = true

  // Drag handle on the left edge, for views that can be pulled wider. The width is never saved: opening a view starts
  // at the normal sidebar width again.
  const grip = h('div', { class: 'rs-grip', title: 'Drag to widen', 'aria-hidden': 'true' })
  grip.hidden = true
  const setWidth = (px) => el.parentElement?.style.setProperty('--rs-w', px + 'px')
  grip.onpointerdown = (e) => {
    if (e.button !== 0) return
    e.preventDefault()
    grip.setPointerCapture(e.pointerId)
    const base = 22.5 * parseFloat(getComputedStyle(document.documentElement).fontSize)
    el.parentElement.classList.add('rs-dragging')
    grip.onpointermove = (ev) => setWidth(Math.min(Math.max(base, innerWidth * 0.7), Math.max(base, el.getBoundingClientRect().right - ev.clientX)))
    grip.onlostpointercapture = () => { grip.onpointermove = null; el.parentElement.classList.remove('rs-dragging') }
  }
  function show(name) {
    const swapped = name && name !== current
    current = name
    for (const [n, v] of views) {
      if (name) v.content.style.display = n === name ? '' : 'none' // while closing, keep what was showing
      v.button.classList.toggle('on', n === name)
      v.button.setAttribute('aria-pressed', String(n === name))
    }
    el.classList.toggle('open', !!name)
    el.inert = !name
    if (!grip.isConnected) el.after(grip)
    grip.hidden = !views.get(name)?.resizable
    if (swapped) el.parentElement?.style.removeProperty('--rs-w')
    if (swapped) { el.scrollTop = 0; views.get(name).onShow?.() }
  }
  return {
    el,
    add(name, content, button, onShow, { resizable = false } = {}) {
      content.style.display = 'none'
      el.append(content)
      views.set(name, { content, button, onShow, resizable })
      button.onclick = () => show(current === name ? null : name)
    },
    remove(name) {
      if (current === name) show(null)
      views.get(name)?.content.remove()
      views.delete(name)
    },
    close: () => show(null),
    current: () => current,
  }
}
