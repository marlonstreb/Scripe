// The script title page.

import * as Y from 'yjs'
import { h, bindText, SETUP } from './util.js'

const CH = 9.6                 // one Courier 12pt character, in CSS px (0.1in)
const TITLE_MAX = 624          // 6.5in: between the 1in margins
const BOX_MAX = 624            // 6.5in: x=1in to the right margin
const LINES = 8
const pen = document.createElement('canvas').getContext('2d')
const textWidth = (t) => { pen.font = "16px 'Courier Prime', monospace"; return pen.measureText(t).width }
const grow = (el) => { if (!el.offsetParent) return; el.style.height = '0'; el.style.height = el.scrollHeight + 'px' }

// Refuses typed or pasted characters that don't fit: only as much of the new text as fits is kept. Deleting always works.
// Must be attached before the field is bound to the shared text. Also used by the storyboard's captions.
export function limit(el, fits) {
  let old = el.value
  el.addEventListener('beforeinput', () => { old = el.value })
  el.addEventListener('input', (e) => {
    const now = el.value
    // no inputType: set from code (find and replace), where `old` may be long out of date
    if (!e.inputType || e.inputType.startsWith('delete') || fits()) return
    let a = 0, z = 0
    while (a < old.length && old[a] === now[a]) a++
    while (z < old.length - a && z < now.length - a && old[old.length - 1 - z] === now[now.length - 1 - z]) z++
    const head = now.slice(0, a), tail = now.slice(now.length - z), added = [...now.slice(a, now.length - z)]
    do { added.pop(); el.value = head + added.join('') + tail } while (added.length && !fits())
    if (!fits()) el.value = old
    const caret = el.value === old ? a : head.length + added.join('').length
    el.setSelectionRange(caret, caret)
  })
}

// The title page is a fixed first sheet. Its fields are shared text, like everything else.
export function mountTitlePage(root, ydoc, editable, onTitle) {
  const map = ydoc.getMap('titlepage')
  const fields = {}
  const mk = (key, el) => { fields[key] = el; return el }
  const title = mk('title', h('textarea', { class: 'tp-title', rows: 1, placeholder: 'TITLE', spellcheck: false }))
  const author = mk('author', h('input', { class: 'tp-author', placeholder: 'AUTHOR', }))
  const contact = mk('contact', h('textarea', { class: 'tp-contact', placeholder: 'CONTACT INFORMATION', rows: 1 }))
  const date = mk('date', h('input', { class: 'tp-date', placeholder: 'DATE' }))
  const by = h('div', { class: 'tp-by' }, 'Written by')
  const based = mk('based', h('textarea', { class: 'tp-based', placeholder: 'Based on', rows: 1 }))
  const copyright = mk('copyright', h('input', { class: 'tp-copyright', placeholder: '© 2026 NAME' }))
  // every field is as wide as its text; title and "By" line stay centred, the contact box widens rightwards
  const lineWidth = (t) => textWidth(t.toUpperCase())
  const fitTitle = () => { title.style.width = Math.min(TITLE_MAX, Math.max(lineWidth(title.value || 'TITLE'), CH) + CH) + 'px'; grow(title) }
  const fitAuthor = () => { author.style.width = Math.min(TITLE_MAX, author.value ? textWidth(author.value) + 2 : textWidth('AUTHOR') + CH) + 'px' }
  const fitContact = () => {
    date.style.width = textWidth(date.value || 'DATE') + CH + 'px'
    const widest = Math.max(...(contact.value || 'CONTACT INFORMATION').split('\n').map(textWidth))
    contact.style.width = Math.min(BOX_MAX, widest + CH) + 'px'
    grow(contact)
    copyright.style.width = BOX_MAX + 'px'
    grow(based)
  }
  const sync = () => { by.classList.toggle('filled', !!author.value); fitTitle(); fitAuthor(); fitContact() }
  limit(title, () => lineWidth(title.value) + CH <= TITLE_MAX)
  limit(author, () => textWidth(author.value) + CH <= TITLE_MAX)
  limit(contact, () => { fitContact(); return Math.round(contact.scrollHeight / 16) <= LINES })
  limit(based, () => { grow(based); return Math.round(based.scrollHeight / 16) <= 20 })
  limit(copyright, () => textWidth(copyright.value) <= copyright.clientWidth)
  limit(date, () => textWidth(date.value) <= 2 * 96)
  for (const el of [author, contact, date, based, copyright]) el.addEventListener('input', sync)
  document.fonts?.ready.then(sync)
  root.append(
    h('div', { class: 'tp-center' }, title, h('div', { class: 'tp-byline' }, by, author)),
    based, copyright, contact, date)
  title.addEventListener('input', () => fitTitle())
  title.addEventListener('change', () => onTitle?.(title.value))   // once typing is finished
  // Enter in an empty copyright box puts in the © sign; typed text is left alone
  copyright.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return
    e.preventDefault()
    if (copyright.readOnly || copyright.value.trim()) return
    copyright.value = '©'
    copyright.setSelectionRange(copyright.value.length, copyright.value.length)
    copyright.dispatchEvent(new Event('input', { bubbles: true })) // saves it to the shared text
  })
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault() })

  // like a word processor: a click anywhere level with a line of text goes into it, at the nearer end
  root.addEventListener('mousedown', (e) => {
    if (!editable || e.button || e.target.closest('input, textarea, button')) return
    const off = (r) => Math.max(r.left - e.clientX, 0, e.clientX - r.right)
    const hit = Object.values(fields).map((el) => ({ el, r: el.getBoundingClientRect(), band: (el === author ? el.parentElement : el).getBoundingClientRect() }))   // "Written by" counts as the author's line
      .filter(({ band }) => e.clientY >= band.top && e.clientY < band.bottom)
      .sort((a, b) => off(a.r) - off(b.r))[0]
    if (!hit) return
    e.preventDefault()
    const { el, r } = hit, lines = el.value.split('\n')
    const i = Math.max(0, Math.min(lines.length - 1, Math.floor(((e.clientY - r.top) / r.height) * lines.length)))
    const start = lines.slice(0, i).reduce((n, l) => n + l.length + 1, 0)
    const pos = e.clientX < r.left + r.width / 2 ? start : start + lines[i].length
    el.focus({ preventScroll: true }); el.setSelectionRange(pos, pos)
  })

  const bound = new Map() // key -> the text its box is on. Restoring a version puts new texts in the map
  function bindAll() {
    for (const [key, el] of Object.entries(fields)) {
      if (!map.get(key) && editable) ydoc.transact(() => map.set(key, new Y.Text()), SETUP)
      const yt = map.get(key)
      if (!yt) el.readOnly = true
      else if (bound.get(key) !== yt) { bound.set(key, yt); bindText(el, yt, editable) }
    }
    sync()
  }
  map.observe(() => { bindAll() })
  map.observeDeep(() => sync()) // re-fit after edits made in the header or by others
  // Set a field from code (an import): the shared text and the box on screen both change
  function setValue(key, value) {
    const el = fields[key]
    if (!el || !editable) return
    bindAll()
    const yt = map.get(key)
    ydoc.transact(() => { yt.delete(0, yt.length); if (value) yt.insert(0, value) })
    el.value = value || ''
    if (key === 'title') onTitle?.(value || '')
    sync()
  }
  return { bindAll, setValue, refit: sync, focusTitle: () => { title.focus(); title.setSelectionRange(title.value.length, title.value.length) }, values: () => Object.fromEntries(Object.entries(fields).map(([k, el]) => [k, el.value])) }
}
