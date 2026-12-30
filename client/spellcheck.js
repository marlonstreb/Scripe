// Turns the browser's red spelling underline on or off for every text box. Remembered per browser.
import { h } from './util.js'

const KEY = 'scripe_spell'
const BOXES = 'textarea, input, [contenteditable]:not([contenteditable="false"])'
let on = true
try { on = localStorage.getItem(KEY) !== 'off' } catch {}

// boxes that never had spellcheck (hex codes and the like) get their own setting back when it is turned on again
const original = new WeakMap()
function apply(el) {
  if (!original.has(el)) original.set(el, el.getAttribute('spellcheck'))
  const value = on ? original.get(el) : 'false'
  if (value === null) el.removeAttribute('spellcheck'); else el.setAttribute('spellcheck', value)
}
const sweep = (root) => {
  if (root.matches?.(BOXES)) apply(root)
  root.querySelectorAll?.(BOXES).forEach(apply)
}
// boxes created later (other tabs, new cards, popups) follow the current setting
new MutationObserver((list) => { if (!on) for (const m of list) m.addedNodes.forEach(sweep) })
  .observe(document.body, { childList: true, subtree: true })

// The browser only redraws the underlines when a box gains focus, so leave the box and come straight back.
function recheck(button) {
  const pane = button.closest('.script-toolbar')?.parentElement
  if (!pane) return
  const active = document.activeElement
  const box = pane.contains(active) && active.matches(BOXES) ? active : pane.querySelector('.page:not(.titlepage) > .ProseMirror')
  if (!box) return
  box.blur()
  // the script editor's own focus puts the caret back without scrolling the page
  if (box.editor) box.editor.commands.focus(null, { scrollIntoView: false })
  else box.focus({ preventScroll: true })
}

export function spellButton() {
  // mousedown is cancelled so whatever was being typed in keeps its place
  const button = h('button', { onmousedown: (e) => e.preventDefault(), onclick: () => {
    on = !on
    try { localStorage.setItem(KEY, on ? 'on' : 'off') } catch {}
    sweep(document.body)
    recheck(button)
    window.dispatchEvent(new Event('scripe-spell'))
  } })
  const paint = () => {
    button.textContent = on ? 'Spellcheck on' : 'Spellcheck off'
    button.setAttribute('aria-pressed', String(on))
  }
  paint()
  // every tab has its own button; the listener drops itself once its button is gone
  const sync = () => { if (seen && !button.isConnected) return window.removeEventListener('scripe-spell', sync); seen ||= button.isConnected; paint() }
  let seen = false
  window.addEventListener('scripe-spell', sync)
  return button
}
