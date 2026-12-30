// The screenplay editor: line kinds, hotkeys and Enter behaviour.

import { Editor, Node, Extension } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Text from '@tiptap/extension-text'
import Collaboration, { isChangeOrigin } from '@tiptap/extension-collaboration'
import CollaborationCaret from '@tiptap/extension-collaboration-caret'
import { Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { TextSelection } from '@tiptap/pm/state'
import * as Y from 'yjs'
import { ySyncPluginKey, absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap'
import { Pagination } from './pagination.js'
import { SuggestIns, SuggestDel, SuggestMode, hasAccepted } from './suggest.js'
import { Autofill } from './autofill.js'
import { CommentHighlights } from './comments.js'
import { estimatePages as estimateFromLines } from '../shared/layout.js'

// order and hotkeys follow Celtx for Ctrl/Cmd + 1..9; 0 is General, as in Final Draft. The rest have no hotkey.
export const KINDS = {
  scene: 'Scene Heading',
  action: 'Action',
  character: 'Character',
  dialogue: 'Dialogue',
  paren: 'Parenthetical',
  transition: 'Transition',
  shot: 'Shot',
  intercut: 'Intercut',
  subheader: 'Subheader',
  general: 'General',
  castlist: 'Cast List',
  newact: 'New Act',
  endact: 'End of Act',
}
const KIND_KEYS = Object.keys(KINDS)

// What Enter creates after each kind of line
const AFTER_ENTER = { scene: 'action', action: 'action', character: 'dialogue', paren: 'dialogue', dialogue: 'character', transition: 'scene', intercut: 'action', subheader: 'action', shot: 'action', general: 'general', castlist: 'action', newact: 'scene', endact: 'newact' }

// Extension used to be its own line type. Such lines move up onto their character's name, as "NAME (V.O.)".
// One with no name above it becomes a parenthetical, which draws its own brackets.
export function mergeExtensions(editor) {
  const tr = editor.state.tr
  const found = []
  editor.state.doc.forEach((node, pos) => { if (node.attrs.kind === 'extension') found.push(pos) })
  for (const old of found) {
    const pos = tr.mapping.map(old), node = tr.doc.nodeAt(pos), prev = tr.doc.resolve(pos).nodeBefore
    const text = node.textContent.trim(), open = text.startsWith('('), shut = text.endsWith(')')
    if (prev?.attrs.kind === 'character') {
      tr.delete(pos, pos + node.nodeSize)
      if (!text) continue
      let at = pos - 1 // the end of the name
      const add = (s) => { tr.insertText(s, at); at += s.length }
      add(open ? ' ' : ' (')
      tr.insert(at, node.content); at += node.content.size // keeps any suggestion marks
      if (!shut) add(')')
    } else {
      if (text && shut) tr.delete(pos + node.nodeSize - 2, pos + node.nodeSize - 1)
      if (open) tr.delete(pos + 1, pos + 2)
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, kind: 'paren' })
    }
  }
  if (tr.docChanged) editor.view.dispatch(tr.setMeta('addToHistory', false))
}

// Tab / Shift+Tab cycles the current line through element types. The order depends on context.
function cycleKind(cur, prev, dir) {
  let order
  // under a name, action comes last, so Tab from it goes straight back to dialogue
  if (prev === 'character' || prev === 'paren') order = ['dialogue', 'paren', 'character', 'scene', 'transition', 'intercut', 'subheader', 'shot', 'general', 'castlist', 'newact', 'endact', 'action']
  else if (prev === 'dialogue') order = ['character', 'action', 'paren', 'scene', 'transition', 'dialogue', 'intercut', 'subheader', 'shot', 'general', 'castlist', 'newact', 'endact']
  else order = ['action', 'character', 'scene', 'transition', 'dialogue', 'paren', 'intercut', 'subheader', 'shot', 'general', 'castlist', 'newact', 'endact']
  const i = order.indexOf(cur)
  if (i < 0) return order[0]
  return order[(i + dir + order.length) % order.length]
}

// "MARY", "DR. LEE" or "JOE (V.O.)", but not shouted sentences, sound effects with punctuation, headings or transitions
function isCue(text) {
  const t = text.trim()
  const name = t.replace(/\s*\([^)]*\)$/, '')
  return name.length <= 40 && name.split(/\s+/).length <= 4 && /\p{L}/u.test(name) && name === name.toUpperCase() &&
    !/[!?:,;…]$|\.$|--|—$/.test(name) && !/^(INT|EXT|EST|I\/E|FADE|CUT|DISSOLVE|SMASH|THE END)\b/.test(name)
}

const suggesting = (editor) => !!editor.extensionManager.extensions.find((e) => e.name === SuggestMode.name)?.options.ctx?.on

// Changes a line's type. A parenthetical draws its own brackets, so typed ones around the whole line are removed.
function retype(tr, pos, kind) {
  const node = tr.doc.nodeAt(pos)
  tr.setNodeMarkup(pos, undefined, { ...node.attrs, kind })
  if (kind !== 'paren') return tr
  const text = node.textBetween(0, node.content.size, '', ' ')
  const m = /^(\s*\(\s*)(.*?)(\s*\)\s*)$/.exec(text)
  if (!m) return tr
  let depth = 0
  for (const c of m[2]) { if (c === '(') depth++; else if (c === ')' && --depth < 0) return tr }  // "(a) or (b)" isn't wrapped
  const start = pos + 1
  return tr.delete(start + text.length - m[3].length, start + text.length).delete(start, start + m[1].length)
}

const ScriptLine = Node.create({
  name: 'scriptLine',
  group: 'block',
  content: 'inline*',
  addAttributes() {
    return {
      kind: {
        default: 'action',
        parseHTML: (el) => el.getAttribute('data-kind') || 'action',
        renderHTML: (attrs) => ({ 'data-kind': attrs.kind, class: `sl sl-${attrs.kind}` }),
      },
    }
  },
  parseHTML() { return [{ tag: 'p[data-kind]' }] },
  renderHTML({ HTMLAttributes }) { return ['p', HTMLAttributes, 0] },
  addKeyboardShortcuts() {
    const prevKind = (state) => {
      const { $from } = state.selection
      const idx = $from.index(0)
      return idx > 0 ? state.doc.child(idx - 1).attrs.kind : null
    }
    const setKind = (kind) => ({ state, tr, dispatch }) => {
      const { $from } = state.selection
      if (dispatch) dispatch(retype(tr, $from.before(), kind))
      return true
    }
    const shortcuts = {
      Tab: () => this.editor.commands.command(({ state, tr, dispatch }) => {
        const { $from } = state.selection
        const next = cycleKind($from.parent.attrs.kind, prevKind(state), 1)
        if (dispatch) dispatch(retype(tr, $from.before(), next))
        return true
      }),
      'Shift-Tab': () => this.editor.commands.command(({ state, tr, dispatch }) => {
        const { $from } = state.selection
        const next = cycleKind($from.parent.attrs.kind, prevKind(state), -1)
        if (dispatch) dispatch(retype(tr, $from.before(), next))
        return true
      }),
      Enter: () => this.editor.commands.command(({ state, tr, dispatch }) => {
        const plain = state.selection.empty
        if (!plain) tr.deleteSelection()
        const sel = tr.selection
        const $from = sel.$from
        const node = $from.parent
        if (node.type.name !== 'scriptLine') return false
        const kind = node.attrs.kind
        // a speech that is already there: Enter under the name adds a parenthetical, and Enter after that goes to the speech
        if (plain && $from.parentOffset === node.content.size) {
          const after = $from.after()
          const next = tr.doc.nodeAt(after)
          const go = (pos) => { tr.setSelection(TextSelection.create(tr.doc, pos)); if (dispatch) dispatch(tr.scrollIntoView()); return true }
          if (kind === 'character' && node.content.size && next) {
            if (next.attrs.kind === 'paren') return go(after + next.nodeSize - 1)
            if (next.attrs.kind === 'dialogue') {
              if (!next.content.size) return go(after + 1)
              tr.insert(after, node.type.create({ kind: 'paren' }))
              return go(after + 1)
            }
          }
          if (kind === 'paren' && next?.attrs.kind === 'dialogue' && next.content.size) {
            if (node.content.size) return go(after + 1)
            const at = $from.before()
            tr.delete(at, after) // an unused parenthetical goes away again
            return go(at + 1)
          }
        }
        // Enter on an empty non-action line turns it into action text (like Final Draft / Celtx)
        if (node.content.size === 0 && kind !== 'action') {
          if (dispatch) dispatch(tr.setNodeMarkup($from.before(), undefined, { kind: 'action' }))
          return true
        }
        // splitting mid-sentence: drop the spaces around the cursor so neither line keeps a stray one
        let off = $from.parentOffset
        const text = node.textBetween(0, node.content.size, '', ' ')
        const before = text.slice(0, off).match(/ *$/)[0].length, after = text.slice(off).match(/^ */)[0].length
        if (before + after && text.slice(off + after)) {
          tr.delete($from.pos - before, $from.pos + after)
          const $at = tr.doc.resolve($from.pos - before)
          tr.split($at.pos, 1, [{ type: node.type, attrs: { kind } }])
          tr.setSelection(TextSelection.create(tr.doc, $at.pos + 2))
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        }
        const atEnd = off === node.content.size
        // a name typed in capitals on its own line becomes a character cue, with dialogue next
        // (while suggesting, only one the person has just added themselves)
        if (atEnd && kind === 'action' && isCue(node.textContent) && !(suggesting(this.editor) && hasAccepted(node))) {
          tr.setNodeMarkup($from.before(), undefined, { kind: 'character' })
          tr.split($from.pos, 1, [{ type: node.type, attrs: { kind: 'dialogue' } }])
          tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2))
          if (dispatch) dispatch(tr.scrollIntoView())
          return true
        }
        const nextKind = atEnd ? AFTER_ENTER[kind] : kind
        tr.split($from.pos, 1, [{ type: node.type, attrs: { kind: nextKind } }])
        tr.setSelection(TextSelection.create(tr.doc, $from.pos + 2))
        if (dispatch) dispatch(tr.scrollIntoView())
        return true
      }),
    }
    KIND_KEYS.slice(0, 10).forEach((k, i) => {
      shortcuts[`Mod-${(i + 1) % 10}`] = () => this.editor.commands.command(setKind(k))
    })
    return shortcuts
  },
  addProseMirrorPlugins() {
    // Typing "INT. " or "EXT. " at the start of an action line turns it into a scene heading.
    return [
      // scene numbers, FADE IN placement, and the grey band on the empty first line
      new Plugin({
        props: {
          decorations(state) {
            const decos = []
            let n = 0
            state.doc.forEach((node, pos, i) => {
              const kind = node.attrs.kind
              if (kind === 'scene') { n++; decos.push(Decoration.node(pos, pos + node.nodeSize, { 'data-snum': String(n), style: `--sn:${String(n).length}` })) }
              else if (kind === 'transition' && /^\s*fade\s+in\b/i.test(node.textContent)) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'tr-left' }))
              if (i === 0 && node.content.size === 0 && kind !== 'scene' && state.doc.childCount === 1) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'first-empty' }))
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
      // arriving on an empty line under a name (or its parenthetical) makes it dialogue
      new Plugin({
        appendTransaction: (trs, old, state) => {
          // never for people who can only read or suggest
          if (!this.editor.isEditable || suggesting(this.editor)) return null
          if (!trs.some((t) => t.selectionSet) || trs.some((t) => isChangeOrigin(t))) return null
          const { selection } = state
          const { $from } = selection
          const node = $from.parent
          if (!selection.empty || node.type.name !== 'scriptLine' || node.content.size || node.attrs.kind !== 'action' || !$from.index(0)) return null
          if (!['character', 'paren'].includes(state.doc.child($from.index(0) - 1).attrs.kind)) return null
          // only on arriving: a line the person has just changed to Action stays Action
          const was = trs.reduce((p, t) => t.mapping.map(p), old.selection.head)
          if (was > $from.before() && was < $from.after()) return null
          return state.tr.setNodeMarkup($from.before(), undefined, { kind: 'dialogue' })
        },
      }),
      new Plugin({
        appendTransaction(trs, _old, state) {
          if (!trs.some((t) => t.docChanged) || trs.some((t) => isChangeOrigin(t))) return null
          const { $from } = state.selection
          const node = $from.parent
          if (node.type.name !== 'scriptLine' || node.attrs.kind === 'scene') return null
          // only when the prefix has just appeared, so a line changed back to Action stays Action
          if (/^(INT\.\/EXT|INT|EXT|EST|I\/E)\./i.test(_old.selection.$from.parent.textContent)) return null
          const typed = $from.parentOffset === 4 && /^(INT|EXT)\./i.test(node.textContent) // the period was just typed
          if (!typed && !(node.attrs.kind === 'action' && /^(INT\.\/EXT|INT|EXT|EST|I\/E)\.\s/i.test(node.textContent))) return null
          return state.tr.setNodeMarkup($from.before(), undefined, { kind: 'scene' })
        },
      }),
    ]
  },
})

const ScriptDoc = Document.extend({ content: 'scriptLine+' })

// white text, switching to black only on pale colours
export const inkOn = (color) => {
  const n = parseInt(String(color).slice(1), 16)
  return 0.299 * (n >> 16) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) > 170 ? '#000' : '#fff'
}
// name tags fade while the mouse is within about four characters of them, so the text underneath can be read
document.addEventListener('mousemove', (e) => {
  for (const tag of document.querySelectorAll('.collaboration-carets__label')) {
    const r = tag.getBoundingClientRect()
    const reach = (tag.closest('p')?.getBoundingClientRect().width || 600) / 60 * 4 // a script line is about 60 characters wide
    tag.classList.toggle('near', Math.hypot(Math.max(r.left - e.clientX, 0, e.clientX - r.right), Math.max(r.top - e.clientY, 0, e.clientY - r.bottom)) < reach)
  }
}, { passive: true })
export const firstName = (name) => {
  const first = [...(String(name || '').trim().split(/\s+/)[0] || '?')].slice(0, 15)
  return first[0].toUpperCase() + first.slice(1).join('').toLowerCase()
}
// another person's cursor, with their name on a flag (your own cursor is never passed here)
function renderCaret(user) {
  const caret = document.createElement('span')
  caret.className = 'collaboration-carets__caret'
  caret.style.borderColor = user.color
  caret.dataset.email = user.email || ''
  const flag = document.createElement('span')
  flag.className = 'collaboration-carets__label'
  flag.contentEditable = 'false'
  flag.style.background = user.color
  flag.style.color = inkOn(user.color)
  flag.textContent = firstName(user.name)
  caret.append('\u2060', flag, '\u2060')
  return caret
}

// The shared cursor is cleared when someone clicks away, so their last place is also published as `at`
function publishPlace(editor, provider) {
  const sync = ySyncPluginKey.getState(editor.state)
  if (!sync?.binding?.mapping.size) return
  const head = absolutePositionToRelativePosition(editor.state.selection.head, sync.type, sync.binding.mapping)
  provider.awareness.setLocalStateField('at', { head: Y.relativePositionToJSON(head), t: Date.now() })
}
// where a published place is now in this copy of the script, or null
export function cursorPos(editor, place) {
  const sync = editor && ySyncPluginKey.getState(editor.state)
  if (!place?.head || !sync?.binding) return null
  const pos = relativePositionToAbsolutePosition(sync.doc, sync.type, Y.createRelativePositionFromJSON(place.head), sync.binding.mapping)
  return pos == null ? null : Math.min(pos, editor.state.doc.content.size - 1)
}

export function createScriptEditor({ element, ydoc, provider, user, editable, onSelection, onPages, onLocalEdit, suggestCtx = { on: false, author: '' }, commentStore = { comments: [], pending: null, showResolved: false } }) {
  const editor = new Editor({
    element,
    editable,
    extensions: [
      ScriptDoc,
      Text,
      ScriptLine,
      SuggestIns,
      SuggestDel,
      SuggestMode.configure({ ctx: suggestCtx }),
      Autofill,
      Pagination.configure({ onPages }),
      CommentHighlights.configure({ store: commentStore }),
      Collaboration.configure({ document: ydoc, field: 'script' }),
      CollaborationCaret.configure({ provider, user: { name: user.name, color: user.color, email: user.email }, render: renderCaret }),
    ],
    onSelectionUpdate: ({ transaction } = {}) => { onSelection?.(editor); if (transaction && !isChangeOrigin(transaction)) { publishPlace(editor, provider); onLocalEdit?.() } },
    onFocus: () => publishPlace(editor, provider),
    onUpdate: () => onSelection?.(editor),
    onCreate: () => onSelection?.(editor),
    editorProps: { attributes: { spellcheck: 'true' } },
  })
  return editor
}

// The line type that pressing Tab would switch the current line to
export function nextKind(editor) {
  const { $from } = editor.state.selection
  const idx = $from.index(0)
  const prev = idx > 0 ? editor.state.doc.child(idx - 1).attrs.kind : null
  return cycleKind($from.parent.attrs?.kind || 'action', prev, 1)
}

export function currentKind(editor) {
  const { $from } = editor.state.selection
  return $from.parent.attrs?.kind || 'action'
}

export function setCurrentKind(editor, kind) {
  editor.commands.command(({ state, tr, dispatch }) => {
    const { $from } = state.selection
    if (dispatch) dispatch(retype(tr, $from.before(), kind))
    return true
  })
  editor.commands.focus()
}

export function scriptLines(editor) {
  const lines = []
  editor.state.doc.forEach((n) => {
    let text = ''
    n.forEach((c) => { if (!c.marks.some((m) => m.type.name === 'suggestDel')) text += c.text || '' })
    lines.push({ kind: n.attrs.kind, text })
  })
  return lines
}

export const estimatePages = estimateFromLines

export function toFountain(lines, tp = {}) {
  const out = []
  const meta = [['Title', tp.title], ['Author', tp.author], ['Contact', tp.contact], ['Source', tp.based], ['Copyright', tp.copyright], ['Draft date', tp.date]]
  for (const [k, v] of meta) if (v && v.trim()) out.push(v.trim().includes('\n') ? `${k}:\n    ${v.trim().replace(/\n/g, '\n    ')}` : `${k}: ${v.trim()}`)
  if (out.length) out.push('')
  let cue = false      // was the last thing written a character name? an extension then belongs on that same line
  lines.forEach((l) => {
    const t = l.text
    if (!t.trim()) return
    const onCue = cue
    cue = l.kind === 'character'
    const paren = `(${t.trim().replace(/^\(|\)$/g, '')})`
    switch (l.kind) {
      // other apps only read INT, EXT and so on as a heading when a stop, slash or space follows (not INTERROGATION ROOM)
      case 'scene': out.push('', /^(INT|EXT|EST|I\/E)[.\/\s]/i.test(t) ? t.toUpperCase() : '.' + t.toUpperCase()); break
      case 'character': out.push('', t.toUpperCase()); break
      case 'paren': out.push(paren); break
      case 'extension':
        if (onCue) { out[out.length - 1] += ' ' + paren.toUpperCase(); cue = true } else out.push(paren)
        break
      case 'newact': case 'endact': out.push('', `> ${t.toUpperCase()} <`); break // Fountain's centred text
      case 'castlist': out.push('', t.toUpperCase()); break
      case 'intercut': case 'shot': out.push('', t.toUpperCase()); break
      case 'subheader': out.push('', `_${t.toUpperCase()}_`); break
      case 'dialogue': out.push(t); break
      case 'transition': out.push('', '> ' + t.toUpperCase()); break
      default: out.push('', t)
    }
  })
  return out.join('\n').trim() + '\n'
}
