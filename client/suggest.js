// Suggestion mode: tracked insertions and deletions that can be accepted or rejected.

import { Mark, Extension } from '@tiptap/core'
import { Plugin, Selection, TextSelection } from '@tiptap/pm/state'
import { isChangeOrigin } from '@tiptap/extension-collaboration'

const sugAttrs = {
  id: { default: null, parseHTML: (el) => el.getAttribute('data-sid'), renderHTML: (a) => ({ 'data-sid': a.id }) },
  author: { default: '', parseHTML: (el) => el.getAttribute('data-author'), renderHTML: (a) => ({ 'data-author': a.author }) },
  time: { default: 0, parseHTML: (el) => Number(el.getAttribute('data-time')) || 0, renderHTML: (a) => ({ 'data-time': a.time }) },
}
// The two marks can share text: that is somebody's pending addition which somebody else wants gone, and settling one
// leaves the other pending.
export const SuggestIns = Mark.create({
  name: 'suggestIns', inclusive: false, excludes: '',
  addAttributes: () => sugAttrs,
  parseHTML: () => [{ tag: 'ins[data-sid]' }],
  renderHTML: ({ HTMLAttributes }) => ['ins', { ...HTMLAttributes, class: 'sug-ins' }, 0],
})
export const SuggestDel = Mark.create({
  name: 'suggestDel', inclusive: false, excludes: '',
  addAttributes: () => sugAttrs,
  parseHTML: () => [{ tag: 'del[data-sid]' }],
  renderHTML: ({ HTMLAttributes }) => ['del', { ...HTMLAttributes, class: 'sug-del' }, 0],
})

const newId = () => Math.random().toString(36).slice(2, 10)

function hasMark(node, type) { return !!node && node.marks.some((m) => m.type === type) }
function mine(node, type, ctx) { return !!node && node.marks.some((m) => m.type === type && m.attrs.author === ctx.author) }

const added = (node) => node.marks.some((m) => m.type.name === 'suggestIns')
// does this line hold any text that isn't a pending addition?
export const hasAccepted = (line) => { let found = false; line.forEach((c) => { if (!added(c)) found = true }); return found }
// Do both documents read the same once pending additions are left out? Lines with nothing else in them don't count.
// The server holds reviewers to the same rule (server/reviewers.js).
function keepsText(a, b) {
  let s = 0, ea = a.childCount, eb = b.childCount
  while (s < ea && s < eb && a.child(s) === b.child(s)) s++
  while (ea > s && eb > s && a.child(ea - 1) === b.child(eb - 1)) { ea--; eb-- }
  const accepted = (doc, end) => {
    const out = []
    for (let i = s; i < end; i++) {
      const line = doc.child(i)
      let text = ''
      line.forEach((c) => { if (!added(c)) text += c.text || '' })
      if (text) out.push([line.attrs.kind || '', text])
    }
    return JSON.stringify(out)
  }
  return accepted(a, ea) === accepted(b, eb)
}

// Mark [from,to) as deleted. Text that is one of my own pending insertions is really removed instead.
function suggestDelete(tr, from, to, ctx) {
  const { suggestIns, suggestDel } = tr.doc.type.schema.marks
  const id = newId(), attrs = { id, author: ctx.author, time: Date.now() }
  const real = []
  tr.doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isText) return
    const a = Math.max(from, pos), b = Math.min(to, pos + node.nodeSize)
    if (mine(node, suggestIns, ctx)) real.push([a, b])
    else if (!hasMark(node, suggestDel)) tr.addMark(a, b, suggestDel.create(attrs))
  })
  for (const [a, b] of real.reverse()) tr.delete(a, b)
  return real.length
}

// My own pending insertion touching this spot (or ending the line above), so new typing joins it.
// Read from the document itself, so it holds when positions shift or a message runs over several lines.
function openRun(doc, at, type, ctx) {
  const $at = doc.resolve(at)
  const open = (node) => node?.marks.find((m) => m.type === type && m.attrs.author === ctx.author && Date.now() - m.attrs.time < 1800000)
  const near = open($at.nodeBefore) || open($at.nodeAfter)
  if (near || $at.parentOffset > 0) return near
  for (let p = $at.before(); p > 0;) {
    const line = doc.resolve(p).nodeBefore
    if (line.content.size) return open(line.lastChild)
    p -= line.nodeSize
  }
}

export function suggestInsert(view, from, to, text, ctx) {
  const { suggestIns } = view.state.schema.marks
  const tr = view.state.tr
  if (from !== to) suggestDelete(tr, from, to, ctx)
  const at = tr.mapping.map(to)
  // the same mark object keeps the whole run as one piece of text
  const mark = openRun(tr.doc, at, suggestIns, ctx) || suggestIns.create({ id: newId(), author: ctx.author, time: Date.now() })
  tr.replaceWith(at, at, view.state.schema.text(text, [mark]))
  tr.setSelection(TextSelection.create(tr.doc, at + text.length))
  view.dispatch(tr.scrollIntoView())
}

export const SuggestMode = Extension.create({
  name: 'suggestMode',
  priority: 900,
  addOptions() { return { ctx: null } },
  addProseMirrorPlugins() {
    const ctx = this.options.ctx || { on: false, author: '' }
    return [new Plugin({
      // Whatever tries it (a drop, another line type, joining or splitting lines), text that is already in the script
      // stays as it is while suggesting. Edits made on purpose, like accepting a suggestion, are marked 'direct'.
      filterTransaction: (tr, state) => !ctx.on || !tr.docChanged || isChangeOrigin(tr) || !!tr.getMeta('direct') || keepsText(state.doc, tr.doc),
      props: {
        handleTextInput(view, from, to, text) {
          if (!ctx.on) return false
          suggestInsert(view, from, to, text, ctx)
          return true
        },
        handlePaste(view, event) {
          if (!ctx.on) return false
          const text = (event.clipboardData?.getData('text/plain') || '').replace(/\r?\n/g, ' ')
          if (!text) return true
          const { from, to } = view.state.selection
          suggestInsert(view, from, to, text, ctx)
          return true
        },
        // text dragged here is an addition, and where it was dragged from becomes a suggested deletion
        handleDrop(view, event, slice, moved) {
          if (!ctx.on) return false
          const at = view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos
          const text = slice.content.textBetween(0, slice.content.size, ' ')
          const { from, to } = view.state.selection
          if (at === undefined || !text || !view.state.doc.resolve(at).parent.inlineContent || (moved && at >= from && at <= to)) return true
          const { tr, schema } = view.state
          if (moved) suggestDelete(tr, from, to, ctx)
          const spot = tr.mapping.map(at)
          view.dispatch(tr.replaceWith(spot, spot, schema.text(text, [schema.marks.suggestIns.create({ id: newId(), author: ctx.author, time: Date.now() })])))
          return true
        },
        handleKeyDown(view, e) {
          if (ctx.on && e.key === 'Enter' && !view.state.selection.empty) {
            // strike the highlighted text, then let Enter start its new line after it
            const { from, to } = view.state.selection, { tr } = view.state
            suggestDelete(tr, from, to, ctx)
            view.dispatch(tr.setSelection(Selection.near(tr.doc.resolve(tr.mapping.map(to)), -1)))
            return false
          }
          if (!ctx.on || (e.key !== 'Backspace' && e.key !== 'Delete')) return false
          const { state } = view
          const { suggestDel } = state.schema.marks
          let { from, to, empty, $from } = state.selection
          const back = e.key === 'Backspace'
          if (empty) {
            const off = $from.parentOffset, block = $from.parent, start = $from.start()
            if (back ? off === 0 : off === block.content.size) return false // joining lines is not tracked
            const text = block.textContent
            const word = e.ctrlKey || e.altKey || e.metaKey
            let a = from, b = from
            if (back) {
              let n = 1
              if (word) { const m = /\s*\S+\s*$|\s+$/.exec(text.slice(0, off)); n = m ? m[0].length : 1 }
              a = from - n
              while (a > start && hasMark(state.doc.nodeAt(a), suggestDel)) a--   // step over text that is already struck
            } else {
              let n = 1
              if (word) { const m = /^\s*\S+\s*|^\s+/.exec(text.slice(off)); n = m ? m[0].length : 1 }
              b = from + n
            }
            from = a; to = b
          }
          const tr = state.tr
          suggestDelete(tr, from, to, ctx)
          const at = back ? from : to
          tr.setSelection(TextSelection.create(tr.doc, Math.min(tr.mapping.map(at), tr.doc.content.size - 1)))
          view.dispatch(tr.scrollIntoView())
          return true
        },
        handleDOMEvents: {
          click(view, e) {
            const el = e.target.closest?.('ins.sug-ins')
            if (el && ctx.canResolve && view.state.selection.empty) openPop(view, el.getAttribute('data-sid'), e.clientX, e.clientY)
            return false
          },
          cut(view, e) {
            if (!ctx.on) return false
            const { from, to, empty } = view.state.selection
            if (empty) return false
            e.preventDefault()
            e.clipboardData?.setData('text/plain', view.state.doc.textBetween(from, to, ' '))
            const tr = view.state.tr
            suggestDelete(tr, from, to, ctx)
            view.dispatch(tr)
            return true
          },
        },
      },
    })]
  },
})

// All pending suggestions grouped by id: [{id, author, time, ins:[[from,to,text]], del:[...], from}]
export function listSuggestions(doc) {
  const map = new Map()
  doc.descendants((node, pos) => {
    if (!node.isText) return
    for (const m of node.marks) {
      if (m.type.name !== 'suggestIns' && m.type.name !== 'suggestDel') continue
      const id = m.attrs.id
      if (!map.has(id)) map.set(id, { id, author: m.attrs.author, time: m.attrs.time, ins: [], del: [], from: pos })
      const s = map.get(id)
      const list = m.type.name === 'suggestIns' ? s.ins : s.del
      const prev = list[list.length - 1]
      if (prev && prev[1] === pos) { prev[1] = pos + node.nodeSize; prev[2] += node.text } else list.push([pos, pos + node.nodeSize, node.text])
    }
  })
  return [...map.values()].sort((a, b) => a.from - b.from)
}

// ---- click a suggestion: a small approve / reject box under the mouse ----
const svg = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`
let closePop = null

function openPop(view, sid, x, y) {
  closePop?.()
  const all = listSuggestions(view.state.doc)
  const s = all.find((q) => q.id === sid)
  if (!s) return
  // typing over a selection strikes the old words and adds the new ones: settle both together
  const ids = [sid, ...all.filter((q) => q.author === s.author && q.del.some(([, end]) => s.ins.some(([start]) => start === end))).map((q) => q.id)]
  const pop = document.createElement('div')
  pop.className = 'sug-pop'
  const button = (label, path, accept) => {
    const b = document.createElement('button')
    b.type = 'button'; b.title = label; b.setAttribute('aria-label', label); b.innerHTML = svg(path)
    b.className = accept ? 'ok' : 'no'
    b.onmousedown = (e) => e.preventDefault()
    b.onclick = () => { close(); resolveSuggestions(view, ids, accept) }
    return b
  }
  pop.append(button('Approve', 'M5 12.5l4.5 4.5L19 7.5', true), document.createElement('i'), button('Reject', 'M6 6l12 12M18 6L6 18', false))
  document.body.append(pop)
  // measured after adding, then centred under the pointer and kept on screen
  const r = pop.getBoundingClientRect()
  pop.style.left = Math.max(4, Math.min(x - r.width / 2, innerWidth - r.width - 4)) + 'px'
  pop.style.top = Math.min(y + 8, innerHeight - r.height - 4) + 'px'
  const outside = (e) => { if (!pop.contains(e.target)) close() }
  const key = (e) => { if (e.key === 'Escape' || !pop.contains(e.target)) close() }
  function close() {
    pop.remove(); closePop = null
    removeEventListener('pointerdown', outside, true); removeEventListener('keydown', key, true)
    removeEventListener('scroll', close, true); removeEventListener('hashchange', close)
  }
  addEventListener('pointerdown', outside, true); addEventListener('keydown', key, true)
  addEventListener('scroll', close, true); addEventListener('hashchange', close)
  closePop = close
}

export function resolveSuggestions(view, ids, accept) {
  const set = new Set(ids)
  const all = listSuggestions(view.state.doc).filter((s) => set.has(s.id))
  const { suggestIns, suggestDel } = view.state.schema.marks
  const tr = view.state.tr.setMeta('direct', true)
  const removals = []
  for (const s of all) {
    for (const [a, b] of s.ins) (accept ? tr.removeMark(a, b, suggestIns) : removals.push([a, b]))
    for (const [a, b] of s.del) (accept ? removals.push([a, b]) : tr.removeMark(a, b, suggestDel))
  }
  removals.sort((x, y) => y[0] - x[0]).forEach(([a, b]) => tr.delete(a, b))
  if (tr.docChanged || tr.steps.length) view.dispatch(tr)
}
