// Splits the script editor into printed-size pages.

import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { PAGE, KEEP_WITH_NEXT } from '../shared/layout.js'

const pagKey = new PluginKey('pagination')

function childPos(doc, i) {
  let p = 0
  for (let j = 0; j < i; j++) p += doc.child(j).nodeSize
  return p
}

function breakEl(b, num) {
  const topH = PAGE.TOP - b.pad
  const fillH = b.H - PAGE.GAP - topH
  const el = document.createElement('div')
  el.className = 'pb'
  el.contentEditable = 'false'
  el.style.height = b.H + 'px'
  // a break inside a paragraph is a block inside that paragraph: stretch it back out to the full sheet width
  if (b.off != null) { el.style.marginLeft = -(PAGE.LEFT + b.lead) + 'px'; el.style.marginRight = '0'; el.style.width = PAGE.W + 'px' }
  el.innerHTML = `<div class="pb-fill" style="height:${fillH}px"></div><div class="pb-gap" style="height:${PAGE.GAP}px"></div><div class="pb-top" style="height:${topH}px"><span class="pn pn-print" style="top:${PAGE.NUM_TOP}px">${num}.</span></div>`
  return el
}

function build(doc, breaks) {
  const decos = breaks.map((b, n) => {
    if (b.i >= doc.childCount) return null
    const node = doc.child(b.i)
    if (b.off != null && b.off > node.content.size) return null
    return Decoration.widget(childPos(doc, b.i) + (b.off != null ? 1 + b.off : 0), () => breakEl(b, n + 2), { side: -1, key: `pb-${b.i}-${b.off ?? 'x'}-${b.H}-${b.pad}-${b.lead ?? 0}-${n}` })
  }).filter(Boolean)
  return DecorationSet.create(doc, decos)
}

// An edit that rewrites the text around a break can drop its spacer while the break positions stay the same.
function intact(doc, { breaks, deco }) {
  const want = build(doc, breaks).find(), have = deco.find()
  return want.length === have.length && want.every((w, i) => w.from === have[i].from && w.spec.key === have[i].spec.key)
}

// Character offset of the first line that starts at least relY px below a paragraph's text top, found on an unbroken
// clone of the paragraph so that page breaks already inside it cannot throw the measurement off.
function lineStart(view, el, relY) {
  const box = document.createElement('div')
  box.className = 'ProseMirror pm-measure'
  box.style.cssText = `position:absolute;left:0;top:0;visibility:hidden;pointer-events:none;width:${view.dom.clientWidth}px`
  const c = el.cloneNode(true)
  c.querySelectorAll('.pb, .collaboration-carets__caret').forEach((n) => n.remove())
  box.append(c)
  view.dom.parentElement.append(box)
  try {
    const tw = document.createTreeWalker(c, NodeFilter.SHOW_TEXT)
    const nodes = []
    let total = 0
    for (let n; (n = tw.nextNode());) if (n.length) { nodes.push([n, total]); total += n.length }
    if (!total) return null
    const y0 = c.getBoundingClientRect().top + (parseFloat(getComputedStyle(c).paddingTop) || 0)
    const r = document.createRange()
    const topOf = (k) => {
      let lo = 0, hi = nodes.length - 1
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (nodes[mid][1] <= k) lo = mid; else hi = mid - 1 }
      r.setStart(nodes[lo][0], k - nodes[lo][1]); r.setEnd(nodes[lo][0], k - nodes[lo][1] + 1)
      const rect = r.getClientRects()[0]
      return rect ? rect.top - y0 : -1
    }
    let lo = 0, hi = total
    while (lo < hi) { const mid = (lo + hi) >> 1; if (topOf(mid) >= relY - 2) hi = mid; else lo = mid + 1 }
    return lo >= total ? null : lo
  } finally { box.remove() }
}

const SPLITTABLE = ['action', 'dialogue', 'intercut', 'subheader', 'shot', 'general']

// Works out where each sheet ends by measuring the real text, then inserts a spacer (bottom margin, gap, top margin)
// before the first line of every new page, or inside a long paragraph at the start of the line where the page runs out.
// Positions are measured in "natural" coordinates, with the spacers taken back out, so the result does not depend on
// the spacers that are already there.
function measure(view, onPages, seen) {
  const dom = view.dom
  if (!dom.isConnected || dom.offsetParent === null) return
  const doc = view.state.doc
  const nodes = [...dom.children].filter((c) => !c.classList.contains('pb'))
  if (nodes.length !== doc.childCount) return
  const heights = nodes.map((el) => {
    let h = el.getBoundingClientRect().height
    el.querySelectorAll('.pb').forEach((w) => { h -= w.getBoundingClientRect().height })
    return h
  })
  const pads = nodes.map((el) => parseFloat(getComputedStyle(el).paddingTop) || 0)
  const domLeft = dom.getBoundingClientRect().left
  const kinds = []
  doc.forEach((n) => kinds.push(n.attrs.kind))
  const top = []
  let y = 0
  for (let i = 0; i < nodes.length; i++) { top.push(y); y += heights[i] }
  const P = PAGE.LINES * PAGE.LINE
  const LN = PAGE.LINE
  const pitch = PAGE.H + PAGE.GAP
  const breaks = []
  let s = 0, acc = 0, k = 0
  const wholeBreak = (i) => {
    k++
    const H = Math.max(PAGE.GAP + 1, Math.round(k * pitch - (top[i] + acc) - pads[i]))
    breaks.push({ i, off: null, H, pad: Math.round(pads[i]), lead: 0 })
    acc += H
    s = top[i] + pads[i]
  }
  for (let i = 0; i < nodes.length; i++) {
    if (kinds[i] === 'newact' && top[i] + pads[i] > s + 0.5) wholeBreak(i) // each act opens a page
    let j = i
    while (j < nodes.length - 1 && j - i < 3 && (KEEP_WITH_NEXT.includes(kinds[j]) || kinds[j + 1] === 'transition') && kinds[j + 1] !== 'newact') j++
    const bottom = top[j] + heights[j]
    const firstOnPage = top[i] + pads[i] <= s + 0.5
    if (bottom - s <= P + 0.5) { i = j; continue }
    if (j !== i || !SPLITTABLE.includes(kinds[i])) { if (!firstOnPage) wholeBreak(i); i = j; continue }
    // one long paragraph that runs past the end of the page: let it run over onto the next page
    const text0 = top[i] + pads[i], end = top[i] + heights[i]
    let ts = text0
    const lead = Math.round(nodes[i].getBoundingClientRect().left - domLeft)
    for (let guard = 0; guard < 400; guard++) {
      const remaining = Math.round((end - ts) / LN)
      let n = Math.floor((s + P - ts + 0.5) / LN)
      if (remaining <= n) break
      if (remaining - n < 2) n = remaining - 2
      if (n < 2) {
        if (ts > s + 0.5) { wholeBreak(i); ts = s; continue }   // no room for two lines: the whole paragraph moves over
        n = Math.max(1, n)
      }
      const off = lineStart(view, nodes[i], (ts - text0) + n * LN)
      if (off == null || off <= 0) break
      k++
      const yl = ts + n * LN
      const H = Math.max(PAGE.GAP + 1, Math.round(k * pitch - (yl + acc)))
      breaks.push({ i, off, H, pad: 0, lead })
      acc += H
      s = yl; ts = yl
    }
    i = j
  }
  const sig = JSON.stringify(breaks)
  const now = pagKey.getState(view.state)
  const restore = () => { if (!intact(view.state.doc, now)) view.dispatch(view.state.tr.setMeta(pagKey, now.breaks).setMeta('addToHistory', false)) }
  if (JSON.stringify(now.breaks) === sig) { onPages?.(breaks.length + 1); return restore() }
  // same text and width, yet a layout already tried: measuring is oscillating (visible as flashing), so stop here
  const input = view.dom.clientWidth + JSON.stringify(view.state.doc.toJSON())
  if (seen.input !== input) { seen.input = input; seen.sigs = new Set() }
  if (seen.sigs.has(sig)) return restore()
  seen.sigs.add(sig)
  onPages?.(breaks.length + 1)
  view.dispatch(view.state.tr.setMeta(pagKey, breaks).setMeta('addToHistory', false))
}

export const Pagination = Extension.create({
  name: 'pagination',
  addOptions() { return { onPages: null } },
  addProseMirrorPlugins() {
    const { onPages } = this.options
    return [new Plugin({
      key: pagKey,
      state: {
        init: () => ({ breaks: [], deco: DecorationSet.empty }),
        apply(tr, value) {
          const meta = tr.getMeta(pagKey)
          if (meta) return { breaks: meta, deco: build(tr.doc, meta) }
          if (tr.docChanged) return { breaks: value.breaks, deco: value.deco.map(tr.mapping, tr.doc) }
          return value
        },
      },
      props: { decorations: (state) => pagKey.getState(state).deco },
      view(view) {
        let raf = 0
        const seen = {}
        const run = () => { raf = 0; measure(view, onPages, seen) }
        const schedule = () => { if (!raf) raf = requestAnimationFrame(run) }
        view.dom.addEventListener('scripe-remeasure', schedule)
        document.fonts?.ready.then(schedule)
        schedule()
        return { update: schedule, destroy() { cancelAnimationFrame(raf); view.dom.removeEventListener('scripe-remeasure', schedule) } }
      },
    })]
  },
})
