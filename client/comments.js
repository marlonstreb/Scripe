// Comments anchored to text, and the side panel listing them.

import * as Y from 'yjs'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { ySyncPluginKey, absolutePositionToRelativePosition, relativePositionToAbsolutePosition } from '@tiptap/y-tiptap'
import { h, api, fmtTime, canManage, clamp } from './util.js'
import { listSuggestions, resolveSuggestions } from './suggest.js'

const cmtKey = new PluginKey('cmtHighlights')

// Anchors are Yjs relative positions, so they follow the words around as people edit.
export function makeAnchor(state, from, to) {
  const ys = ySyncPluginKey.getState(state)
  if (!ys?.binding) return null
  const rel = (p) => Y.relativePositionToJSON(absolutePositionToRelativePosition(p, ys.type, ys.binding.mapping))
  return { from: rel(from), to: rel(to) }
}
export function anchorRange(state, anchor) {
  const ys = ySyncPluginKey.getState(state)
  if (!ys?.binding || !anchor?.from || !anchor?.to) return null
  try {
    const abs = (j) => relativePositionToAbsolutePosition(ys.doc, ys.type, Y.createRelativePositionFromJSON(j), ys.binding.mapping)
    const a = abs(anchor.from), b = abs(anchor.to)
    if (a == null || b == null) return null
    const max = state.doc.content.size
    if (anchor.line) { const $a = state.doc.resolve(Math.min(a, max)); return [$a.start(), $a.end()] }
    return [Math.min(a, b, max), Math.min(Math.max(a, b), max)]
  } catch { return null }
}

export const CommentHighlights = Extension.create({
  name: 'commentHighlights',
  addOptions() { return { store: null } },
  addProseMirrorPlugins() {
    const store = this.options.store || { comments: [], pending: null, showResolved: true }
    return [new Plugin({
      key: cmtKey,
      props: {
        decorations(state) {
          const out = []
          for (const c of store.comments) {
            if (c.resolved) continue
            const r = anchorRange(state, c.anchorObj)
            if (r && r[1] > r[0]) out.push(Decoration.inline(r[0], r[1], { class: 'cmt-hl' + (c.resolved ? ' done' : ''), 'data-cid': String(c.id) }))
          }
          if (store.pending) {
            const r = anchorRange(state, store.pending)
            if (r && r[1] > r[0]) out.push(Decoration.inline(r[0], r[1], { class: 'cmt-hl pending' }))
          }
          return out.length ? DecorationSet.create(state.doc, out) : DecorationSet.empty
        },
      },
    })]
  },
})

const repliesOf = (c) => { try { const r = JSON.parse(c.replies || '[]'); return Array.isArray(r) ? r : [] } catch { return [] } }
const canResolveFor = (role, me) => (c) => role !== 'reviewer' || c.author_email === me.email
const ICON = '<svg viewBox="0 0 24 24" width="1rem" height="1rem" fill="none" stroke="currentColor" stroke-width="0.125rem" stroke-linejoin="round" stroke-linecap="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/></svg>'

export function mountComments({ editor, scrollEl, paperCol, scriptPage, store, projectId, me, role, editable, onSuggestCount, onComments, pad = null }) {
  const view = editor.view
  const canResolve = canResolveFor(role, me)
  const left = h('div', { class: 'gutter left' }), right = h('div', { class: 'gutter right' })
  const btn = h('button', { class: 'cbtn', style: { display: 'none' }, title: 'Comment' })
  btn.innerHTML = ICON
  paperCol.append(left, right, btn)

  const cards = new Map()   // key -> {el, sig}
  let compose = null        // {el, anchor, from}
  let suggestions = []
  let mouse = { x: 0, y: 0 }
  let snapLine = null
  let raf = 0
  const replyBoxes = new Map()   // comment id -> open reply box, kept while its card is redrawn

  const colTop = () => paperCol.getBoundingClientRect().top
  const lineEls = () => [...view.dom.children].filter((c) => !c.classList.contains('pb'))

  // ---- card content ----
  function commentCard(c) {
    const replies = repliesOf(c), box = replyBoxes.get(c.id)
    const main = h('div', { class: 'cmt' + (c.resolved ? ' resolved' : ''), 'data-cid': c.id },
      h('div', { class: 'cmt-head' }, h('strong', {}, c.author_name), h('span', { class: 'cmt-time' }, fmtTime(c.created))),
      c.anchorObj ? null : (c.quote ? h('div', { class: 'cmt-quote' }, c.quote) : null),
      h('div', { class: 'cmt-body' }, c.body),
      h('div', { class: 'cmt-actions' },
        h('button', { class: 'ghost', onclick: () => openReply(c.id) }, 'Reply'),
        canResolve(c) ? h('button', { class: 'ghost', onclick: async () => { await api(`/projects/${projectId}/comments/${c.id}`, 'PATCH', { resolved: !c.resolved }); reload() } }, c.resolved ? 'Reopen' : 'Resolve') : null,
        (c.author_email === me.email || canManage(role)) ? h('button', { class: 'ghost', onclick: async () => { await api(`/projects/${projectId}/comments/${c.id}`, 'DELETE'); reload() } }, 'Delete') : null))
    return h('div', { class: 'thread' + (replies.length || box ? ' has-replies' : ''), 'data-cid': c.id },
      main, ...replies.map((r) => replyCard(c, r)), box?.el)
  }
  function replyCard(c, r) {
    return h('div', { class: 'cmt reply' + (c.resolved ? ' resolved' : '') },
      h('div', { class: 'cmt-head' }, h('strong', {}, r.author_name), h('span', { class: 'cmt-time' }, fmtTime(r.created))),
      h('div', { class: 'cmt-body' }, r.body),
      h('div', { class: 'cmt-actions' },
        h('button', { class: 'ghost', onclick: () => openReply(c.id) }, 'Reply'),
        (r.author_email === me.email || canManage(role)) ? h('button', { class: 'ghost', onclick: async () => { await api(`/projects/${projectId}/comments/${c.id}/replies/${r.id}`, 'DELETE'); reload() } }, 'Delete') : null))
  }
  function openReply(cid) {
    let box = replyBoxes.get(cid)
    if (box) return box.ta.focus()
    const ta = h('textarea', { placeholder: 'Reply' })
    let busy = false
    const close = () => { replyBoxes.delete(cid); box.el.remove(); redraw(cid) }
    const post = async () => {
      const text = ta.value.trim()
      if (!text || busy) return
      busy = true
      postBtn.disabled = true
      try {
        await api(`/projects/${projectId}/comments/${cid}/replies`, 'POST', { body: text })
        close()
        await reload()
      } catch {
        busy = false
        postBtn.disabled = false
      }
    }
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') close()
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) post()
    })
    const postBtn = h('button', { class: 'primary', onclick: post }, 'Reply')
    box = { ta, el: h('div', { class: 'cmt reply compose' }, ta, h('div', { class: 'cmt-actions' },
      postBtn, h('button', { class: 'ghost', onclick: close }, 'Cancel'))) }
    replyBoxes.set(cid, box)
    redraw(cid)
    ta.focus()
  }
  // rebuild one thread now, so its height is right when the cards are stacked
  function redraw(cid) {
    const it = cards.get('c' + cid)
    if (it) it.sig = null
    layout()
  }
  function suggestionCard(s) {
    const ids = [s.id]
    return h('div', { class: 'cmt sugcard' },
      h('div', { class: 'cmt-head' }, h('strong', {}, s.author || 'Someone'), h('span', { class: 'cmt-time' }, 'suggested')),
      ...s.ins.map(([, , t]) => h('div', { class: 'cmt-body' }, 'Add ', h('span', { class: 'sug-ins' }, t))),
      ...s.del.map(([, , t]) => h('div', { class: 'cmt-body' }, 'Delete ', h('span', { class: 'sug-del' }, t))),
      editable ? h('div', { class: 'cmt-actions' },
        h('button', { class: 'ghost', onclick: () => resolveSuggestions(view, ids, true) }, 'Accept'),
        h('button', { class: 'ghost', onclick: () => resolveSuggestions(view, ids, false) }, 'Reject')) : null)
  }

  function sync(key, sig, build) {
    let it = cards.get(key)
    if (!it || it.sig !== sig) {
      const focused = document.activeElement
      const el = build()
      if (it) it.el.replaceWith(el)
      if (focused && el.contains(focused)) focused.focus({ preventScroll: true })
      it = { el, sig, seen: true }
      cards.set(key, it)
    }
    it.seen = true
    return it.el
  }

  function xyFor(from, to) {
    const a = view.coordsAtPos(from), b = view.coordsAtPos(Math.max(from, to))
    const r = paperCol.getBoundingClientRect()
    const same = Math.abs(a.top - b.top) < 4
    const xmid = (a.left + (same ? b.right : r.right - 96)) / 2
    return { y: a.top - r.top - 4, xmid }
  }

  function layout() {
    raf = 0
    if (!paperCol.isConnected || scrollEl.offsetParent === null) return
    const r = paperCol.getBoundingClientRect()
    const room = (scrollEl.getBoundingClientRect().width - r.width) / 2
    const gw = clamp(room - 14, 150, 300)
    left.style.width = right.style.width = gw + 'px'
    const items = []
    for (const c of store.comments) {
      if (c.resolved) continue
      const rng = anchorRange(view.state, c.anchorObj)
      const el = sync('c' + c.id, JSON.stringify([c.body, c.resolved, c.anchorObj ? 1 : 0, c.replies, role]), () => commentCard(c))
      const pos = rng ? xyFor(rng[0], rng[1]) : { y: 0, xmid: r.right }
      items.push({ el, ...pos, orphan: !rng })
    }
    for (const s of suggestions) {
      const el = sync('s' + s.id, JSON.stringify([s.ins, s.del]), () => suggestionCard(s))
      items.push({ el, ...xyFor(s.from, s.from) })
    }
    if (compose) {
      const pos = xyFor(compose.from, compose.to)
      items.push({ el: compose.el, ...pos, compose: true })
    }
    for (const [k, it] of cards) if (!it.seen) { it.el.remove(); cards.delete(k) } else it.seen = false
    const sides = { left: [], right: [] }
    for (const it of items) {
      const dl = it.xmid - r.left, dr = r.right - it.xmid
      let side = it.orphan ? 'right' : (dl < dr ? 'left' : 'right')
      if (it.compose) side = compose.side || (compose.side = side)
      sides[side].push(it)
    }
    for (const [name, list] of Object.entries(sides)) {
      const gutter = name === 'left' ? left : right
      list.sort((p, q) => p.y - q.y)
      let cur = -Infinity
      for (const it of list) {
        if (it.el.parentNode !== gutter) gutter.append(it.el)
        const top = Math.max(it.y, cur + 8)
        it.el.style.top = top + 'px'
        cur = top + it.el.offsetHeight
      }
    }
    onSuggestCount?.(suggestions.length)
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(layout) }

  function refreshSuggestions() {
    suggestions = listSuggestions(view.state.doc)
    schedule()
  }
  editor.on('transaction', ({ transaction }) => { if (transaction.docChanged) suggestions = listSuggestions(view.state.doc); schedule() })
  window.addEventListener('resize', schedule)
  const sizeRO = new ResizeObserver(schedule)
  sizeRO.observe(scrollEl)

  // ---- data ----
  async function reload() {
    const { comments } = await api(`/projects/${projectId}/comments`)
    setComments(comments)
  }
  let lastSig = ''
  function setComments(list) {
    // each scratchpad (and the script, pad = null) only shows its own comments
    list = list.filter((c) => { try { return (JSON.parse(c.anchor)?.pad ?? null) === pad } catch { return pad === null } })
    const sig = JSON.stringify(list.map((c) => [c.id, c.body, c.resolved, c.anchor, c.replies]))
    if (sig === lastSig) return
    lastSig = sig
    store.comments = list.map((c) => { let a = null; try { a = c.anchor ? JSON.parse(c.anchor) : null } catch {} return { ...c, anchorObj: a } })
    view.dispatch(view.state.tr.setMeta('addToHistory', false))
    onComments?.(store.comments)
    schedule()
  }

  // ---- hover link between highlight and card ----
  view.dom.addEventListener('mouseover', (e) => {
    const hl = e.target.closest?.('.cmt-hl[data-cid]')
    cards.forEach((it) => it.el.classList.remove('hot'))
    if (hl) cards.get('c' + hl.dataset.cid)?.el.classList.add('hot')
  })
  view.dom.addEventListener('mouseleave', () => cards.forEach((it) => it.el.classList.remove('hot')))

  // ---- the comment button: sits beside the paper, snapped to the line nearest the mouse ----
  function nearestLine(y) {
    let best = null, bd = Infinity
    for (const el of lineEls()) {
      const q = el.getBoundingClientRect()
      const d = y < q.top ? q.top - y : y > q.bottom ? y - q.bottom : 0
      if (d < bd) { bd = d; best = el }
      if (d === 0) break
    }
    return best
  }
  scrollEl.addEventListener('mousemove', (e) => {
    mouse = { x: e.clientX, y: e.clientY }
    if (compose) return
    const sp = scriptPage.getBoundingClientRect()
    if (e.clientY < sp.top || e.clientY > sp.bottom || Math.abs(e.clientX - (sp.left + sp.width / 2)) > sp.width / 2 + 40) { btn.style.display = 'none'; snapLine = null; return }
    const line = nearestLine(e.clientY)
    if (!line) return
    snapLine = line
    const q = line.getBoundingClientRect()
    const pad = parseFloat(getComputedStyle(line).paddingTop) || 0
    btn.style.display = ''
    const page = paperCol.getBoundingClientRect() // sit just outside whichever page edge is nearer the mouse
    btn.style.right = 'auto'
    btn.style.left = (e.clientX > page.left + page.width / 2 ? page.width + 4 : -26) + 'px'
    btn.style.top = q.top + pad - colTop() - 4 + 'px'
  })
  scrollEl.addEventListener('mouseleave', () => { if (!compose) btn.style.display = 'none' })
  btn.addEventListener('mousedown', (e) => e.preventDefault())
  btn.addEventListener('click', () => {
    const { state } = view
    if (!state.selection.empty) return commentOn(state.selection.from, state.selection.to)
    // nothing selected: the comment is for the whole line beside the button
    const $pos = state.doc.resolve(view.posAtDOM(snapLine || lineEls()[0], 0))
    commentOn($pos.start(), $pos.end(), true)
  })

  function commentOn(from, to, line) {
    const anchor = makeAnchor(view.state, from, to)
    if (!anchor) return
    if (pad) anchor.pad = pad
    if (line) anchor.line = true
    startCompose(anchor, from, to, view.state.doc.textBetween(from, to, ' ').slice(0, 280))
  }

  function startCompose(anchor, from, to, quote) {
    cancelCompose()
    const ta = h('textarea', { placeholder: 'Comment' })
    let busy = false
    const post = async () => {
      const text = ta.value.trim()
      if (!text || busy) return
      busy = true
      postBtn.disabled = true
      ta.value = ''
      try {
        const r = await api(`/projects/${projectId}/comments`, 'POST', { body: text, quote, anchor })
        cancelCompose()
        store.comments = [...store.comments, { id: r.id, body: text, quote, author_name: me.name, author_email: me.email, created: Date.now(), resolved: 0, anchor: JSON.stringify(anchor), anchorObj: anchor }]
        view.dispatch(view.state.tr.setMeta('addToHistory', false))
        onComments?.(store.comments)
        schedule()
        lastSig = ''
        reload()
      } catch (e) {
        ta.value = text
        busy = false
        postBtn.disabled = false
      }
    }
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') cancelCompose()
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) post()
    })
    const postBtn = h('button', { class: 'primary', onclick: post }, 'Comment')
    const el = h('div', { class: 'cmt compose hot' }, ta, h('div', { class: 'cmt-actions' },
      postBtn, h('button', { class: 'ghost', onclick: cancelCompose }, 'Cancel')))
    compose = { el, from, to, anchor }
    store.pending = anchor
    view.dispatch(view.state.tr.setMeta('addToHistory', false))
    btn.style.display = 'none'
    layout()
    ta.focus()
  }
  function cancelCompose() {
    if (!compose) return
    compose.el.remove()
    compose = null
    store.pending = null
    view.dispatch(view.state.tr.setMeta('addToHistory', false))
    schedule()
  }

  reload().catch(() => {})
  refreshSuggestions()
  return { commentOn, reload, setComments, layout: schedule, refreshSuggestions, destroy() { sizeRO.disconnect(); window.removeEventListener('resize', schedule) } }
}

// The "Comments" sidebar view and its toolbar button, shared by the script and the scratchpads.
export function makeCommentBar({ sidebar, name, button, getEditor, getApi, projectId, me, role }) {
  const el = h('div', { class: 'cbar' })
  sidebar.add(name, el, button)
  let sort = 'recent', last = []
  function paint(list) {
    last = list
    button.disabled = list.length === 0
    if (!list.length && sidebar.current() === name) sidebar.close()
    const sortSel = h('select', { title: 'Order comments' }, h('option', { value: 'recent', selected: sort === 'recent' }, 'Recency'), h('option', { value: 'seq', selected: sort === 'seq' }, 'Sequential'))
    sortSel.onchange = () => { sort = sortSel.value; paint(last) }
    const pos = (c) => { const r = c.anchorObj && anchorRange(getEditor().state, c.anchorObj); return r ? r[0] : Infinity }
    const all = sort === 'seq' ? list.slice().sort((a, b) => pos(a) - pos(b) || a.id - b.id) : list.slice().reverse()
    el.replaceChildren(
      h('div', { class: 'cbar-head' }, h('strong', {}, 'Comments'), sortSel, h('span', { class: 'spacer' }), h('button', { class: 'ghost', onclick: () => sidebar.close() }, '✕')),
      ...all.filter((c) => !c.resolved).map(item),
      ...(all.some((c) => c.resolved) ? [h('div', { class: 'cbar-sub' }, 'Resolved'), ...all.filter((c) => c.resolved).map(item)] : []))
  }
  function item(c) {
    return h('div', { class: 'cbar-item' + (c.resolved ? ' done' : ''), onclick: () => getEditor().view.dom.querySelector(`[data-cid="${c.id}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }) },
        h('div', { class: 'cmt-head' }, h('strong', {}, c.author_name), h('span', { class: 'cmt-time' }, fmtTime(c.created))),
        c.quote ? h('div', { class: 'cmt-quote' }, c.quote) : null,
        h('div', { class: 'cmt-body' }, c.body),
        ...repliesOf(c).map((r) => h('div', { class: 'cbar-reply' },
          h('div', { class: 'cmt-head' }, h('strong', {}, r.author_name), h('span', { class: 'cmt-time' }, fmtTime(r.created))),
          h('div', { class: 'cmt-body' }, r.body))),
        (c.author_email === me.email || canManage(role)) ? h('button', { class: 'ghost', onclick: async (e) => { e.stopPropagation(); await api(`/projects/${projectId}/comments/${c.id}`, 'DELETE'); getApi().reload() } }, 'Delete') : null,
        c.resolved && canResolveFor(role, me)(c) ? h('button', { class: 'cbar-unres', onclick: async (e) => { e.stopPropagation(); await api(`/projects/${projectId}/comments/${c.id}`, 'PATCH', { resolved: false }); getApi().reload() } }, 'Restore') : null)
  }
  return { paint }
}
