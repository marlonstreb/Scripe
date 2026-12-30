// The name of a round corner button, shown beside it after the pointer has rested there for a second.
import { h } from './util.js'

let timer = 0, tip = null
export function hideTooltip() { clearTimeout(timer); tip?.remove(); tip = null }

export function tooltip(button, label) {
  button.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return
    hideTooltip()
    timer = setTimeout(() => {
      if (!button.getClientRects().length) return
      tip = h('div', { class: 'kind-tip', role: 'tooltip' }, label)
      document.body.append(tip)
      const r = button.getBoundingClientRect()
      tip.style.left = r.left - tip.offsetWidth - 8 + 'px'
      tip.style.top = r.top + (r.height - tip.offsetHeight) / 2 + 'px'
    }, 1000)
  })
  button.addEventListener('pointerleave', hideTooltip)
  button.addEventListener('click', hideTooltip)
}
window.addEventListener('keydown', hideTooltip, true)
window.addEventListener('hashchange', hideTooltip)
