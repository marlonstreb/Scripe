// Editing / Suggesting picker: an icon button with a drop-down that sits flush under it.
import { h } from './util.js'
import pencil from '@phosphor-icons/core/regular/pencil-simple.svg?raw'
import suggest from '@phosphor-icons/core/regular/note-pencil.svg?raw'
import caret from '@phosphor-icons/core/regular/caret-down.svg?raw'
import check from '@phosphor-icons/core/regular/check.svg?raw'

const MODES = { edit: ['Editing', 'Edit document directly', pencil], suggest: ['Suggesting', 'Edits become suggestions', suggest] }
const icon = (svg, cls = 'mm-ico') => { const s = h('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = svg; return s }

export function modeMenu({ mode = 'edit', disabled = false, onChange }) {
  let menu = null
  const button = h('button', { class: 'modesel', disabled, 'aria-haspopup': 'menu', 'aria-expanded': 'false' })
  const paint = () => {
    button.className = 'modesel ' + (mode === 'suggest' ? 'suggesting' : 'editing')
    button.title = MODES[mode][0]
    button.setAttribute('aria-label', 'Mode: ' + MODES[mode][0])
    button.replaceChildren(icon(MODES[mode][2]), icon(caret, 'mm-caret'))
  }
  const outside = (e) => { if (!menu.contains(e.target) && !button.contains(e.target)) close() }
  const esc = (e) => { if (e.key === 'Escape') { close(); button.focus() } }
  function close() {
    menu?.remove(); menu = null
    button.classList.remove('open'); button.setAttribute('aria-expanded', 'false')
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true)
    window.removeEventListener('resize', close); window.removeEventListener('hashchange', close)
  }
  function open() {
    menu = h('div', { class: 'mm-menu', role: 'menu' }, ...Object.entries(MODES).map(([key, [name, note, svg]]) =>
      h('button', { class: 'mm-item ' + key, role: 'menuitemradio', 'aria-checked': String(key === mode), onclick: () => { close(); mode = key; paint(); onChange(key) } },
        icon(svg), h('span', {}, h('strong', {}, name), h('small', {}, note)), key === mode ? icon(check) : h('span'))))
    document.body.append(menu)
    button.classList.add('open'); button.setAttribute('aria-expanded', 'true')
    const r = button.getBoundingClientRect()
    menu.style.top = r.bottom + 'px'
    menu.style.right = Math.max(0, Math.min(document.documentElement.clientWidth - r.right, document.documentElement.clientWidth - menu.offsetWidth)) + 'px'
    document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true)
    window.addEventListener('resize', close); window.addEventListener('hashchange', close)
    menu.querySelector('[aria-checked="true"]').focus()
  }
  button.addEventListener('click', () => (menu ? close() : open()))
  paint()
  return button
}
