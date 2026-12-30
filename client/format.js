// Scratchpad formatting: marks, bullets and the toolbar. The editor's own shared history undoes all of it.
import { Extension, Mark } from '@tiptap/core'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { h } from './util.js'

const simple = (name, tag, key) => Mark.create({ name, parseHTML: () => [{ tag }], renderHTML: () => [tag, 0], addKeyboardShortcuts() { return { [key]: () => this.editor.commands.toggleMark(name) } } })
const colored = (name, css, tag) => Mark.create({
  name,
  addAttributes: () => ({ color: { default: null, parseHTML: (el) => el.style[css], renderHTML: (a) => ({ style: `${css === 'color' ? 'color' : 'background-color'}:${a.color}` + (css === 'color' ? ' !important' : ';color:#000 !important') }) } }),
  parseHTML: () => [{ tag: `span[data-${name}]` }],
  renderHTML: ({ HTMLAttributes }) => [tag, { ...HTMLAttributes, ['data-' + name]: '' }, 0],
})
const Bullet = Extension.create({
  name: 'bullet',
  addGlobalAttributes: () => [{ types: ['paragraph'], attributes: { bullet: { default: false, parseHTML: (el) => el.hasAttribute('data-bullet'), renderHTML: (a) => (a.bullet ? { 'data-bullet': '' } : {}) } } }],
})
export const FORMAT = [simple('bold', 'strong', 'Mod-b'), simple('italic', 'em', 'Mod-i'), simple('underline', 'u', 'Mod-u'), colored('highlight', 'backgroundColor', 'span'), colored('textColor', 'color', 'span'), Bullet]

export function formatBar(getEditor, editable) {
  const run = (fn) => { const e = getEditor(); if (e && editable) fn(e.chain().focus()).run() }
  const button = (text, title, fn) => h('button', { class: 'fmt', title, disabled: !editable, onmousedown: (e) => e.preventDefault(), onclick: () => run(fn) }, text)
  let ed = null, painted = null // painted: the selection that was just recoloured
  const onPick = (type, color) => {
    const { from, to, empty } = ed.state.selection
    if (empty || !color) return
    const types = painted && painted.from === from && painted.to === to ? painted.types : new Set()
    painted = { from, to, types: types.add(type) }
  }
  const controls = [colorControl(getEditor, editable, 'highlight', 'Highlight color', 'None', onPick), colorControl(getEditor, editable, 'textColor', 'Font color', 'Automatic', onPick)]
  const el = h('div', { class: 'fmt-bar' },
    button('B', 'Bold', (c) => c.toggleMark('bold')), button('I', 'Italic', (c) => c.toggleMark('italic')), button('U', 'Underline', (c) => c.toggleMark('underline')),
    button('• List', 'Bullets', (c) => c.updateAttributes('paragraph', { bullet: !getEditor().getAttributes('paragraph').bullet })),
    ...controls.map((c) => c.el))
  el.bind = (editor) => {
    ed = editor
    editor.on('transaction', ({ transaction }) => {
      if (painted && transaction.docChanged) painted = { ...painted, from: transaction.mapping.map(painted.from), to: transaction.mapping.map(painted.to) }
      const { from, to, empty } = editor.state.selection
      if (painted && (from !== painted.from || to !== painted.to)) {
        const p = painted
        painted = null
        // deselecting at the edge of freshly coloured text goes back to the default
        if (empty && (from === p.from || from === p.to)) {
          const tr = editor.state.tr
          p.types.forEach((t) => tr.removeStoredMark(editor.schema.marks[t]))
          editor.view.dispatch(tr)
        }
      }
      controls.forEach((c) => c.paint(editor))
    })
    controls.forEach((c) => c.paint(editor))
  }
  return el
}

const GRAYS = ['#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff']
const BRIGHT = ['#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff']
const mix = (hex, to, t) => '#' + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - t) + to * t).toString(16).padStart(2, '0')).join('')
const SHADES = [[255, .75], [255, .55], [255, .35], [0, .2], [0, .4], [0, .6]].flatMap(([to, t]) => BRIGHT.map((c) => mix(c, to, t)))
const toHex = (c) => {
  const m = /^rgb\((\d+), *(\d+), *(\d+)/.exec(c || '')
  return m ? '#' + m.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('') : (c || '').toLowerCase()
}
const PEN = '<svg viewBox="0 0 24 24" width="1rem" height="1rem" fill="none" stroke="currentColor" stroke-width="0.125rem" stroke-linejoin="round" aria-hidden="true"><path d="M9 11l-4 4v4h4l4-4M9 11l7-7 4 4-7 7M9 11l4 4"/></svg>'

// the colour the next typed character will get ('' = default)
function typingColor(editor, mark) {
  const { storedMarks, selection: { $from, $to, empty } } = editor.state
  const marks = storedMarks || (empty ? $from.marks() : $from.marksAcross($to)) || []
  return toHex(marks.find((m) => m.type.name === mark)?.attrs.color)
}

function colorControl(getEditor, editable, mark, title, noneLabel, onPick) {
  let pop = null
  const custom = []
  const icon = h('span', { class: 'cc-icon' }, mark === 'highlight' ? '' : 'A')
  if (mark === 'highlight') icon.innerHTML = PEN
  const bar = h('span', { class: 'ink-bar ' + (mark === 'highlight' ? 'ink-hl' : 'ink-text') })
  const keep = (e) => e.preventDefault() // never take focus, so the text selection stays
  const btn = h('button', { class: 'fmt cc-btn', title, 'aria-label': title, disabled: !editable, onmousedown: keep, onclick: () => (pop ? close() : open()) }, icon, bar)
  const input = h('input', { type: 'color', value: '#000000', class: 'cc-input', onchange: () => { if (!custom.includes(input.value)) custom.push(input.value); pick(input.value) } })

  function pick(color) {
    const editor = getEditor()
    close()
    if (!editor || !editable) return
    const undo = yUndoPluginKey.getState(editor.state)?.undoManager
    undo?.stopCapturing() // each colour change is its own undo step
    onPick(mark, color)
    const chain = editor.chain().focus()
    ;(color ? chain.setMark(mark, { color }) : chain.unsetMark(mark)).run()
    undo?.stopCapturing()
  }
  const outside = (e) => { if (!pop?.contains(e.target) && !btn.contains(e.target)) close() }
  const esc = (e) => { if (e.key === 'Escape') close() }
  function close() {
    pop?.remove(); pop = null
    document.removeEventListener('pointerdown', outside, true)
    document.removeEventListener('keydown', esc)
  }
  function open() {
    const editor = getEditor(), now = editor ? typingColor(editor, mark) : ''
    const swatch = (c) => h('button', { class: 'cc-sw' + (c === now ? ' on' : '') + (parseInt(c.slice(3, 5), 16) > 150 ? ' pale' : ''), style: { background: c }, title: c, 'aria-label': c, 'aria-pressed': String(c === now), onclick: () => pick(c) }, c === now ? '✓' : '')
    const grid = (list) => h('div', { class: 'cc-grid' }, ...list.map(swatch))
    pop = h('div', { class: 'cc-pop', onmousedown: keep },
      h('button', { class: 'cc-none', onclick: () => pick(null) }, (now ? '' : '✓ ') + noneLabel),
      grid(GRAYS), grid(BRIGHT), grid(SHADES),
      h('div', { class: 'cc-label' }, 'Custom'),
      h('div', { class: 'cc-grid' }, ...custom.map(swatch), h('button', { class: 'cc-sw cc-add', title: 'Custom color', 'aria-label': 'Custom color', onclick: () => input.click() }, '+')),
      input)
    document.body.append(pop)
    const r = btn.getBoundingClientRect()
    pop.style.top = r.bottom + 6 + 'px'
    pop.style.left = Math.max(8, Math.min(r.left, innerWidth - pop.offsetWidth - 8)) + 'px'
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', esc)
  }
  return { el: btn, paint: (editor) => { bar.style.background = typingColor(editor, mark) } }
}
