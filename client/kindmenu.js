// The line-type picker, in two forms: a row of icons (the default), or, with "Condense type modes" on,
// one button naming the current line's type with every type and its shortcut in a drop-down.
import { h } from './util.js'
import caret from '@phosphor-icons/core/regular/caret-down.svg?raw'

const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`
const ICONS = {
  scene: 'M3 19l6-9 4 6 2-3 6 6zM17 5a2 2 0 100 4 2 2 0 000-4z',
  action: 'M3 10v4h4l11 5V5L7 10zM7 14l1.5 6h3L10 15.4M21 10v4',
  character: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c0-4 3.5-6 8-6s8 2 8 6',
  dialogue: 'M12 4c5 0 9 3 9 7s-4 7-9 7c-1.2 0-2.4-.2-3.4-.5L4 20l1.3-4C3.9 14.7 3 13 3 11c0-4 4-7 9-7z',
  paren: 'M8 4c-6 4-6 12 0 16M16 4c6 4 6 12 0 16',
  transition: 'M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4',
  shot: 'M3 7h12v11H3zM15 11l6-3v9l-6-3',
  intercut: 'M3 5h18v14H3zM14 5l-4 14',
  subheader: 'M4 6h9M4 9.5h9M4 14h16M4 18h16',
  general: 'M5 7V5h14v2M12 5v14M9 19h6',
  castlist: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  newact: 'M5 21V4h13l-3 4.5 3 4.5H5',
  endact: 'M4 4h16v16H4zM9 9h6v6H9z',
}

export function kindMenu({ kinds, shortcut, disabled, onPick }) {
  let menu = null, current = null, next = null
  const name = h('span', {}, 'Type')
  const arrow = h('span', { class: 'mm-caret', 'aria-hidden': 'true' })
  arrow.innerHTML = caret
  const button = h('button', { class: 'kindsel', disabled, title: 'Line type (Tab for the next one)', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, name, arrow)
  const outside = (e) => { if (!menu.contains(e.target) && !button.contains(e.target)) close() }
  const key = (e) => {
    if (e.key === 'Escape' || e.key === 'Tab') { e.preventDefault(); close(); return button.focus() }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const items = [...menu.children]
    items[(items.indexOf(document.activeElement) + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus()
  }
  function close() {
    menu?.remove(); menu = null
    button.classList.remove('open'); button.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', key, true)
    window.removeEventListener('resize', close); window.removeEventListener('hashchange', close)
  }
  function open() {
    menu = h('div', { class: 'mm-menu kind-menu', role: 'menu' }, ...Object.entries(kinds).map(([k, label], i) =>
      h('button', { class: 'mm-item', role: 'menuitemradio', 'aria-checked': String(k === current), onclick: () => { close(); onPick(k) } },
        h('span', {}, label), h('small', {}, k === next ? 'Tab' : ''), h('small', {}, shortcut(i)))))
    document.body.append(menu)
    button.classList.add('open'); button.setAttribute('aria-expanded', 'true')
    const r = button.getBoundingClientRect()
    menu.style.top = r.bottom + 'px'
    menu.style.left = Math.max(0, Math.min(r.left, document.documentElement.clientWidth - menu.offsetWidth)) + 'px'
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', key, true)
    window.addEventListener('resize', close); window.addEventListener('hashchange', close)
    ;(menu.querySelector('[aria-checked="true"]') || menu.firstChild).focus()
  }
  button.addEventListener('click', () => (menu ? close() : open()))

  // ----- the icon row -----
  let tip = null
  const hideTip = () => { tip?.remove(); tip = null }
  const showTip = (at, label, keys) => {
    hideTip()
    tip = h('div', { class: 'kind-tip', role: 'tooltip' }, h('div', {}, label), keys && h('div', {}, keys))
    document.body.append(tip)
    const r = at.getBoundingClientRect()
    tip.style.top = r.bottom + 8 + 'px'
    tip.style.left = Math.max(4, Math.min(r.left + r.width / 2 - tip.offsetWidth / 2, document.documentElement.clientWidth - tip.offsetWidth - 4)) + 'px'
  }
  window.addEventListener('hashchange', hideTip)
  const icons = Object.entries(kinds).map(([k, label], i) => {
    const b = h('button', { class: 'kind-icon', disabled, 'aria-label': label, 'aria-pressed': 'false',
      onmousedown: (e) => e.preventDefault(), onclick: () => onPick(k) }) // the caret stays in the script
    b.innerHTML = svg(ICONS[k])
    for (const on of ['mouseenter', 'focus']) b.addEventListener(on, () => showTip(b, label, shortcut(i)))
    for (const off of ['mouseleave', 'blur']) b.addEventListener(off, hideTip)
    return [k, b]
  })
  const bar = h('div', { class: 'kind-bar', role: 'toolbar', 'aria-label': 'Line type' }, ...icons.flatMap(([k, b]) => (k === 'castlist' ? [h('span', { class: 'kind-sep', 'aria-hidden': 'true' }), b] : [b])))

  return {
    button, bar,
    show(kind, after) {
      current = kind; next = after; name.textContent = kinds[kind] || 'Type'
      for (const [k, b] of icons) {
        b.setAttribute('aria-pressed', String(k === kind))
        b.classList.toggle('next', k === after) // what Tab would change this line to
      }
    },
  }
}
