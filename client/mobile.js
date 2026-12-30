// Phone layout helpers. Nothing here changes the desktop: the buttons are hidden and the zoom stays off.
import { h } from './util.js'

const PHONE = '(max-width: 760px), (max-height: 500px) and (pointer: coarse)'

export function mountMobile(root, panel, scrollEl, paperCol) {
  const phone = window.matchMedia(PHONE)
  let large = true
  const fit = () => {
    if (!scrollEl.clientWidth) return
    // large: the 6in text column fills the screen; otherwise the whole 8.5in sheet does
    const z = phone.matches ? scrollEl.clientWidth / (large ? 600 : 832) : 0
    paperCol.style.zoom = z || ''
    scrollEl.scrollLeft = z && large ? 1.5 * 96 * z - 8 : 0
  }
  const button = (text, run) => h('button', { onclick: (e) => run(e.currentTarget) }, text)
  const toggle = (cls) => (b) => b.setAttribute('aria-pressed', String(root.classList.toggle(cls)))
  const bar = h('div', { class: 'm-tools' },
    button('Revisions', toggle('m-revs')),
    button('Counts', toggle('m-info')),
    button('Full page', (b) => { large = !large; b.textContent = large ? 'Full page' : 'Large text'; fit() }))
  panel.append(bar)
  const watch = new ResizeObserver(fit)
  watch.observe(scrollEl)
}
