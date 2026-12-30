// Optional page header: one shared line on script pages 2 and up. It is absolutely positioned, so page layout never changes.
import * as Y from 'yjs'
import { h } from './util.js'

const SHEET = 1084
// 2023-04-21, 4/21/2023, April 21, 2023 or 21 April 2023 -> 4/21/23. Anything else is left as typed.
function shortDate(text) {
  const t = text.trim()
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/)
  if (iso) return `${+iso[2]}/${+iso[3]}/${iso[1].slice(2)}`
  if (!/^(\d{1,2}\/\d{1,2}\/\d{4}|[a-z]{3,9}\.? \d{1,2},? \d{4}|\d{1,2} [a-z]{3,9}\.?,? \d{4})$/i.test(t)) return text
  const d = new Date(t)
  return Number.isNaN(d.getTime()) ? text : `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(2)}`
}
const FIELDS = [['title', 'TITLE'], ['date', 'DATE'], ['draft', 'FINAL Shooting Script']]

export function mountHeader(paperCol, numLayer, ydoc, editable) {
  const head = ydoc.getMap('header')     // on, draft. Removing only flips "on", so the draft label is kept
  const page = ydoc.getMap('titlepage')  // title and date are the title page's own text
  const value = (k) => (k === 'draft' ? head.get(k) : page.get(k)?.toString()) || ''
  const write = (k, v) => ydoc.transact(() => {
    if (k === 'draft') return head.set(k, v)
    let t = page.get(k)
    if (!t) page.set(k, (t = new Y.Text()))
    t.delete(0, t.length); t.insert(0, v)
  })
  const line = (print) => h('div', { class: 'hdr' + (print ? ' hdr-print' : '') }, ...FIELDS.map(([k, hint]) => h('input', {
    class: 'hdr-' + k, 'data-k': k, value: value(k), placeholder: print ? '' : hint, 'aria-label': 'Header ' + k, readOnly: !editable, maxLength: 128, spellcheck: false,
    oninput: (e) => write(k, e.target.value),
  })))
  // The date sits at 2.3in, moves right only to stay 2 characters clear of the title, and must end by 3.8in
  // (2 characters before the draft label). If it can't, shorten the date first, then the title.
  function fit(el) {
    const [title, date, draft] = el.querySelectorAll('input')
    const full = value('title'), wanted = Math.max(2.3, 1.25 + full.length / 10 + 0.2)
    let shown = value('date')
    if (wanted + shown.length / 10 > 3.8001) shown = shortDate(shown)
    const start = Math.max(2.3, Math.min(wanted, 3.8 - shown.length / 10))
    const cap = Math.floor((start - 1.45) * 10 + 0.001)
    date.style.left = start + 'in'
    date.style.width = 3.8 - start + 'in'
    title.style.width = start - 1.45 + 'in'
    // the field being typed in always shows what is really saved
    title.value = document.activeElement !== title && full.length > cap ? full.slice(0, cap - 3) + '...' : full
    date.value = document.activeElement === date ? value('date') : shown
    if (draft.value !== value('draft')) draft.value = value('draft')
  }
  const layer = h('div', { class: 'hdrs' })
  layer.addEventListener('focusin', (e) => { const k = e.target.dataset.k; if (e.target.value !== value(k)) e.target.value = value(k) })
  layer.addEventListener('focusout', () => setTimeout(draw))
  const float = h('button', { class: 'hdr-btn', type: 'button', spellcheck: false, contentEditable: 'false', hidden: true, onclick: () => {
    float.hidden = true
    const add = !head.get('on')
    ydoc.transact(() => head.set('on', add))
    if (!add) return
    draw()
    const input = layer.querySelector('.hdr-title')
    input?.scrollIntoView({ block: 'center' })
    input?.focus({ preventScroll: true })
  } })
  paperCol.append(layer, float)
  const draw = () => {
    const n = head.get('on') ? numLayer.childElementCount : 0
    while (layer.childElementCount > n) layer.lastChild.remove()
    while (layer.childElementCount < n) {
      const el = line()
      el.style.top = (layer.childElementCount + 2) * SHEET + 48 + 'px'
      layer.append(el)
    }
    layer.querySelectorAll('.hdr').forEach(fit)
  }
  head.observe(draw)
  page.observeDeep(draw)
  const watch = new MutationObserver(draw); watch.observe(numLayer, { childList: true })

  // the region is the top margin of page 2 onwards, out to the far side of the button
  const move = (e) => {
    if (e.target === float) return
    const r = paperCol.getBoundingClientRect(), y = e.clientY - r.top
    const right = float.hidden ? r.right : float.getBoundingClientRect().right
    const inside = editable && numLayer.childElementCount > 0 && e.clientX >= r.left && e.clientX <= Math.max(r.right + 8, right) && y >= 2 * SHEET && y % SHEET < 96
    float.hidden = !inside
    if (!inside) return
    float.textContent = head.get('on') ? 'Remove Header' : '+ Add Header'
    float.style.top = y - 12 + 'px'
  }
  const leave = () => { float.hidden = true }
  document.addEventListener('mousemove', move)
  document.documentElement.addEventListener('mouseleave', leave)

  // printed pages 2 and up each start with a page break element, so the header goes inside those
  const before = () => { if (head.get('on')) paperCol.querySelectorAll('.pb').forEach((pb) => { const el = line(true); pb.append(el); fit(el) }) }
  const after = () => document.querySelectorAll('.hdr-print').forEach((el) => el.remove())
  window.addEventListener('beforeprint', before); window.addEventListener('afterprint', after)
  draw()
  return () => { watch.disconnect(); document.removeEventListener('mousemove', move); document.documentElement.removeEventListener('mouseleave', leave); window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after) }
}
