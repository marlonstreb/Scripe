// Inline completion options for the line being typed.

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { contdLines } from '../shared/contd.js'

const key = new PluginKey('autofill')
const MIN_USES = 1
// always on offer, whether or not they have been typed yet
const DEF_EXTS = ['(V.O.)', '(O.S.)', '(O.C.)', '(FILTERED)', '(ON SCREEN)']
const DEF_TRANS = ['CUT TO:', 'FADE IN:', 'FADE OUT.', 'DISSOLVE TO:', 'SMASH CUT TO:', 'MATCH CUT TO:', 'JUMP CUT TO:', 'FADE TO BLACK.']
const DEF_HEADS = ['INT. ', 'EXT. ', 'INT./EXT. ']
const DEF_TIMES = ['DAY', 'NIGHT', 'MORNING', 'AFTERNOON', 'EVENING', 'DAWN', 'DUSK', 'CONTINUOUS', 'LATER', 'MOMENTS LATER', 'SAME']
const HEAD = /^(INT\.\/EXT\.|INT\.|EXT\.|I\/E\.|EST\.)\s*/i

function bump(map, k) { map.set(k, (map.get(k) || 0) + 1) }

function buildIndex(doc, skip) {
  const names = new Map(), exts = new Map(), trans = new Map(), heads = new Map(), locs = new Map()
  DEF_EXTS.forEach((e) => exts.set(e, 1))
  DEF_TRANS.forEach((e) => trans.set(e, 1))
  doc.forEach((n, _o, i) => {
    if (i === skip) return   // the line being typed does not count
    const t = n.textContent.trim().toUpperCase().replace(/\s+/g, ' ')
    if (!t) return
    switch (n.attrs.kind) {
      case 'character': {
        const nxt = i + 1 < doc.childCount ? doc.child(i + 1).attrs.kind : null
        if (!['dialogue', 'paren', 'extension'].includes(nxt)) break   // only names that were actually used for dialogue
        const m = /^(.*?)\s*(\([^)]*\))\s*$/.exec(t)
        if (m) { if (m[1]) bump(names, m[1]); if (!/CONT/.test(m[2])) bump(exts, m[2]) } else bump(names, t)
        break
      }
      case 'extension': bump(exts, /^\(/.test(t) ? t : `(${t})`); break
      case 'transition': bump(trans, t); break
      case 'scene': {
        bump(heads, t)
        const h = HEAD.exec(t)
        if (h) { const loc = t.slice(h[0].length).split(/\s+-\s+/)[0]; if (loc) bump(locs, h[0].trim().toUpperCase() + ' ' + loc) }
        break
      }
    }
  })
  return { names, exts, trans, heads, locs }
}

function ranked(map, prefix, min = MIN_USES) {
  return [...map].filter(([k, c]) => c >= min && k.startsWith(prefix) && k !== prefix).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k)
}

// Returns { typed, options:[full replacement text], exact, pos } for the line the caret is at the end of, or null.
// exact: what is typed is already a known entry, so Enter keeps it unless an option has been picked with the arrows.
function suggest(state, index) {   // index(skipLineIndex) builds the word lists
  const sel = state.selection
  if (!sel.empty) return null
  const $p = sel.$from
  const node = $p.parent
  if (node.type.name !== 'scriptLine' || $p.parentOffset !== node.content.size) return null
  const raw = node.textContent
  const typed = raw.toUpperCase()
  const kind = node.attrs.kind
  if (!typed.trim()) return null
  const idx = index($p.index(0))
  const exact = !!{ character: idx.names, transition: idx.trans, scene: idx.heads }[kind]?.has(typed.trimStart().replace(/\s+/g, ' '))
  let options = []
  if (kind === 'action') {
    if (/^(INT|EXT)\.?$/.test(typed)) options = DEF_HEADS
    else if ('FADE IN:'.startsWith(typed)) options = ['FADE IN:']
  } else if (kind === 'character') {
    const m = /\(([^)]*)$/.exec(typed)
    if (m) {
      const at = typed.length - m[0].length
      options = ranked(idx.exts, m[0]).map((e) => typed.slice(0, at) + e)
    } else if (/\S\s$/.test(typed)) options = ranked(idx.exts, '').map((e) => typed + e)
    else options = ranked(idx.names, typed)
  } else if (kind === 'transition') {
    options = ranked(idx.trans, typed)
  } else if (kind === 'scene') {
    const norm = typed.replace(/\s+/g, ' ')
    const h = HEAD.exec(norm)
    if (norm.includes(' - ')) {
      const base = norm.slice(0, norm.lastIndexOf(' - ') + 3)
      options = [...ranked(idx.heads, norm), ...DEF_TIMES.map((t) => base + t)]
    } else if (h) {
      const locKey = h[0].trim() + ' ' + norm.slice(h[0].length)
      options = [...ranked(idx.locs, locKey).map((l) => l + ' - '), ...ranked(idx.heads, norm)]
      if (norm.length > h[0].length) options.push(norm + ' - DAY', norm + ' - NIGHT')
    } else options = DEF_HEADS
    options = [...new Set(options)]
  }
  options = options.filter((o) => o.toUpperCase().startsWith(typed.toUpperCase()) && o.length > typed.length).slice(0, 5)
  return options.length ? { typed: raw, options, exact, pos: $p.pos } : null
}
// the option Enter would take, or -1 for none. An arrow key's choice only counts for the text it was made on.
const chosen = (st, cur) => (st.typed === cur.typed ? st.active : cur.exact ? -1 : 0)

// Puts the chosen option on the line. FADE IN: typed on an action line also makes it a transition.
function accept(view, cur, pick) {
  const { $from } = view.state.selection
  const rest = pick.slice(cur.typed.length), from = $from.pos
  if (pick === 'FADE IN:' && $from.parent.attrs.kind === 'action') {
    const suggested = view.someProp('handleTextInput', (f) => f(view, from, from, rest)) // true when Suggesting mode took it
    const tr = view.state.tr
    if (!suggested) tr.insertText(pick, $from.start(), $from.end())
    view.dispatch(tr.setNodeMarkup($from.before(), undefined, { kind: 'transition' }))
    return
  }
  if (!view.someProp('handleTextInput', (f) => f(view, from, from, rest))) view.dispatch(view.state.tr.insertText(rest, from))
}

export const Autofill = Extension.create({
  name: 'autofill',
  priority: 1000,
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: { init: () => ({ dismissed: '' }), apply: (tr, v) => tr.getMeta(key) || v }, // { typed, active, dismissed }
      props: {
        decorations(state) {
          const lines = [], spots = []
          state.doc.forEach((n, pos) => { lines.push({ kind: n.attrs.kind, text: n.textContent }); spots.push([pos, pos + n.nodeSize]) })
          return DecorationSet.create(state.doc, [...contdLines(lines)].map((i) => Decoration.node(...spots[i], { class: 'contd' })))
        },
        handleKeyDown(view, e) {
          const cur = view.__autofill
          if (!cur) return false
          const st = key.getState(view.state)
          if (e.key === 'Enter' && e.shiftKey) {
            // ignore the suggestion and do what Enter would have done
            view.__autofill = null
            view.dispatch(view.state.tr.setMeta(key, { dismissed: cur.typed }))
            view.someProp('handleKeyDown', (f) => f(view, new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter' })))
            return true
          }
          if (e.key === 'Enter') {
            const at = chosen(st, cur)
            if (at < 0) return false // JOHN stays JOHN, even with a JOHNSON in the script
            accept(view, cur, cur.options[at] || cur.options[0])
            return true
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            const n = cur.options.length, at = chosen(st, cur)
            view.dispatch(view.state.tr.setMeta(key, { ...st, typed: cur.typed, active: e.key === 'ArrowDown' ? (at + 1) % n : at > 0 ? at - 1 : n - 1 }))
            return true
          }
          if (e.key === 'Escape') {
            view.dispatch(view.state.tr.setMeta(key, { dismissed: cur.typed }))
            return true
          }
          return false
        },
      },
      view(view) {
        const box = document.createElement('div')
        box.className = 'autofill'
        box.style.display = 'none'
        document.body.append(box)
        let cached = { doc: null, idx: null }
        const index = (skip) => {
          if (cached.doc !== view.state.doc || cached.skip !== skip) cached = { doc: view.state.doc, skip, idx: buildIndex(view.state.doc, skip) }
          return cached.idx
        }
        const hide = () => { view.__autofill = null; box.style.display = 'none' }
        const refresh = () => {
          if (!view.hasFocus() || !view.editable) return hide()
          const st = key.getState(view.state)
          const s = suggest(view.state, index)
          if (!s || s.typed === st.dismissed) return hide()
          view.__autofill = s
          const c = view.coordsAtPos(s.pos)
          box.replaceChildren(...s.options.map((o, i) => {
            const d = document.createElement('div')
            d.className = 'af-item' + (i === chosen(st, s) ? ' on' : '')
            d.textContent = o
            d.onmousedown = (ev) => { ev.preventDefault(); accept(view, s, o); view.focus() }
            return d
          }))
          box.style.display = 'block'
          box.style.left = Math.min(c.left, window.innerWidth - 300) + 'px'
          box.style.top = c.bottom + 4 + 'px'
        }
        view.dom.addEventListener('blur', hide)
        return { update: refresh, destroy() { box.remove(); view.dom.removeEventListener('blur', hide) } }
      },
    })]
  },
})
