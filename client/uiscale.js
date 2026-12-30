// UI scale for the desktop app: the same zoom a browser does. Does nothing on the web.
import { h } from './util.js'
import { room } from './zoom.js'

const desktop = window.scripeDesktop
// "100%" is true paper size on a 27in 1440p screen: 108.8 dots per inch against the 96 a browser assumes
const BASE = Math.hypot(2560, 1440) / 27 / 96
// the home pages keep their own scale, separate from the editor's; their 100% is 70% of the editor's
const atHome = () => !location.hash.startsWith('#/p/')
// a window with more room than that monitor has, such as a 4K one at 100%, gets everything bigger by the same share
const grow = () => Math.max(1, room() / 2560)
const base = () => BASE * (atHome() ? 0.7 : 1) * grow()
const store = () => (atHome() ? 'scripe.uiscale.home' : 'scripe.uiscale.v2')
const percent = () => Math.round((desktop.getZoom() / base()) * 10) * 10
let label
let restore = () => {}
// called once a new page is on screen, so the old one is never seen resizing while the next one loads
export const applyScale = () => restore()

function set(value) {
  const next = Math.min(200, Math.max(50, value))
  desktop.setZoom((next / 100) * base())
  try { localStorage.setItem(store(), next) } catch {}
  if (label) label.textContent = next + '%'
}

if (desktop) {
  restore = () => {
    let saved = 100
    try { saved = Number(localStorage.getItem(store())) || 100 } catch {}
    set(saved)
  }
  restore()
  // moved to another monitor, or resized
  let fitted = grow()
  window.addEventListener('resize', () => { if (Math.abs(grow() - fitted) > 0.01) { fitted = grow(); restore() } })
  window.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || !['=', '+', '-'].includes(e.key)) return
    e.preventDefault()
    set(percent() + (e.key === '-' ? -10 : 10))
  })
  window.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || !e.deltaY) return
    e.preventDefault()
    set(percent() + (e.deltaY > 0 ? -10 : 10))
  }, { passive: false })
}

// after zooming, carry the pointer along to the button that was clicked
function follow(button) {
  const d = window.scripeDesktop
  const move = () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const r = button.getBoundingClientRect()
    if (r.width) d.moveMouse?.(r.left + r.width / 2, r.top + r.height / 2)
  }))
  window.addEventListener('resize', move, { once: true })
  setTimeout(() => window.removeEventListener('resize', move), 500)
}

export function uiScale() {
  if (!desktop) return ''
  label = h('span', { class: 'uiscale-value' }, percent() + '%')
  const button = (text, step, name) => h('button', { type: 'button', 'aria-label': name, title: name, onclick: (e) => { if (e.detail) follow(e.currentTarget); set(percent() + step) }, innerHTML: `<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="${text}"/></svg>` })
  return h('div', { class: 'uiscale' }, button('M6 12h12', -10, 'Smaller'), label, button('M6 12h12M12 6v12', 10, 'Larger'))
}
