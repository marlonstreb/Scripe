// Find and replace for whichever tab the "Find..." button sits on: editors (screenplay, scratchpad) and plain text boxes.
import { h } from './util.js'

const FIELDS = '.ProseMirror, textarea, input:not([type]), input[type="text"]'
// toolbars hold controls, comments aren't the writing, and the page header repeats the title on every page
const SKIP = '.script-toolbar, .hdr, .cmt, .find-win'
const opts = { matchCase: false, wholeWord: false, keepCase: false }
let open = null // only one window at a time

const isWord = (c) => !!c && /[\p{L}\p{N}_]/u.test(c)
const caps = (el) => getComputedStyle(el).textTransform === 'uppercase'
// lowercasing one character at a time keeps positions lined up (a few letters grow when lowercased)
const fold = (s) => Array.from(s, (c) => (c.toLowerCase().length === c.length ? c.toLowerCase() : c)).join('')

function indexes(text, query) {
  const hay = opts.matchCase ? text : fold(text), needle = opts.matchCase ? query : fold(query)
  const out = []
  for (let i = hay.indexOf(needle); needle && i >= 0; i = hay.indexOf(needle, i + needle.length)) {
    if (opts.wholeWord && (isWord(hay[i - 1]) || isWord(hay[i + needle.length]))) continue
    out.push(i)
  }
  return out
}

// "Transfer case": the replacement takes on the capitals of what it replaces
function withCase(found, next) {
  if (!opts.keepCase || !next || found.toLowerCase() === found.toUpperCase()) return next
  if (found === found.toLowerCase()) return next.toLowerCase()
  if (found === found.toUpperCase() && found.replace(/[^\p{L}]/gu, '').length > 1) return next.toUpperCase()
  const first = (s) => s.replace(/\p{L}/u, (c) => c.toUpperCase())
  const words = found.match(/\p{L}[\p{L}'’]*/gu) || []
  if (words.length > 1 && words.every((w) => w[0] === w[0].toUpperCase())) return next.replace(/\p{L}[\p{L}'’]*/gu, first)
  return found.match(/\p{L}/u)?.[0] === found.match(/\p{L}/u)?.[0].toUpperCase() ? first(next) : next
}

// every match in the tab, in the order the fields appear
function search(pane, query) {
  const out = []
  if (!query) return out
  for (const el of pane.querySelectorAll(FIELDS)) {
    if (el.closest(SKIP) || !el.getClientRects().length) continue
    const view = el.editor?.view
    if (!view) {
      const shown = caps(el) ? el.value.toUpperCase() : el.value
      for (const i of indexes(shown, query)) out.push({ el, from: i, to: i + query.length, text: el.value.slice(i, i + query.length), editable: !el.readOnly })
      continue
    }
    view.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return true
      // the line's text with struck-out suggestions left out, and each character's place in the document
      let text = ''
      const at = []
      node.forEach((child, offset) => {
        if (!child.isText || child.marks.some((m) => m.type.name === 'suggestDel')) return
        for (let k = 0; k < child.text.length; k++) at.push(pos + 1 + offset + k)
        text += child.text
      })
      const dom = view.nodeDOM(pos)
      const shown = dom?.nodeType === 1 && caps(dom) ? text.toUpperCase() : text
      for (const i of indexes(shown, query)) out.push({ el, view, from: at[i], to: at[i + query.length - 1] + 1, text: text.slice(i, i + query.length), editable: view.editable })
      return false
    })
  }
  return out
}

// swap the given matches for the replacement, last first so earlier positions stay put
function change(matches, replacement) {
  const byField = new Map()
  for (const m of matches) if (m.editable) byField.set(m.el, [...(byField.get(m.el) || []), m])
  let n = 0
  for (const [el, list] of byField) {
    n += list.length
    const view = list[0].view
    if (!view) {
      let value = el.value
      for (const m of [...list].reverse()) value = value.slice(0, m.from) + withCase(m.text, replacement) + value.slice(m.to)
      el.value = el.maxLength > 0 ? value.slice(0, el.maxLength) : value
      el.dispatchEvent(new Event('input', { bubbles: true })) // the same path as typing, so it saves and syncs
      continue
    }
    for (const m of [...list].reverse()) {
      const text = withCase(m.text, replacement)
      // going through the editor's own typing handlers means suggestion mode records it as a suggestion
      if (text) {
        if (!view.someProp('handleTextInput', (f) => f(view, m.from, m.to, text))) view.dispatch(view.state.tr.insertText(text, m.from, m.to))
      } else {
        const Selection = view.state.selection.constructor
        view.dispatch(view.state.tr.setSelection(Selection.create(view.state.doc, m.from, m.to)))
        if (!view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Delete' })))) view.dispatch(view.state.tr.delete(m.from, m.to))
      }
    }
  }
  return n
}

// where a match sits on screen inside a plain text box, measured with a hidden copy of the box's text
function boxRects(m) {
  const { el } = m, cs = getComputedStyle(el), area = el.tagName === 'TEXTAREA'
  const copy = h('div', {})
  for (const p of ['boxSizing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth',
    'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'textAlign', 'textTransform', 'textIndent', 'wordSpacing']) copy.style[p] = cs[p]
  Object.assign(copy.style, { position: 'fixed', left: '0', top: '0', visibility: 'hidden', borderStyle: 'solid', width: el.offsetWidth + 'px', whiteSpace: area ? 'pre-wrap' : 'pre', overflowWrap: 'break-word' })
  const mark = h('span', {}, el.value.slice(m.from, m.to))
  copy.append(el.value.slice(0, m.from), mark, el.value.slice(m.to))
  document.body.append(copy)
  if (area) el.scrollTop = Math.max(0, mark.offsetTop - el.clientHeight / 2); else el.scrollLeft = Math.max(0, mark.offsetLeft - el.clientWidth / 2)
  const box = el.getBoundingClientRect(), scale = box.width / (el.offsetWidth || 1) // zoomed pages and boards
  const rects = [...mark.getClientRects()].map((r) => ({
    left: box.left + (r.left - el.scrollLeft) * scale,
    top: area ? box.top + (r.top - el.scrollTop) * scale : box.top + (box.height - r.height * scale) / 2,
    width: r.width * scale, height: r.height * scale,
  }))
  copy.remove()
  return rects
}
function editorRects(m) {
  const range = document.createRange(), a = m.view.domAtPos(m.from, 1), b = m.view.domAtPos(m.to, -1)
  range.setStart(a.node, a.offset); range.setEnd(b.node, b.offset)
  return [...range.getClientRects()]
}

function openWindow(button, pane) {
  const marks = h('div', { class: 'find-marks' })
  const find = h('input', { type: 'text', placeholder: 'Find', 'aria-label': 'Find', spellcheck: false })
  const repl = h('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: false })
  const count = h('span', { class: 'find-count', role: 'status' })
  let index = -1, current = null

  const draw = () => {
    marks.replaceChildren()
    if (!current?.el.isConnected || !current.el.getClientRects().length) return
    try {
      const rects = current.view ? editorRects(current) : boxRects(current)
      marks.append(...rects.map((r) => h('i', { style: { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px' } })))
    } catch {} // the line changed under us; the next search redraws it
  }
  // show match number i (wrapping round), or just the total when i is -1
  function show(i, note) {
    const all = search(pane, find.value)
    index = all.length && i >= 0 ? i % all.length : all.length && i === -2 ? all.length - 1 : -1
    current = all[index] || null
    count.textContent = note || (!find.value ? '' : !all.length ? 'No matches' : current ? `${index + 1} of ${all.length}` : `${all.length} found`)
    if (current) {
      const target = current.view ? current.view.domAtPos(current.from, 1).node : current.el
      ;(target.nodeType === 1 ? target : target.parentElement).scrollIntoView({ block: 'center', inline: 'nearest' })
    }
    draw()
  }
  const next = () => show(index + 1)
  const prev = () => show(index > 0 ? index - 1 : -2)
  const replaceOne = () => {
    const m = search(pane, find.value)[index]
    if (!m) return next()
    if (!m.editable) return show(index, 'This text is view-only')
    const added = indexes(withCase(m.text, repl.value), find.value).length // don't land on what was just put in
    change([m], repl.value)
    show(index + added)
  }
  const replaceAll = () => {
    const n = change(search(pane, find.value), repl.value)
    show(-1, n ? `Changed ${n}` : 'Nothing to change')
  }

  const toggle = (key, label) => {
    const box = h('input', { type: 'checkbox', checked: opts[key] })
    box.onchange = () => { opts[key] = box.checked; show(-1) }
    return h('label', {}, box, label)
  }
  const btn = (label, onclick, attrs = {}) => h('button', { onclick, ...attrs }, label)
  const win = h('div', { class: 'find-win', role: 'dialog', 'aria-label': 'Find and replace' },
    h('div', { class: 'find-row' }, find, btn('↑', prev, { title: 'Previous match (Shift+Enter)', 'aria-label': 'Previous match' }), btn('↓', next, { title: 'Next match (Enter)', 'aria-label': 'Next match' }), btn('✕', () => close(), { class: 'ghost', title: 'Close (Esc)', 'aria-label': 'Close' })),
    h('div', { class: 'find-row' }, repl),
    toggle('matchCase', 'Case sensitive'), toggle('wholeWord', 'Whole words only'), toggle('keepCase', 'Transfer case'),
    h('div', { class: 'find-row find-actions' }, count, btn('Next', next), btn('Change', replaceOne), btn('Change all', replaceAll)))

  find.addEventListener('input', () => show(-1))
  find.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (e.shiftKey) prev(); else next() } })
  repl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); replaceOne() } })
  win.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close() } })

  const place = () => {
    const r = button.getBoundingClientRect()
    if (!button.isConnected || !r.width) return close()
    win.style.left = Math.max(8, Math.min(r.left, window.innerWidth - win.offsetWidth - 8)) + 'px'
    win.style.top = r.bottom + 6 + 'px'
    draw()
  }
  const scrolled = (e) => { if (!win.contains(e.target) && !e.target.matches?.('textarea, input')) draw() }
  function close() {
    win.remove(); marks.remove()
    window.removeEventListener('resize', place); document.removeEventListener('scroll', scrolled, true)
    window.removeEventListener('hashchange', close); window.removeEventListener('scripe-tab', close)
    button.classList.remove('on'); button.setAttribute('aria-expanded', 'false')
    open = null
  }
  document.body.append(marks, win)
  button.classList.add('on'); button.setAttribute('aria-expanded', 'true')
  open = { button, close }
  place()
  window.addEventListener('resize', place); document.addEventListener('scroll', scrolled, true)
  window.addEventListener('hashchange', close); window.addEventListener('scripe-tab', close)
  find.focus()
}

export function findButton() {
  const button = h('button', { 'data-find': '', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', onclick: () => {
    const same = open?.button === button
    open?.close()
    if (!same) openWindow(button, button.closest('.script-toolbar').parentElement)
  } }, 'Find...')
  return button
}
