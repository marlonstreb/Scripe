// Other people's cursors in every text box outside the screenplay (which draws its own).
// A box is named by the nearest [data-cur] around it and its place inside, so it matches on every screen.
import { h } from './util.js'
import { firstName, inkOn } from './script.js'

const BOX = 'textarea, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=file]), .ProseMirror'
const COPY = ['font', 'letterSpacing', 'wordSpacing', 'textTransform', 'textAlign', 'textIndent', 'lineHeight', 'boxSizing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth']

function nameOf(el) {
  const home = el.closest('[data-cur]')
  if (!home || home.dataset.cur === 'script' && el.matches('.ProseMirror')) return null
  const n = home === el ? 0 : [...home.querySelectorAll(BOX)].filter((b) => b.closest('[data-cur]') === home).indexOf(el)
  return { k: home.dataset.cur, n }
}
export function find({ k, n }) {
  const home = document.querySelector(`[data-cur="${CSS.escape(k)}"]`)
  if (!home) return null
  return home.matches(BOX) ? home : [...home.querySelectorAll(BOX)].filter((b) => b.closest('[data-cur]') === home)[n]
}
function place(el) {
  if (!el.matches('.ProseMirror')) return { o: el.selectionEnd ?? el.value.length }
  const sel = getSelection()
  const b = [...el.children].findIndex((c) => c.contains(sel.focusNode))
  if (b < 0) return null
  const r = document.createRange()
  r.setStart(el.children[b], 0)
  r.setEnd(sel.focusNode, sel.focusOffset)
  return { b, o: r.toString().length }
}
// where the cursor sits on screen
function spot(el, { b, o }) {
  if (el.matches('.ProseMirror')) {
    const block = el.children[b]
    if (!block) return null
    const walk = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let node, left = o
    const r = document.createRange()
    r.selectNodeContents(block)
    while ((node = walk.nextNode())) {
      if (left <= node.length) { r.setStart(node, left); break }
      left -= node.length
    }
    r.collapse(true)
    const c = r.getClientRects()[0] || block.getBoundingClientRect()
    return { x: c.left, y: c.top, height: Math.min(c.height, 24) }
  }
  const css = getComputedStyle(el), box = el.getBoundingClientRect()
  const area = el.tagName === 'TEXTAREA'
  const mirror = document.createElement('div')
  for (const p of COPY) mirror.style[p] = css[p]
  Object.assign(mirror.style, { position: 'fixed', visibility: 'hidden', top: 0, left: 0, width: el.offsetWidth + 'px', borderStyle: 'solid', whiteSpace: area ? 'pre-wrap' : 'pre', overflowWrap: 'break-word', overflow: 'hidden' })
  const mark = document.createElement('span')
  mark.textContent = '\u200b'
  const text = el.type === 'password' ? '' : el.value
  mirror.append(text.slice(0, o), mark, text.slice(o))
  document.body.append(mirror)
  const line = parseFloat(css.lineHeight) || parseFloat(css.fontSize) * 1.2
  const x = mark.offsetLeft - el.scrollLeft
  const y = area ? mark.offsetTop - el.scrollTop : (el.offsetHeight - line) / 2
  mirror.remove()
  const zoom = box.width / (el.offsetWidth || 1)
  return { x: box.left + x * zoom, y: box.top + y * zoom, height: line * zoom }
}

export function boxCursors(provider) {
  const awareness = provider.awareness
  const layer = h('div', { class: 'box-cursors' })
  document.body.append(layer)
  let last = 'null'
  const publish = () => {
    const el = document.activeElement?.closest?.(BOX)
    const name = el && document.hasFocus() && nameOf(el)
    const at = name && place(el)
    const box = at ? { ...name, ...at } : null
    if (JSON.stringify(box) !== last) { last = JSON.stringify(box); awareness.setLocalStateField('box', box); if (box) awareness.setLocalStateField('lastBox', box) }
  }
  const draw = () => {
    const marks = []
    awareness.getStates().forEach(({ user, box }, client) => {
      if (client === awareness.clientID || !user || !box) return
      const el = find(box)
      if (!el?.getClientRects().length) return
      const at = spot(el, box)
      // not drawn when scrolled out of the box or covered by something else
      const seen = at && document.elementFromPoint(at.x + 1, at.y + at.height / 2)
      if (!seen || !(el === seen || el.contains(seen))) return
      const flag = h('span', { class: 'collaboration-carets__label' }, firstName(user.name))
      Object.assign(flag.style, { background: user.color, color: inkOn(user.color) })
      const mark = h('span', { class: 'collaboration-carets__caret box-caret' }, flag)
      Object.assign(mark.style, { left: at.x + 'px', top: at.y + 'px', height: at.height + 'px', borderColor: user.color })
      marks.push(mark)
    })
    layer.replaceChildren(...marks)
  }
  const local = () => setTimeout(publish)
  const events = ['focusin', 'focusout', 'selectionchange', 'input', 'keyup', 'pointerup']
  events.forEach((e) => document.addEventListener(e, local, true))
  window.addEventListener('blur', local)
  // boxes move when pages scroll, cards are dragged or text reflows
  const timer = setInterval(draw, 100)
  window.addEventListener('scroll', draw, true)
  return () => {
    clearInterval(timer)
    events.forEach((e) => document.removeEventListener(e, local, true))
    window.removeEventListener('blur', local)
    window.removeEventListener('scroll', draw, true)
    layer.remove()
  }
}
