import { PHOTO_ICON } from './util.js'
import { findButton } from './findreplace.js'
import { pageZoom } from './zoom.js'
import { placeholderOn } from './tabsettings.js'
// The board view with lanes and sticky notes.

import * as Y from 'yjs'
import { spellButton } from './spellcheck.js'
import { h, bindText, modal, session, SETUP } from './util.js'

import { LIGHT, STICKY, PALETTE } from '../shared/palette.js'
import { rotateStickyTextures } from './stickytexture.js'
export { PALETTE }
const HEX = { Black: LIGHT[3][1], Yellow: STICKY[0][1] }
const NOTE_COLORS = [...STICKY.map((c) => c[1]), '#fba763', '#a8d95e']
// text on a colour: the site's near-white or its dark gray, whichever contrasts more with that colour
const lum = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0) }
const INK_LIGHT = '#ececee', INK_DARK = '#2a2a2c'
export const inkFor = (hex) => { const y = lum(hex); const L = y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y; return L < 66 ? INK_LIGHT : INK_DARK }   // mid-tones (red, blue, green...) get the light text

const CW = 200, CH = 170, LH = 64, IH = 240      // card sizes (label, note, note with photo)
const GAP = 30, PAD = 14, HEAD = 32               // lane spacing
const COLS = 10, X0 = 40, Y0 = 30
const rowTop = (k, hh) => Y0 - GAP / 2 + k * (IH + GAP) + (IH + GAP - hh) / 2   // a note centred vertically inside its row band
const BH = IH + GAP, CP = CW + GAP                // one row band / one column band
const bandAt = (mode, x, y, hh) => Math.max(0, mode === 'col' ? Math.floor((x + CW / 2 - (X0 - GAP / 2)) / CP) : Math.floor((y + hh / 2 - (Y0 - GAP / 2)) / BH))
const FIT_W = X0 + COLS * (CW + GAP) - GAP + X0   // width of ten across
const icon = (d) => { const s = document.createElement('span'); s.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`; return s.firstChild }
const lsGet = (k) => { try { return JSON.parse(localStorage.getItem(k)) } catch { return null } }
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch {} }
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

// Split text at its own breaks (blank lines first, then sentence ends) without touching a word of it.
function splitNatural(text, max = 260) {
  const out = []
  const blocks = []
  for (const para of String(text || '').split(/\n\s*\n/)) {
    const lines = para.split('\n')
    if (lines.filter((l) => /^\s*[•\-*]\s/.test(l)).length > 0) {
      // bulleted lines: one chunk per bullet (wrapped lines stay with their bullet)
      let cur = ''
      for (const l of lines) {
        if (/^\s*[•\-*]\s/.test(l)) { if (cur.trim()) blocks.push(cur.trim()); cur = l.replace(/^\s*[•\-*]\s+/, '') } else cur += (cur ? ' ' : '') + l.trim()
      }
      if (cur.trim()) blocks.push(cur.trim())
    } else blocks.push(para)
  }
  for (const para of blocks) {
    const p = para.trim()
    if (!p) continue
    if (p.length <= max) { out.push(p); continue }
    const sentences = p.match(/[^.!?…]+(?:[.!?…]+["'”’)\]]*\s*|$)/g) || [p]
    let cur = ''
    for (const s of sentences) {
      if (cur && (cur + s).trim().length > max) { out.push(cur.trim()); cur = s } else cur += s
    }
    if (cur.trim()) out.push(cur.trim())
  }
  return out
}

export function popup(anchor, content) {
  document.querySelectorAll('.popmenu').forEach((n) => n.remove())
  const m = h('div', { class: 'popmenu' }, content)
  document.body.append(m)
  const r = anchor.getBoundingClientRect()
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px'
  m.style.top = Math.max(8, Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 8)) + 'px'
  const off = (e) => { if (!m.contains(e.target)) close() }
  const close = () => { m.remove(); document.removeEventListener('pointerdown', off, true) }
  setTimeout(() => document.addEventListener('pointerdown', off, true))
  return close
}

export function mountBoard(root, ydoc, editable, { getSceneHeadings, getBeats, projectId }) {
  const cards = ydoc.getMap('cards'), lanes = ydoc.getMap('lanes'), tags = ydoc.getMap('tags'), meta = ydoc.getMap('boardmeta')
  const getMode = () => meta.get('mode') || null
  const guides = h('div', { class: 'guides' })
  const els = new Map(), tiles = new Map(), laneEls = new Map()
  const tagRefresh = new Set()
  const imgUrls = new Map()

  const inner = h('div', { class: 'board-inner' }, guides)
  const sizer = h('div', { class: 'board-sizer' }, inner)
  const board = h('div', { class: 'board' }, sizer)
  const trayList = h('div', { class: 'tray-list' })
  const trayCount = h('span', { class: 'tray-count' })
  const handle = h('div', { class: 'tray-handle', title: 'Workspace' }, h('span', {}, 'Workspace'), trayCount)
  const tray = h('div', { class: 'tray' }, handle, h('div', { class: 'tray-head' }, 'Workspace'), trayList)
  const wrap = h('div', { class: 'board-wrap' }, board, tray)

  // same big "+" as the Characters tab, shown only while there are no stickies at all
  const bigAdd = h('button', { class: 'cc-add', 'aria-label': 'Create a sticky note', disabled: !editable, onclick: () => addCard() })
  bigAdd.innerHTML = '<svg viewBox="40 40 80 80" width="50%" height="50%" overflow="visible" stroke="currentColor" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path d="M40 80h80M80 40v80"/></svg>'
  const blank = h('div', { class: 'board-empty' }, bigAdd, h('div', { class: 'cc-empty' }, editable ? 'Create a sticky note.' : 'No sticky notes yet.'))
  wrap.append(blank)

  // ---------- zoom ----------
  const zoomKey = `scripe_zoom_${projectId}`
  let userScale = lsGet(zoomKey)
  let S = userScale || 0.5
  const slider = h('input', { type: 'range', min: 15, max: 150, value: Math.round(S * 100), class: 'zoom' })
  // measured as if the browser were at 100%, so that zooming enlarges the notes instead of being fitted away
  const fitDefault = () => Math.min(1.5, Math.max(0.15, ((board.clientWidth || 1200) * pageZoom()) / FIT_W))
  const minScale = () => Math.max(0.05, Math.floor(fitDefault() * 100 - 3) / 100)   // just below "Fit ten"
  function setScale(v) {
    slider.min = Math.round(minScale() * 100)
    v = Math.max(minScale(), v)
    S = v
    slider.value = Math.round(S * 100)
    inner.style.transform = `scale(${S})`
    extent()
  }
  slider.addEventListener('input', () => { userScale = slider.value / 100; lsSet(zoomKey, userScale); setScale(userScale) })
  const fitBtn = h('button', { onclick: () => { userScale = null; lsSet(zoomKey, null); setScale(fitDefault()) } }, 'Fit ten')

  // ---------- toolbar ----------
  // Row / Column are a mutually exclusive pair. Either one draws guide lines across the workspace; stickies snap into the bands between them.
  const rowCb = h('input', { type: 'checkbox', disabled: !editable }), colCb = h('input', { type: 'checkbox', disabled: !editable })
  const setMode = (m) => { meta.set('mode', m); rowCb.checked = m === 'row'; colCb.checked = m === 'col' }
  rowCb.addEventListener('change', () => setMode(rowCb.checked ? 'row' : null))
  colCb.addEventListener('change', () => setMode(colCb.checked ? 'col' : null))
  rowCb.checked = getMode() === 'row'; colCb.checked = getMode() === 'col'
  const importBtn = h('button', { disabled: !editable, 'aria-haspopup': 'menu', onclick: () => {
    let close = () => {}
    const item = (label, fn) => h('div', { class: 'menu-item', role: 'menuitem', onclick: () => { close(); fn() } }, label)
    close = popup(importBtn, h('div', { class: 'menu' }, item('From screenplay', importScenes), item('From beat sheet', () => importBeatSheet(getBeats()))))
  } }, 'Import \u25be')
  const bar = h('div', { class: 'script-toolbar' },
    h('button', { class: 'primary', disabled: !editable, onclick: () => addCard() }, '+ Sticky note'),
    h('button', { disabled: !editable, onclick: () => addCard({ kind: 'beat' }) }, '+ Label'),
    h('button', { onclick: openTags }, '+ Tag'),
    h('label', { class: 'check' }, rowCb, 'Row'),
    h('label', { class: 'check' }, colCb, 'Column'),
    h('button', { disabled: !editable, onclick: tidy }, 'Tidy up'),
    spellButton(), findButton(), h('span', { class: 'spacer' }),
    editable ? null : h('span', { class: 'muted' }, 'View-only'),
    h('label', { class: 'zoomlabel' }, 'Size', slider), fitBtn,
    importBtn,
    h('button', { class: 'clearbtn', disabled: !editable, title: 'Delete every sticky note', onclick: () => {
      if (!cards.size || !confirm(cards.size === 1 ? 'Delete the only sticky note?' : `Delete all ${cards.size} sticky notes?`)) return
      ydoc.transact(() => Array.from(cards.keys()).forEach((k) => cards.delete(k)))
    } }, 'Clear all stickies'))
  root.append(bar, wrap)

  // ---------- geometry ----------
  const cardH = (c) => (c.get('kind') === 'beat' ? LH : c.get('image') ? IH : CH)
  const parked = (c) => !!c.get('parked')
  const members = (laneId) => [...cards].filter(([, c]) => c.get('lane') === laneId && !parked(c)).sort((a, b) => (a[1].get('order') ?? 0) - (b[1].get('order') ?? 0))

  function laneRect(id) {
    const L = lanes.get(id)
    const m = members(id)
    const x = L.get('x') ?? 0, y = L.get('y') ?? 0
    if (L.get('orient') === 'col') {
      const hh = m.reduce((s, [, c]) => s + cardH(c), 0) + GAP * Math.max(0, m.length - 1)
      return { x, y, w: PAD * 2 + CW, h: HEAD + PAD * 2 + (m.length ? hh : CH) }
    }
    const n = Math.max(1, m.length)
    const mh = Math.max(m.length ? 0 : CH, ...m.map(([, c]) => cardH(c)))
    return { x, y, w: PAD * 2 + n * CW + (n - 1) * GAP, h: HEAD + PAD * 2 + mh }
  }
  function cardRect(c) { return { x: c.get('x') ?? 0, y: c.get('y') ?? 0, w: CW, h: cardH(c) } }

  function relayoutLane(laneId, ids) {
    const L = lanes.get(laneId)
    if (!L) return
    const list = ids || members(laneId).map(([id]) => id)
    let cx = (L.get('x') ?? 0) + PAD, cy = (L.get('y') ?? 0) + HEAD + PAD
    ydoc.transact(() => {
      list.forEach((id, i) => {
        const c = cards.get(id)
        if (!c) return
        if (c.get('order') !== i) c.set('order', i)
        if (c.get('lane') !== laneId) c.set('lane', laneId)
        if (c.get('x') !== cx) c.set('x', cx)
        if (c.get('y') !== cy) c.set('y', cy)
        if (L.get('orient') === 'col') cy += cardH(c) + GAP; else cx += CW + GAP
      })
    })
  }

  // new notes land where Row guides would hold them, whether or not the guides are on
  function freeSlot(hh, inRows = true) {
    const taken = []
    cards.forEach((c) => { if (!parked(c)) taken.push(cardRect(c)) })
    lanes.forEach((_, id) => taken.push(laneRect(id)))
    for (let r = 0; r < 400; r++) for (let q = 0; q < COLS; q++) {
      const rect = { x: X0 + q * (CW + GAP), y: inRows ? rowTop(r, hh) : Y0 + r * 200, w: CW, h: hh }
      if (!taken.some((t) => overlap(rect, t))) return rect
    }
    return { x: X0, y: inRows ? rowTop(0, hh) : Y0, w: CW, h: hh }
  }
  const contentBottom = () => {
    let b = 0
    cards.forEach((c) => { if (!parked(c)) b = Math.max(b, (c.get('y') ?? 0) + cardH(c)) })
    lanes.forEach((_, id) => { const r = laneRect(id); b = Math.max(b, r.y + r.h) })
    return b
  }

  // ---------- creating things ----------
  function addCard({ kind = 'note', text = '', header = '', x, y, color, lane = null, order = 0, extra = {} } = {}) {
    const n = cards.size
    const card = new Y.Map()
    const id = crypto.randomUUID()
    ydoc.transact(() => {
      const slot = x === undefined ? freeSlot(kind === 'beat' ? LH : CH) : { x, y }
      const yt = new Y.Text(), yh = new Y.Text()
      if (text) yt.insert(0, text)
      if (header) yh.insert(0, header)
      card.set('x', slot.x)
      card.set('y', slot.y)
      card.set('color', color || (kind === 'beat' ? HEX.Black : NOTE_COLORS[n % 6]))
      card.set('kind', kind)
      card.set('header', yh)
      card.set('text', yt)
      if (lane) { card.set('lane', lane); card.set('order', order) }
      for (const [k, v] of Object.entries(extra)) card.set(k, v)
      cards.set(id, card)
    })
    return id
  }

  function addLane(orient, { x, y, name = '' } = {}) {
    const id = crypto.randomUUID()
    const L = new Y.Map()
    const yn = new Y.Text()
    if (name) yn.insert(0, name)
    const at = x === undefined ? freeSlot(orient === 'row' ? CH + HEAD + PAD * 2 : 400, false) : { x, y }
    ydoc.transact(() => {
      L.set('x', at.x); L.set('y', at.y); L.set('orient', orient); L.set('name', yn)
      lanes.set(id, L)
    })
    return id
  }

  function importScenes() {
    const have = new Map()
    cards.forEach((c) => {
      const k = c.get('scene') ?? (c.get('kind') !== 'beat' ? c.get('text')?.toString() : null)
      if (k) have.set(k, (have.get(k) || 0) + 1)
    })
    const seen = new Map()
    ydoc.transact(() => {
      for (const t of getSceneHeadings()) {
        if (!t.trim()) continue
        const nth = seen.get(t) || 0
        seen.set(t, nth + 1)
        if (nth < (have.get(t) || 0)) continue    // this occurrence is already on the board
        addCard({ text: t, extra: { scene: t, src: 'scene' } })
      }
    })
  }

  // One label per beat with its note stickies beside it (or beneath it when column guides are on). No lanes: everything lands as
  // ordinary stickies, aligned to the row or column guide lines when those are enabled.
  function importBeatSheet(beats) {
    if (!beats || !beats.length) return false
    const already = [...cards].some(([, c]) => c.get('src') === 'beat')
    if (already && !confirm('The beat sheet was already imported. Add another copy?')) return false
    const mode = getMode()
    const any = [...cards].some(([, c]) => !parked(c))
    const bottom = contentBottom()
    let maxX = 0
    cards.forEach((c) => { if (!parked(c)) maxX = Math.max(maxX, c.get('x') ?? 0) })
    ydoc.transact(() => {
      const put = (x, y, o) => addCard({ ...o, x, y: mode !== 'col' ? rowTop(Math.round((y - Y0) / BH), o.kind === 'beat' ? LH : CH) : y, extra: { src: 'beat', beatKey: o.key } })
      if (mode === 'col') {
        let col = any ? bandAt('col', maxX, 0, 0) + 1 : 0
        for (const b of beats) {
          let y = Y0
          const x = X0 + col * CP
          put(x, y, { kind: 'beat', text: b.name, key: b.key }); y += LH + GAP
          for (const chunk of splitNatural(b.text)) { put(x, y, { text: chunk, color: HEX.Yellow, key: b.key }); y += CH + GAP }
          col++
        }
        return
      }
      let y = !any ? Y0 : mode !== 'col' ? Y0 + Math.ceil((bottom - Y0) / BH) * BH : bottom + 60
      const step = mode !== 'col' ? BH : CH + GAP + 20
      for (const b of beats) {
        put(X0, y, { kind: 'beat', text: b.name, key: b.key })
        let q = 1
        for (const chunk of splitNatural(b.text)) {
          if (q >= COLS) { q = 0; y += step }
          put(X0 + q * (CW + GAP), y, { text: chunk, color: HEX.Yellow, key: b.key })
          q++
        }
        y += step
      }
    })
    return true
  }

  function tidy() {
    ydoc.transact(() => {
      lanes.forEach((L, id) => {
        const axis = L.get('orient') === 'col' ? 'y' : 'x'
        const ids = members(id).sort((a, b) => (a[1].get(axis) ?? 0) - (b[1].get(axis) ?? 0)).map(([i]) => i)
        relayoutLane(id, ids)
      })
      const free = [...cards].filter(([, c]) => !c.get('lane') && !parked(c))
      if (!free.length) return
      const mode = getMode()
      if (mode) {
        // stay inside the band each sticky is already in, so nothing crosses a guide line
        const bands = new Map()
        for (const e of free) { const k = bandAt(mode, e[1].get('x') ?? 0, e[1].get('y') ?? 0, cardH(e[1])); if (!bands.has(k)) bands.set(k, []); bands.get(k).push(e) }
        bands.forEach((list, k) => {
          if (mode === 'row') {
            list.sort((a, b) => (a[1].get('x') ?? 0) - (b[1].get('x') ?? 0))
            list.forEach(([, c], i) => { c.set('x', X0 + i * (CW + GAP)); c.set('y', rowTop(k, cardH(c))) })
          } else {
            list.sort((a, b) => (a[1].get('y') ?? 0) - (b[1].get('y') ?? 0))
            let y = Y0
            list.forEach(([, c]) => { c.set('x', X0 + k * CP); c.set('y', y); y += cardH(c) + GAP })
          }
        })
        return
      }
      // no guide lines: straighten free stickies into a grid where they already are
      const minX = X0, minY = Y0                       // the window's top-left corner, wherever the leftmost note was
      const maxX = Math.max(...free.map(([, c]) => c.get('x') ?? 0)), spanX = maxX - Math.min(...free.map(([, c]) => c.get('x') ?? 0))
      const cols = Math.max(1, Math.min(COLS, Math.round(spanX / (CW + GAP)) + 1))
      free.sort((a, b) => Math.round((a[1].get('y') ?? 0) / 100) - Math.round((b[1].get('y') ?? 0) / 100) || (a[1].get('x') ?? 0) - (b[1].get('x') ?? 0))
      let y = minY
      for (let i = 0; i < free.length; i += cols) {
        const row = free.slice(i, i + cols)
        row.forEach(([, c], q) => { c.set('x', minX + q * (CW + GAP)); c.set('y', y) })
        y += Math.max(...row.map(([, c]) => cardH(c))) + GAP
      }
    })
  }

  // ---------- items (custom tags) ----------
  function openTags() {
    const list = h('div', { class: 'tag-list' })
    const input = h('input', { placeholder: 'New tag, e.g. +/-', maxLength: 12 })
    const draw = () => {
      list.replaceChildren(...[...tags].sort((a, b) => (a[1].get('order') ?? 0) - (b[1].get('order') ?? 0)).map(([id, t]) => {
        const f = h('input', { value: t.get('text') || '', maxLength: 12, readOnly: !editable })
        f.dataset.cur = 'tag:' + id
        f.addEventListener('change', () => t.set('text', f.value.trim() || t.get('text')))
        return h('div', { class: 'row' }, f, editable ? h('button', { class: 'danger', onclick: () => { tags.delete(id); draw() } }, 'Remove') : null)
      }))
    }
    const add = () => {
      const v = input.value.trim()
      if (!v) return
      const t = new Y.Map()
      t.set('text', v); t.set('order', Date.now())
      tags.set(crypto.randomUUID(), t)
      input.value = ''
      draw()
    }
    input.addEventListener('keydown', (e) => e.key === 'Enter' && add())
    draw()
    const m = modal([h('h2', {}, 'Sticky tags'), list,
      editable ? h('div', { class: 'row' }, input, h('button', { class: 'primary', onclick: add }, 'Add')) : null,
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Done'))])
  }
  tags.observeDeep(() => tagRefresh.forEach((f) => f()))

  // ---------- photos ----------
  async function imageUrl(imgId) {
    if (imgUrls.has(imgId)) return imgUrls.get(imgId)
    const p = fetch(`/api/projects/${projectId}/images/${imgId}`, { headers: { authorization: 'Bearer ' + session.token } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b))
    imgUrls.set(imgId, p)
    return p
  }
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Choose a JPEG, PNG, WebP or GIF image.')
    if (file.size > 12 * 1024 * 1024) throw new Error('That photo is over 12 MB. Pick a smaller one.')
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 900 / Math.max(bmp.width, bmp.height))
    const cv = document.createElement('canvas')
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
    const g = cv.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height)
    for (const q of [0.82, 0.65, 0.5]) {
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q))
      if (blob && blob.size <= 1500 * 1024) return blob
    }
    throw new Error('That photo is still too large after shrinking it.')
  }
  async function attachImage(card) {
    const inp = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif' })
    inp.onchange = async () => {
      if (!inp.files[0]) return
      try {
        const blob = await shrink(inp.files[0])
        const res = await fetch(`/api/projects/${projectId}/images`, { method: 'POST', headers: { authorization: 'Bearer ' + session.token, 'content-type': blob.type || 'image/jpeg' }, body: blob })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Upload failed.')
        card.set('image', data.id)
        const lane = card.get('lane')
        if (lane) relayoutLane(lane)
      } catch (e) { alert(e.message) }
    }
    inp.click()
  }

  // ---------- dropping ----------
  const boardPoint = (cx, cy) => { const r = board.getBoundingClientRect(); return { x: (cx - r.left + board.scrollLeft) / S, y: (cy - r.top + board.scrollTop) / S } }
  const overTray = (cx, cy) => { const r = tray.getBoundingClientRect(); return trayW() > 0 && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom }
  function laneAt(px, py) {
    let hit = null
    lanes.forEach((_, id) => { const r = laneRect(id); if (px >= r.x - 12 && px <= r.x + r.w + 12 && py >= r.y - 12 && py <= r.y + r.h + 12) hit = id })
    return hit
  }

  function leaveLane(id) {
    const c = cards.get(id), old = c.get('lane')
    if (!old) return
    c.set('lane', null)
    relayoutLane(old)
  }

  // Where a loose sticky ends up: locked to the guide band when row/column lines are on, and pulled next to nearby stickies.
  const SNAP = 40
  function settle(id, px, py) {
    const c = cards.get(id), hh = cardH(c)
    let nx = Math.max(0, px), ny = Math.max(0, py)
    const mode = getMode()
    if (mode === 'row') ny = rowTop(bandAt('row', nx, ny, hh), hh)
    else if (mode === 'col') nx = X0 + bandAt('col', nx, ny, hh) * CP
    const others = []
    cards.forEach((o, oid) => { if (oid !== id && !parked(o) && !o.get('lane')) others.push({ x: o.get('x') ?? 0, y: o.get('y') ?? 0, w: CW, h: cardH(o) }) })
    const near = (cur, cands) => { let best = null; for (const v of cands) if (Math.abs(v - cur) <= SNAP && (best === null || Math.abs(v - cur) < Math.abs(best - cur))) best = v; return best }
    let sx = nx, sy = ny
    if (mode !== 'col') {   // x is free (no column lines): line up beside neighbors
      const pool = mode === 'row' ? others.filter((o) => bandAt('row', o.x, o.y, o.h) === bandAt('row', nx, ny, hh)) : others
      const v = near(nx, pool.flatMap((o) => [o.x, o.x - CW - GAP, o.x + CW + GAP]))
      if (v !== null && v >= 0) sx = v
    }
    if (mode !== 'row') {   // y is free (no row lines): line up above or below neighbors
      const pool = mode === 'col' ? others.filter((o) => bandAt('col', o.x, o.y, o.h) === bandAt('col', nx, ny, hh)) : others
      const v = near(ny, pool.flatMap((o) => [o.y, o.y - hh - GAP, o.y + o.h + GAP]))
      if (v !== null && v >= 0) sy = v
    }
    const hits = (x, y) => others.some((o) => overlap({ x, y, w: CW, h: hh }, o))
    if (hits(sx, sy)) { if (!hits(sx, ny)) sy = ny; else if (!hits(nx, sy)) sx = nx; else { sx = nx; sy = ny } }
    return { x: sx, y: sy }
  }

  // Put a card down at board point (px,py) (its top-left), joining a lane if it lands in one.
  function dropCard(id, px, py) {
    const c = cards.get(id)
    ydoc.transact(() => {
      const old = c.get('lane')
      const wasParked = parked(c)
      if (wasParked) { c.set('parked', false) }
      const target = laneAt(px + CW / 2, py + cardH(c) / 2)
      if (target) {
        const L = lanes.get(target), col = L.get('orient') === 'col'
        const ids = members(target).map(([i]) => i).filter((i) => i !== id)
        const idx = ids.filter((i) => { const m = cards.get(i); return col ? (m.get('y') + cardH(m) / 2 < py + cardH(c) / 2) : (m.get('x') + CW / 2 < px + CW / 2) }).length
        ids.splice(idx, 0, id)
        relayoutLane(target, ids)
        if (old && old !== target) relayoutLane(old)
      } else {
        const at = settle(id, px, py)
        c.set('x', at.x); c.set('y', at.y)
        if (old) { c.set('lane', null); relayoutLane(old) }
      }
    })
  }
  function parkCard(id) {
    const c = cards.get(id)
    ydoc.transact(() => {
      const old = c.get('lane')
      c.set('parked', true); c.set('parkedAt', Date.now()); c.set('lane', null)
      if (old) relayoutLane(old)
    })
  }

  // ---------- tray ----------
  const trayKey = `scripe_tray_${projectId}`
  const saved = lsGet(trayKey) || {}
  let trayOpenW = saved.w || 320
  let trayOpen = !!saved.open
  const trayW = () => (trayOpen ? trayOpenW : 0)
  let peek = false    // opened just because the mouse came close; closes again when the mouse leaves
  function applyTray() { tray.style.width = trayW() + 'px'; if (!peek) lsSet(trayKey, { open: trayOpen, w: trayOpenW }) }
  const openTray = () => { peek = false; if (!trayOpen) { trayOpen = true; applyTray() } }
  const NEAR = 48     // px around the Workspace tab (and the open tray) that counts as "close"
  const within = (r, x, y, m) => x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m
  wrap.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || tray.classList.contains('dragging')) return
    const hr = handle.getBoundingClientRect(), tr = tray.getBoundingClientRect()
    if (!trayOpen) { if (within(hr, e.clientX, e.clientY, NEAR)) { peek = true; trayOpen = true; applyTray() } }
    else if (peek && !within(hr, e.clientX, e.clientY, NEAR) && !(tr.width > 0 && within(tr, e.clientX, e.clientY, NEAR / 2))) { peek = false; trayOpen = false; applyTray() }
  })
  wrap.addEventListener('pointerleave', () => { if (peek) { peek = false; trayOpen = false; applyTray() } })
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    handle.setPointerCapture(e.pointerId)
    const sx = e.clientX, startW = trayW()
    let moved = false
    tray.classList.add('dragging')
    const move = (ev) => {
      const dx = sx - ev.clientX
      if (Math.abs(dx) > 4) moved = true
      if (moved) { peek = false; const w = Math.max(0, Math.min(window.innerWidth * 0.6, startW + dx)); tray.style.width = w + 'px'; trayOpen = w > 40; if (trayOpen) trayOpenW = w }
    }
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up)
      tray.classList.remove('dragging')
      if (!moved) { if (peek) peek = false; else trayOpen = !trayOpen }
      applyTray()
    }
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up)
  })
  applyTray()

  function buildTile(id, card) {
    const col = card.get('color') || '#fff2a8'
    const t = h('div', { class: 'tile', style: { background: col, color: inkFor(col) } },
      h('div', { class: 'tile-title' }, (card.get('kind') === 'beat' ? card.get('text') : card.get('header'))?.toString() || ''),
      h('div', { class: 'tile-text' }, card.get('kind') === 'beat' ? '' : card.get('text')?.toString().slice(0, 140) || ''),
      editable ? h('span', { class: 'tile-x', title: 'Delete', onclick: (e) => { e.stopPropagation(); cards.delete(id) } }, '✕') : null)
    if (editable) t.addEventListener('pointerdown', (e) => {
      if (e.target.classList.contains('tile-x')) return
      e.preventDefault()
      const ghost = t.cloneNode(true)
      ghost.classList.add('ghost')
      ghost.style.width = CW * S + 'px'
      document.body.append(ghost)
      const place = (ev) => { ghost.style.left = ev.clientX - CW * S / 2 + 'px'; ghost.style.top = ev.clientY - 20 + 'px' }
      place(e)
      const move = (ev) => place(ev)
      const up = (ev) => {
        window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up)
        ghost.remove()
        if (overTray(ev.clientX, ev.clientY)) return
        const br = board.getBoundingClientRect()
        if (ev.clientX < br.left || ev.clientX > br.right || ev.clientY < br.top || ev.clientY > br.bottom) return
        const p = boardPoint(ev.clientX, ev.clientY)
        dropCard(id, p.x - CW / 2, p.y - 12)
      }
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
    })
    return t
  }

  // ---------- card element ----------
  function build(id, card) {
    const isBeat = card.get('kind') === 'beat'
    const head = h('input', { class: 'shead', placeholder: isBeat ? 'Label' : 'Header' })
    const ta = isBeat ? null : h('textarea', { placeholder: 'Note' })
    const pic = h('div', { class: 'spic' })
    const badge = h('div', { class: 'stag' + (editable ? ' edit' : ''), title: 'Tag' })
    const grip = h('div', { class: 'grip' })
    const el = h('div', { class: 'sticky' + (isBeat ? ' beat-label' : '') }, grip, head, pic, ta, badge)
    el.dataset.cur = 'card:' + id
    const sw = h('div', { class: 'swatch', title: 'Color' })
    if (editable) sw.addEventListener('click', () => {
      const close = popup(sw, h('div', { class: 'swatches' }, ...PALETTE.map(([name, hex]) => h('div', { class: 'swatch pick', title: name, style: { background: hex }, onclick: () => { card.set('color', hex); close() } }))))
    })
    const fillTags = () => {
      if (!cards.has(id)) return
      const cur = card.get('tag') || ''
      badge.textContent = tags.get(cur)?.get('text') || ''
      badge.classList.toggle('empty', !badge.textContent)
    }
    tagRefresh.add(fillTags)
    if (editable) badge.addEventListener('click', () => {
      const sorted = [...tags].sort((a, b) => (a[1].get('order') ?? 0) - (b[1].get('order') ?? 0))
      const close = popup(badge, h('div', { class: 'menu' },
        h('div', { class: 'menu-item', onclick: () => { card.set('tag', null); close() } }, '–'),
        ...sorted.map(([tid, t]) => h('div', { class: 'menu-item', onclick: () => { card.set('tag', tid); close() } }, t.get('text'))),
        h('div', { class: 'menu-item add', onclick: () => { close(); openTags() } }, '+ Tag')))
    })
    const photo = editable ? h('span', { class: 'gbtn', title: 'Photo', onclick: () => attachImage(card) }, h('span', { class: 'gicon', innerHTML: PHOTO_ICON.replace('stroke-width="0.125rem"', 'stroke-width="2.5"') })) : null
    const del = editable ? h('span', { class: 'gbtn', title: 'Delete', onclick: () => { const l = card.get('lane'); cards.delete(id); if (l) relayoutLane(l) } }, '✕') : null
    grip.append(sw, h('span', { class: 'gdrag' }), photo, del)

    let header = card.get('header')
    if (!isBeat && !header && editable) { header = new Y.Text(); ydoc.transact(() => card.set('header', header), SETUP) }
    bindText(head, isBeat ? card.get('text') : (header || new Y.Text()), editable)
    const ctx = document.createElement('canvas').getContext('2d')
    const fit = () => {
      let size = isBeat ? 20 : 18
      const txt = head.value || head.placeholder
      for (; size > 9; size--) { ctx.font = `700 ${size}px 'Courier Prime', 'Courier New', monospace`; if (ctx.measureText(txt).width <= 182) break }
      head.style.fontSize = size + 'px'
    }
    head.addEventListener('input', fit)
    if (ta) bindText(ta, card.get('text'), editable)
    // show the caret as soon as a note is focused (nudge it so the browser paints it before any typing)
    for (const f of [head, ta]) f?.addEventListener('focus', () => requestAnimationFrame(() => { if (document.activeElement === f && f.selectionStart === f.selectionEnd) { const p = f.selectionStart; f.setSelectionRange(p, p) } }))

    let shownImg
    const paint = () => {
      el.style.left = card.get('x') + 'px'
      el.style.top = card.get('y') + 'px'
      el.style.height = cardH(card) + 'px'
      el.style.display = parked(card) ? 'none' : ''
      const col = card.get('color') || '#fff2a8'
      el.style.background = col
      el.style.setProperty('--ph', placeholderOn(col))
      el.style.color = inkFor(col)
      el.classList.toggle('dk', [1, 3, 5].reduce((n, i) => n + parseInt(col.slice(i, i + 2), 16), 0) < 384) // dark note: invert its texture
      sw.style.background = col
      fit()
      fillTags()
      const img = card.get('image') || null
      if (img !== shownImg) {
        shownImg = img
        pic.replaceChildren()
        pic.style.display = img ? '' : 'none'
        if (img) {
          const im = h('img', { alt: '' })
          imageUrl(img).then((u) => { if (shownImg === img) im.src = u }).catch(() => {})
          pic.append(im, editable ? h('span', { class: 'spic-x', title: 'Remove photo', onclick: () => { card.set('image', null); const l = card.get('lane'); if (l) relayoutLane(l) } }, '✕') : null)
        }
      }
    }
    card.observe(paint)
    paint()

    if (editable) grip.addEventListener('pointerdown', (e) => {
      if (e.target !== grip && !e.target.classList.contains('gdrag')) return
      e.preventDefault()
      const sx = e.clientX, sy = e.clientY, ox = card.get('x'), oy = card.get('y')
      grip.setPointerCapture(e.pointerId)
      el.classList.add('lifting')
      const at = (ev) => ({ x: Math.max(0, ox + (ev.clientX - sx) / S), y: Math.max(0, oy + (ev.clientY - sy) / S) })
      const move = (ev) => {
        const p = at(ev)
        const lane = laneAt(p.x + CW / 2, p.y + cardH(card) / 2)
        const q = lane ? p : settle(id, p.x, p.y)
        el.style.left = q.x + 'px'; el.style.top = q.y + 'px'
        laneEls.forEach((le, lid) => le.classList.toggle('drop', lid === lane))
        const over = overTray(ev.clientX, ev.clientY)
        tray.classList.toggle('drop', over)
        if (ev.clientX > wrap.getBoundingClientRect().right - 28) openTray()
      }
      const up = (ev) => {
        grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up)
        el.classList.remove('lifting')
        laneEls.forEach((le) => le.classList.remove('drop'))
        tray.classList.remove('drop')
        if (overTray(ev.clientX, ev.clientY)) { parkCard(id); return }
        const p = at(ev)
        dropCard(id, p.x, p.y)
        paint()
      }
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up)
    })
    el.__dispose = () => tagRefresh.delete(fillTags)
    return el
  }

  // ---------- lane element ----------
  function buildLane(id, lane) {
    const name = h('input', { class: 'lane-name', placeholder: 'Lane' })
    name.dataset.cur = 'lane:' + id
    bindText(name, lane.get('name'), editable)
    const flip = editable ? h('span', { class: 'gbtn', title: 'Row or column', onclick: () => { lane.set('orient', lane.get('orient') === 'col' ? 'row' : 'col'); relayoutLane(id) } }, '⇄') : null
    const del = editable ? h('span', { class: 'gbtn', title: 'Delete lane', onclick: () => {
      ydoc.transact(() => { members(id).forEach(([, c]) => c.set('lane', null)); lanes.delete(id) })
    } }, '✕') : null
    const head = h('div', { class: 'lane-head' }, name, h('span', { class: 'gdrag' }), flip, del)
    const el = h('div', { class: 'lane' }, head)
    if (editable) head.addEventListener('pointerdown', (e) => {
      if (e.target !== head && !e.target.classList.contains('gdrag')) return
      e.preventDefault()
      head.setPointerCapture(e.pointerId)
      const sx = e.clientX, sy = e.clientY, ox = lane.get('x'), oy = lane.get('y')
      let last = 0
      const put = (ev, commit) => {
        lane.set('x', Math.max(0, ox + (ev.clientX - sx) / S)); lane.set('y', Math.max(0, oy + (ev.clientY - sy) / S))
        if (commit || Date.now() - last > 80) { last = Date.now(); relayoutLane(id) }
      }
      const move = (ev) => put(ev, false)
      const up = (ev) => { head.removeEventListener('pointermove', move); head.removeEventListener('pointerup', up); put(ev, true) }
      head.addEventListener('pointermove', move); head.addEventListener('pointerup', up)
    })
    return el
  }
  function paintLane(id) {
    const r = laneRect(id), el = laneEls.get(id)
    el.style.left = r.x + 'px'; el.style.top = r.y + 'px'; el.style.width = r.w + 'px'; el.style.height = r.h + 'px'
    el.classList.toggle('col', lanes.get(id).get('orient') === 'col')
  }

  // ---------- keeping the view in step with the data ----------
  function extent() {
    let w = 0, b = 0
    cards.forEach((c) => { if (!parked(c)) { w = Math.max(w, (c.get('x') ?? 0) + CW); b = Math.max(b, (c.get('y') ?? 0) + cardH(c)) } })
    lanes.forEach((_, id) => { const r = laneRect(id); w = Math.max(w, r.x + r.w); b = Math.max(b, r.y + r.h) })
    // the sheet is exactly the window's height until a note passes the bottom edge
    const view = board.clientHeight / S
    const iw = Math.max(FIT_W, w + 300), ih = b > view ? b + GAP : view
    inner.style.width = iw + 'px'; inner.style.height = ih + 'px'
    guides.replaceChildren()
    const mode = getMode()
    if (mode === 'row') for (let y = Y0 - GAP / 2; y < ih; y += BH) guides.append(h('div', { class: 'gl gl-row', style: { top: y + 'px' } }))
    if (mode === 'col') for (let x = X0 - GAP / 2; x < iw; x += CP) guides.append(h('div', { class: 'gl gl-col', style: { left: x + 'px' } }))
    sizer.style.width = iw * S + 'px'; sizer.style.height = Math.floor(ih * S) + 'px'
  }

  const dropNote = (id) => { const el = els.get(id); el.__dispose?.(); el.remove(); els.delete(id); tiles.get(id)?.remove(); tiles.delete(id) }
  function sync() {
    // a restored version can put a new note or lane under the same id: start its element afresh
    for (const [id, el] of els) if (el.__of !== cards.get(id)) dropNote(id)
    for (const [id, el] of laneEls) if (el.__of !== lanes.get(id)) { el.remove(); laneEls.delete(id) }
    cards.forEach((card, id) => {
      if (!els.has(id)) { const el = build(id, card); el.__of = card; els.set(id, el); inner.append(el) }
      if (parked(card)) {
        if (!tiles.has(id)) { const t = buildTile(id, card); tiles.set(id, t) }
      } else if (tiles.has(id)) { tiles.get(id).remove(); tiles.delete(id) }
    })
    lanes.forEach((lane, id) => { if (!laneEls.has(id)) { const el = buildLane(id, lane); el.__of = lane; laneEls.set(id, el); inner.prepend(el) } })
    laneEls.forEach((_, id) => paintLane(id))
    const order = [...tiles].sort((a, b) => (cards.get(a[0]).get('parkedAt') ?? 0) - (cards.get(b[0]).get('parkedAt') ?? 0))
    trayList.replaceChildren(...order.map(([, t]) => t))
    trayCount.textContent = tiles.size ? String(tiles.size) : ''
    blank.hidden = cards.size > 0
    extent()
    tagRefresh.forEach((f) => f())   // keep every sticky's tag bubble in step, whatever changed
  }
  meta.observe(() => { rowCb.checked = getMode() === 'row'; colCb.checked = getMode() === 'col'; extent() })
  cards.observeDeep(sync)
  lanes.observeDeep(sync)
  sync()

  let first = true
  const ro = new ResizeObserver(() => { if (!board.clientWidth) return; if (userScale) extent(); else setScale(fitDefault()) })
  ro.observe(board)
  rotateStickyTextures(board)
  setScale(userScale || fitDefault())
  return {
    onShow() { if (!userScale && board.clientWidth) setScale(fitDefault()); first = false; tagRefresh.forEach((f) => f()); requestAnimationFrame(() => tagRefresh.forEach((f) => f())) },
    importBeatSheet,
    destroy() { ro.disconnect() },
  }
}
