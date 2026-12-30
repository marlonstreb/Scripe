// Swaps the browser's own dropdown list for the app's menu. The <select> itself stays,
// so its value, disabled state and change events work as before.
import { h } from './util.js'

let menu = null, owner = null, touch = null

function close(refocus) {
  if (!menu) return
  menu.remove()
  if (refocus) owner.focus({ preventScroll: true })
  menu = owner = null
}

function pick(value) {
  const sel = owner
  close(true)
  if (sel.value === value) return
  sel.value = value
  sel.dispatchEvent(new Event('input', { bubbles: true }))
  sel.dispatchEvent(new Event('change', { bubbles: true }))
}

function open(sel) {
  close()
  owner = sel
  sel.focus({ preventScroll: true })
  menu = h('div', { class: 'popmenu menu select-menu', role: 'listbox' }, ...[...sel.options].map((o) =>
    h('div', { class: 'menu-item' + (o.selected ? ' on' : '') + (o.disabled ? ' disabled' : ''), role: 'option', tabIndex: -1,
      'aria-selected': String(o.selected), onclick: () => pick(o.value) }, o.text)))
  const dialog = sel.closest('dialog')
  if (dialog) menu.style.position = 'fixed'
  ;(dialog || document.fullscreenElement || document.body).append(menu)
  // below the control, or above it when there is more room there
  const r = sel.getBoundingClientRect()
  const below = innerHeight - r.bottom - 8, above = r.top - 8
  const up = menu.offsetHeight > below && above > below
  menu.style.minWidth = r.width + 'px'
  menu.style.maxHeight = (up ? above : below) + 'px'
  menu.style.top = (up ? r.top - menu.offsetHeight : r.bottom) + 'px'
  menu.style.left = Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8)) + 'px'
  ;(menu.querySelector('.on') || menu.firstChild)?.focus({ preventScroll: true })
}

const selectAt = (e) => {
  const sel = e.target.closest?.('select')
  return sel && !sel.disabled && !sel.multiple ? sel : null
}
const toggle = (sel) => (owner === sel ? close(true) : open(sel))

document.addEventListener('mousedown', (e) => {
  const sel = selectAt(e)
  if (sel && e.button === 0) { e.preventDefault(); toggle(sel) } else if (menu && !menu.contains(e.target)) close()
}, true)

// touch screens open their picker from the tap itself, so the tap is taken over too (but not a scroll)
document.addEventListener('touchstart', (e) => { touch = e.touches[0] }, { capture: true, passive: true })
document.addEventListener('touchend', (e) => {
  const sel = selectAt(e), end = e.changedTouches[0]
  if (!sel || !touch || Math.hypot(end.clientX - touch.clientX, end.clientY - touch.clientY) > 10) return
  e.preventDefault()
  toggle(sel)
}, { capture: true, passive: false })

document.addEventListener('keydown', (e) => {
  if (!menu) {
    const sel = selectAt(e)
    if (sel && ['Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) { e.preventDefault(); open(sel) }
    return
  }
  if (e.key === 'Tab') return close(true)
  if (!['Escape', 'Enter', ' ', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') return close(true)
  const items = [...menu.querySelectorAll('.menu-item:not(.disabled)')]
  const i = items.indexOf(document.activeElement)
  if (e.key === 'Enter' || e.key === ' ') return items[i]?.click()
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1)
  items[Math.max(0, Math.min(items.length - 1, to))]?.focus()
}, true)

// the menu is placed once, so anything that moves the control closes it
document.addEventListener('scroll', (e) => { if (menu && !menu.contains(e.target)) close() }, true)
window.addEventListener('resize', () => close())
window.addEventListener('hashchange', () => close())
