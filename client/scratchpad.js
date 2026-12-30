// Scratchpads: free-form shared documents with tabs.

import { findButton } from './findreplace.js'
import { modeMenu } from './modemenu.js'
import { FORMAT, formatBar } from './format.js'
import * as Y from 'yjs'
import { Editor, Node } from '@tiptap/core'
import Document from '@tiptap/extension-document'
import Text from '@tiptap/extension-text'
import Collaboration from '@tiptap/extension-collaboration'
import { spellButton } from './spellcheck.js'
import { h, SETUP } from './util.js'
import { SuggestIns, SuggestDel, SuggestMode, listSuggestions, resolveSuggestions } from './suggest.js'
import { CommentHighlights, mountComments, makeCommentBar } from './comments.js'

const PadDoc = Document.extend({ content: 'paragraph+' })
const Paragraph = Node.create({
  name: 'paragraph', group: 'block', content: 'inline*',
  parseHTML: () => [{ tag: 'p' }],
  renderHTML: ({ HTMLAttributes }) => ['p', HTMLAttributes, 0],
})

const MAX = 32

// Blank shared documents ("Scratchpads"), switched between with tabs along the bottom like Google Sheets.
export function mountScratchpad(root, ydoc, editable, { sidebar, provider, projectId, me, role }) {
  const texts = ydoc.getMap('scratch')          // id -> Y.Text (the writing)
  const meta = ydoc.getMap('scratchmeta')       // 'list' -> [{ id, name }]
  let active = null
  const getList = () => (Array.isArray(meta.get('list')) ? meta.get('list') : [])
  const setList = (l) => meta.set('list', l)

  let widthWatch = null
  const panes = new Map()                       // id -> this pad's own editor, mode, comments
  const field = (id) => 'scratchdoc-' + id
  const main = h('div', { class: 'scratch-main' })
  const bottom = h('div', { class: 'scratch-tabs' })
  root.classList.add('scratch-root')
  root.append(main, bottom)

  let editing = null, nameInput = null        // the pad whose name is being typed
  function add(named, origin) {
    const list = getList()
    if (list.length >= MAX || !editable) return
    let n = 1
    while (list.some((p) => p.name === 'Scratchpad ' + n)) n++
    const id = crypto.randomUUID()
    ydoc.transact(() => { texts.set(id, new Y.Text()); setList([...list, { id, name: 'Scratchpad ' + n, created: Date.now() }]) }, origin)
    active = id
    paint()
    if (named === false) panes.get(id)?.editor.commands.focus(); else rename(id)
  }
  function remove(id) {
    const only = getList().length <= 1
    const list = getList().filter((p) => p.id !== id)
    const frag = ydoc.getXmlFragment(field(id))
    const written = frag.toArray().some((line) => line.toString().replace(/<[^>]*>/g, '').trim())
    if (written && !confirm(`Delete \u201c${getList().find((p) => p.id === id)?.name}\u201d and everything written in it?`)) return
    drop(id)
    ydoc.transact(() => { texts.delete(id); frag.delete(0, frag.length); setList(list) })
    if (only) return add(false)             // there is always one to write on: a fresh blank page
    if (active === id) active = list[0]?.id || null
    paint()
  }
  // the name turns into a text box in place, like a revision's
  function rename(id) {
    const p = getList().find((x) => x.id === id)
    if (!p || !editable) return
    let done = false
    const finish = (keep) => {
      if (done) return
      done = true
      const name = nameInput.value.trim()
      editing = nameInput = null
      if (keep && name) setList(getList().map((x) => (x.id === id ? { ...x, name } : x)))
      paint()
    }
    editing = id
    nameInput = h('input', { class: 'rev-input scratch-rename', value: p.name, maxLength: 40, 'aria-label': 'Scratchpad name', spellcheck: false })
    nameInput.onclick = (e) => e.stopPropagation()
    nameInput.onkeydown = (e) => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
      e.preventDefault(); e.stopPropagation()
      finish(e.key === 'Enter')
    }
    nameInput.onblur = () => { if (nameInput?.isConnected) finish(true) }
    paint()
    nameInput.focus()
    nameInput.select()
  }

  // pads written before this version are plain text: move that text into the editor's document once
  function migrate(id) {
    const old = texts.get(id), frag = ydoc.getXmlFragment(field(id))
    if (!editable || !old?.length || frag.length) return
    ydoc.transact(() => {
      frag.insert(0, old.toString().split('\n').map((line) => {
        const p = new Y.XmlElement('paragraph')
        if (line) p.insert(0, [new Y.XmlText(line)])
        return p
      }))
      texts.set(id, new Y.Text())
    }, SETUP)
  }

  function build(id) {
    migrate(id)
    const suggestCtx = { on: false, author: me.name, canResolve: editable }
    const store = { comments: [], pending: null, showResolved: true }
    let editor, api
    const modeSel = modeMenu({ disabled: !editable, onChange: (mode) => { suggestCtx.on = mode === 'suggest'; editor.commands.focus() } })
    const resolve = (accept) => resolveSuggestions(editor.view, listSuggestions(editor.state.doc).map((x) => x.id), accept)
    const acceptAll = h('button', { disabled: true, onclick: () => resolve(true) }, 'Accept all')
    const rejectAll = h('button', { disabled: true, onclick: () => resolve(false) }, 'Reject all')
    const commentsBtn = h('button', { disabled: true }, 'Comments')
    const bar = makeCommentBar({ sidebar, name: 'comments:' + id, button: commentsBtn, getEditor: () => editor, getApi: () => api, projectId, me, role })
    const fmt = formatBar(() => editor, editable)
    const page = h('div', { class: 'page scratch-page' }, h('i', { class: 'grime', 'aria-hidden': 'true' }))
    const col = h('div', { class: 'paper-col' }, page)
    const scroll = h('div', { class: 'script-main scratch-scroll' }, col)
    const el = h('div', { class: 'scratch-pane' },
      h('div', { class: 'script-toolbar scratch-toolbar' }, fmt, spellButton(), findButton(), h('span', { class: 'spacer' }), modeSel, acceptAll, rejectAll, commentsBtn),
      scroll)
    el.dataset.cur = 'pad:' + id
    main.append(el)
    editor = new Editor({
      element: page, editable,
      extensions: [...FORMAT, PadDoc, Paragraph, Text, SuggestIns, SuggestDel, SuggestMode.configure({ ctx: suggestCtx }),
        CommentHighlights.configure({ store }), Collaboration.configure({ document: ydoc, field: field(id) })],
      editorProps: { attributes: { spellcheck: 'true' } },
    })
    fmt.bind(editor)
    // remember the day of the last local edit (edits arriving from others are stamped by their own app)
    editor.on('update', ({ transaction }) => {
      if (!editable || !transaction.docChanged || transaction.getMeta('y-sync$')) return
      const now = Date.now(), p = getList().find((x) => x.id === id)
      if (p && new Date(p.edited || p.created || 0).toDateString() !== new Date(now).toDateString()) ydoc.transact(() => setList(getList().map((x) => (x.id === id ? { ...x, edited: now } : x))), SETUP)
    })
    api = mountComments({
      editor, scrollEl: scroll, paperCol: col, scriptPage: page, store, projectId, me, role, editable, pad: id, onComments: bar.paint,
      onSuggestCount: (n) => {
        acceptAll.disabled = rejectAll.disabled = !editable || n === 0
        acceptAll.textContent = n ? `Accept all (${n})` : 'Accept all'
        rejectAll.textContent = n ? `Reject all (${n})` : 'Reject all'
      },
    })
    return { el, editor, api }
  }
  function drop(id) {
    const p = panes.get(id)
    if (!p) return
    sidebar.remove('comments:' + id); p.api.destroy(); p.editor.destroy(); p.el.remove(); panes.delete(id)
  }

  // the longest wording that fits on one line: short dates first, then shorter words
  function fitDates(el, p) {
    if (!p.created) return void (el.textContent = 'No date')
    const year = new Date().getFullYear()
    const d = (t) => { const x = new Date(t); return `${x.getMonth() + 1}/${x.getDate()}` + (x.getFullYear() === year ? '' : `/${String(x.getFullYear()).slice(2)}`) }
    const a = d(p.edited || p.created), b = d(p.created)
    for (const text of [`Edited ${a}. Created ${b}`, `Edit ${a}. Made ${b}`, `Ed. ${a}. Cr. ${b}`]) {
      el.textContent = text
      if (el.scrollWidth <= el.clientWidth) break
    }
  }

  function paint() {
    if (!provider.isSynced) return               // wait for the shared data before creating or converting anything
    const list = getList()
    if (!list.length && editable && !meta.get('seeded')) { ydoc.transact(() => meta.set('seeded', true), SETUP); return add(false, SETUP) }  // first visit: start with one page
    if (!list.some((p) => p.id === active)) active = list[0]?.id || null
    if (editing && !list.some((p) => p.id === editing)) editing = nameInput = null
    const typing = !!nameInput && document.activeElement === nameInput
    const caret = typing ? [nameInput.selectionStart, nameInput.selectionEnd] : null
    const held = nameInput
    if (held) held.onblur = null               // rebuilding the list must not count as leaving the box
    bottom.replaceChildren(
      h('h4', {}, 'Scratchpads'),
      ...list.map((p) => h('div', { class: 'scratch-tab' + (p.id === active ? ' active' : ''), onclick: () => { if (active !== p.id) { active = p.id; paint() } } },
        p.id === editing ? nameInput : h('span', { class: 'scratch-name', title: editable ? 'Double-click to rename' : undefined, ondblclick: () => rename(p.id) }, p.name),
        h('span', { class: 'scratch-date' }),
        editable ? h('span', { class: 'scratch-x', title: 'Delete this scratchpad', onclick: (e) => { e.stopPropagation(); remove(p.id) } }, '✕') : null)),
      h('button', { class: 'scratch-add', disabled: !editable || list.length >= MAX, title: list.length >= MAX ? `Up to ${MAX} scratchpads` : 'New scratchpad', onclick: () => add(), 'aria-label': 'New scratchpad', innerHTML: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 12h12M12 6v12"/></svg>' }),
      h('span', { class: 'muted scratch-count' }, `${list.length}/${MAX}`))
    bottom.querySelectorAll('.scratch-date').forEach((el, i) => fitDates(el, list[i]))
    widthWatch ||= new ResizeObserver(() => bottom.querySelectorAll('.scratch-date').forEach((el, i) => fitDates(el, getList()[i])))
    widthWatch.observe(bottom)
    if (held && nameInput === held) {
      held.onblur = () => { if (held.isConnected) held.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })) }
      if (typing) { held.focus(); held.setSelectionRange(...caret) }
    }
    for (const id of [...panes.keys()]) if (!list.some((p) => p.id === id)) drop(id)
    if (active && !panes.has(active)) panes.set(active, build(active))
    for (const [id, p] of panes) p.el.style.display = id === active ? '' : 'none'
    panes.get(active)?.api.layout()
    // another pad's comments don't belong beside this one
    if (sidebar.current()?.startsWith('comments:') && sidebar.current() !== 'comments:' + active) sidebar.close()
  }
  meta.observe(paint)
  provider.on('synced', paint)
  paint()
  return {
    onShow() { paint(); const p = panes.get(active); p?.api.layout(); if (!editing) p?.editor.commands.focus() },
    setComments(list) { panes.forEach((p) => p.api.setComments(list)) },
    destroy() { [...panes.keys()].forEach(drop) },
  }
}
