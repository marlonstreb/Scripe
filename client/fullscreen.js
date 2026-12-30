// Fullscreen writing: only the page and the background stay on screen. Escape brings everything back.
import { ctrlFFull } from './general.js'
import { h } from './util.js'
import { tooltip } from './tooltip.js'

export function mountFullscreen() {
  const on = () => document.body.classList.contains('zen')
  const set = (value) => {
    document.body.classList.toggle('zen', value)
    window.dispatchEvent(new Event('resize'))
  }
  // the browser's own fullscreen always animates in and out, so only the interface is hidden: it switches instantly
  const enter = () => { set(true); button.blur(); document.documentElement.requestFullscreen?.().catch(() => {}) }
  const leave = () => { if (on()) set(false); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}) }
  const native = () => { if (!document.fullscreenElement && on()) set(false) }
  document.addEventListener('fullscreenchange', native)
  const button = h('button', { class: 'fab fullbtn', 'aria-label': 'Fullscreen', onclick: enter })
  button.innerHTML = '<svg viewBox="0 0 24 24" width="1.625rem" height="1.625rem" fill="none" stroke="currentColor" stroke-width="0.125rem" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>'
  tooltip(button, 'Fullscreen')
  // Esc leaves; Ctrl/Cmd+F switches both ways, but only enters where the button is showing (the script tab)
  const key = (e) => {
    const hotkey = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'f'
    const f11 = e.key === 'F11'
    if (!(hotkey || f11 || (e.key === 'Escape' && on()))) return
    if (hotkey && !ctrlFFull()) {
      const find = [...document.querySelectorAll('[data-find]')].find((b) => b.getClientRects().length)
      if (!find && !on()) return
      e.preventDefault(); e.stopPropagation(); leave()
      const shown = [...document.querySelectorAll('[data-find]')].find((b) => b.getClientRects().length)
      if (shown && shown.getAttribute('aria-expanded') !== 'true') shown.click()
      document.querySelector('.find-win input')?.focus()
      return
    }
    if (!on() && !button.getClientRects().length) return
    e.preventDefault(); e.stopPropagation()
    if (e.repeat) return
    if (on()) leave(); else enter()
  }
  window.addEventListener('keydown', key, true)
  // in fullscreen the scroll bar stays hidden until the pointer is near the right or bottom edge
  const near = (e) => { if (!e.buttons) document.body.classList.toggle('sb-near', e.clientX > innerWidth - 80 || e.clientY > innerHeight - 60) }
  const away = () => document.body.classList.remove('sb-near')
  window.addEventListener('mousemove', near)
  document.documentElement.addEventListener('mouseleave', away)
  window.addEventListener('hashchange', leave)
  return { button, dispose: () => { leave(); away(); window.removeEventListener('mousemove', near); document.documentElement.removeEventListener('mouseleave', away); window.removeEventListener('keydown', key, true); document.removeEventListener('fullscreenchange', native); window.removeEventListener('hashchange', leave) } }
}
