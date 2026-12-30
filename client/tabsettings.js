// In-project gear, right sidebar, page colours, and undo history for colours and character cards
import { tooltip } from './tooltip.js'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { GEAR } from './home.js'
import { generalBlock } from './general.js'
import * as Y from 'yjs'
import { h, clamp } from './util.js'

const TABS = ['script', 'chars', 'scratch', 'beats']
const ALL = [...TABS, 'board', 'shots']
const BG = '#171e28' // --bg in 01-base.css
const toLin = (c) => (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
const toSrgb = (c) => Math.round(255 * clamp(c <= .0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - .055, 0, 1))
// lightness 0..1 and temperature -1 (cool) .. 1 (warm), in OKLab
function rgb(L, t) {
  const a = t * .015, b = t * .05
  const [l, m, s] = [L + .3963 * a + .2158 * b, L - .1056 * a - .0639 * b, L - .0895 * a - 1.2915 * b].map((v) => v ** 3)
  return [4.0767 * l - 3.3077 * m + .231 * s, -1.2684 * l + 2.6098 * m - .3413 * s, -.0042 * l - .7034 * m + 1.7076 * s].map(toSrgb)
}
const hexOf = (L, t) => '#' + rgb(L, t).map((v) => v.toString(16).padStart(2, '0')).join('')
const lin = (hex) => [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255))
function point(hex) {
  const [r, g, b] = lin(hex)
  const [l, m, s] = [.4122 * r + .5363 * g + .0514 * b, .2119 * r + .6807 * g + .1074 * b, .0883 * r + .2817 * g + .63 * b].map(Math.cbrt)
  return [.2105 * l + .7936 * m - .0041 * s, clamp((.0259 * l + .7828 * m - .8087 * s) / .05, -1, 1)]
}
const isDark = (hex) => { const [r, g, b] = lin(hex); const y = .2126 * r + .7152 * g + .0722 * b; return (y > .008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y) < 50 }

// the title page's faded gray, moved toward black or white only as far as 3:1 contrast needs
export function placeholderOn(paper) {
  const lum = (c) => { const [r, g, b] = c.map((v) => toLin(v / 255)); return .2126 * r + .7152 * g + .0722 * b }
  const bg = lum([1, 3, 5].map((i) => parseInt(paper.slice(i, i + 2), 16)))
  const passes = (c) => { const y = lum(c); return (Math.max(y, bg) + .05) / (Math.min(y, bg) + .05) >= 3 }
  const base = [185, 182, 173]
  for (let t = 0; t <= 1.001; t += .01) {
    for (const to of [0, 255]) {
      const c = base.map((v) => Math.round(v + (to - v) * t))
      if (passes(c)) return `rgb(${c.join(',')})`
    }
  }
  return 'rgb(185,182,173)'
}

export function mountTabSettings(root, sidebar, ydoc, editable, tabOf, { labels, scriptEditor }) {
  const ui = ydoc.getMap('ui')
  const undo = new Y.UndoManager([ui, ydoc.getArray('characters'), ...['header', 'titlepage', 'shots', 'scenes', 'shotmeta', 'shotmarks',
    'cards', 'lanes', 'tags', 'boardmeta', 'beats', 'beatmeta', 'scratch', 'scratchmeta'].map((name) => ydoc.getMap(name))])
  // each scratchpad's writing is its own fragment. Typing in one has its own history; this is for deleting a whole pad
  const pads = ydoc.getMap('scratchmeta')
  const trackPads = () => undo.addToScope((pads.get('list') || []).map((p) => ydoc.getXmlFragment('scratchdoc-' + p.id)))
  trackPads(); pads.observe(trackPads)
  // the screenplay text keeps its own history; it joins in when you press Ctrl+Z on another tab
  const script = scriptEditor && yUndoPluginKey.getState(scriptEditor.state)?.undoManager
  const stamp = (e) => e.stackItem.meta.set('at', Date.now())
  script?.on('stack-item-added', stamp); script?.on('stack-item-updated', stamp)
  // the tab each tracked change was made on, carried across to its redo step and back
  let movingFrom = null
  undo.on('stack-item-added', (e) => { stamp(e); e.stackItem.meta.set('tab', movingFrom || tabOf()) })
  // every button press (and every ✕) starts a new undo step, so "Clear all" never merges with the edit before it
  const newStep = (e) => e.target.closest?.('button, .gbtn, .tile-x, .scratch-x, .sb-del, .menu-item') && undo.stopCapturing()
  document.addEventListener('click', newStep, true)

  const toast = (from) => {
    document.querySelector('.undo-toast')?.remove()
    const el = h('div', { class: 'undo-toast', role: 'status' }, '1 Undone in ' + labels[from])
    document.body.append(el)
    setTimeout(() => el.remove(), 30000)
  }
  // Undo or redo the most recent step, whichever tab it was made on
  const step = (redo) => {
    const here = tabOf(), top = (m) => (redo ? m?.redoStack : m?.undoStack)?.at(-1)
    const ours = top(undo), theirs = here === 'script' ? null : top(script)
    if (theirs && !(ours?.meta.get('at') > theirs.meta.get('at'))) {
      if (redo) scriptEditor.commands.redo(); else if (scriptEditor.commands.undo()) toast('script')
      return true
    }
    if (!ours) return false
    movingFrom = ours.meta.get('tab')
    if (redo) undo.redo(); else undo.undo()
    if (!redo && movingFrom !== here) toast(movingFrom)
    movingFrom = null
    return true
  }
  // Ctrl+Z inside a text editor goes to whichever happened last: typing there, or a change tracked here
  let typedAt = 0, redoHere = false
  const typed = (e) => { if (e.target.closest?.('.ProseMirror, .fmt-bar')) { typedAt = Date.now(); redoHere = false } }
  for (const type of ['beforeinput', 'change', 'click']) document.addEventListener(type, typed, true)
  const paint = (tab, hex) => {
    if (hex) root.style.setProperty('--pg-' + tab, hex); else root.style.removeProperty('--pg-' + tab)
    root.classList.toggle('set-' + tab, !!hex)
    if (tab === 'script') root.style.setProperty('--ph', placeholderOn(hex || '#f3efe9'))
    // white and near-white paper has no room above it for highlights, so its textures are shaded down (08-textures.css)
    if (tab === 'script') root.classList.toggle('white-script', !!hex && [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) >= 0xeb))
    root.classList.toggle('dk-' + tab, !!hex && isDark(hex))
  }
  // each tab chooses for itself whether it follows the shared colour (on unless switched off)
  const synced = (k) => ui.get('sync-' + k) ?? ui.get('sync') !== false
  // paper texture is set per tab and never synced; character sheets start with it on
  const texKey = (k) => (k === 'script' ? 'crumple' : 'crumple-' + k)
  const textured = (k) => ui.get(texKey(k)) ?? k === 'chars'
  const targets = (tab) => (synced(tab) ? TABS.filter(synced) : [tab])
  // synced tabs read one shared colour; projects saved before it existed fall back to the screenplay's
  const shared = () => (ui.has('paper') ? ui.get('paper') : ui.get('script'))
  const colorOf = (k) => (synced(k) ? shared() : ui.get(k)) || undefined
  // one transaction per finished action, so a whole drag is a single undo step
  const act = (fn) => { if (!editable) return; undo.stopCapturing(); ydoc.transact(fn); undo.stopCapturing() }
  const store = (tab, hex) => (hex ? ui.set(tab, hex) : ui.delete(tab))
  const storePaper = (tab, hex) => (synced(tab) ? ui.set('paper', hex || '') : store(tab, hex))

  // the background behind the pages; synced means one colour for every tab
  const bgSynced = () => ui.get('bgsync') !== false
  const bgOf = (k) => ui.get(bgSynced() ? 'bg' : 'bg-' + k)
  const storeBg = (k, hex) => { const key = bgSynced() ? 'bg' : 'bg-' + k; if (hex) ui.set(key, hex); else ui.delete(key) }
  // set on <html> because the page body draws the background
  const paintBg = (hex) => { document.documentElement.style.setProperty('--sb-to', hex && !isDark(hex) ? '#000' : '#fff'); if (hex) document.documentElement.style.setProperty('--bg', hex); else document.documentElement.style.removeProperty('--bg') }

  const gear = h('button', { class: 'fab rgear', 'aria-label': 'Settings' })
  gear.innerHTML = GEAR
  tooltip(gear, 'Settings')
  const panel = h('div', { class: 'set-panel' })
  let tab = tabOf(), refresh = () => {}

  // the colour square, hex box and reset button
  function picker(fallback, preview, commit, saved) {
    const cv = h('canvas', { width: 80, height: 80 }), ctx = cv.getContext('2d'), img = ctx.createImageData(80, 80)
    for (let y = 0; y < 80; y++) for (let x = 0; x < 80; x++) img.data.set([...rgb(1 - y / 79, x / 39.5 - 1), 255], (y * 80 + x) * 4)
    ctx.putImageData(img, 0, 0)
    const dot = h('i', {}), pad = h('div', { class: 'pg-pad', title: 'Across: cool to warm. Up and down: white to black.' }, cv, dot)
    const hex = h('input', { maxLength: 7, spellcheck: false, 'aria-label': 'Hex color', disabled: !editable })
    const show = (v) => {
      const c = v || fallback(), [L, t] = point(c)
      dot.style.left = (t + 1) * 50 + '%'; dot.style.top = (1 - clamp(L, 0, 1)) * 100 + '%'
      if (document.activeElement !== hex) hex.value = c
    }
    let drag = null
    const move = (e) => {
      const r = pad.getBoundingClientRect()
      drag = hexOf(1 - clamp((e.clientY - r.top) / r.height, 0, 1), clamp((e.clientX - r.left) / r.width, 0, 1) * 2 - 1)
      preview(drag); show(drag)
    }
    // without preventDefault some browsers drag the canvas away as a ghost image
    pad.ondragstart = (e) => e.preventDefault()
    pad.onpointerdown = (e) => { e.preventDefault(); if (!editable) return; hex.blur(); pad.setPointerCapture(e.pointerId); move(e) }
    pad.onpointermove = (e) => pad.hasPointerCapture(e.pointerId) && move(e)
    pad.onlostpointercapture = () => { if (drag) commit(drag); drag = null }
    hex.onchange = () => { const v = '#' + hex.value.trim().replace('#', '').toLowerCase(); if (/^#[0-9a-f]{6}$/.test(v)) commit(v); else show(saved()) }
    return { show, els: [pad, hex, h('button', { disabled: !editable, onclick: () => commit(null) }, 'Reset to default')] }
  }

  function draw() {
    refresh = () => {}
    const onPaper = TABS.includes(tab)      // sticky notes and storyboard have no sheet to colour
    const paper = picker(() => '#f3efe9',
      (v) => { for (const k of targets(tab)) paint(k, v) },
      (v) => act(() => storePaper(tab, v)), () => colorOf(tab))
    const back = picker(() => BG, (v) => paintBg(v), (v) => act(() => storeBg(tab, v)), () => bgOf(tab))
    const bgSync = h('input', { type: 'checkbox', disabled: !editable })
    bgSync.onchange = () => act(() => {
      const v = bgOf(tab)
      for (const k of ALL) { if (v) ui.set('bg-' + k, v); else ui.delete('bg-' + k) }
      if (v) ui.set('bg', v); else ui.delete('bg')
      ui.set('bgsync', bgSync.checked)
    })
    const cork = h('input', { type: 'checkbox', disabled: !editable })
    cork.onchange = () => act(() => ui.set('cork-' + tab, cork.checked))
    const sync = h('input', { type: 'checkbox', disabled: !editable })
    const crumple = h('input', { type: 'checkbox', disabled: !editable })
    crumple.onchange = () => act(() => ui.set(texKey(tab), crumple.checked))
    // a viewing preference, so it stays in this browser and view-only users can use it too
    const info = h('input', { type: 'checkbox', checked: root.classList.contains('show-info') })
    info.onchange = () => {
      root.classList.toggle('show-info', info.checked)
      try { localStorage.setItem('scripe_info', info.checked ? '1' : '') } catch {}
    }
    const zenInfo = h('input', { type: 'checkbox', checked: root.classList.contains('show-info-zen') })
    zenInfo.onchange = () => {
      root.classList.toggle('show-info-zen', zenInfo.checked)
      try { localStorage.setItem('scripe_info_zen', zenInfo.checked ? '1' : '') } catch {}
    }
    // Scripe's own text cursor: on unless this browser has switched it off
    const cursor = h('input', { type: 'checkbox', checked: root.classList.contains('cur-custom') })
    cursor.onchange = () => {
      root.classList.toggle('cur-custom', cursor.checked)
      try { localStorage.setItem('scripe_cursor', cursor.checked ? '' : '0') } catch {}
    }
    // scene heading looks: both on unless this browser has switched them off
    const onByDefault = (label, cls, key) => {
      const box = h('input', { type: 'checkbox', checked: !root.classList.contains(cls) })
      box.onchange = () => {
        root.classList.toggle(cls, !box.checked)
        try { localStorage.setItem(key, box.checked ? '' : '0') } catch {}
      }
      return h('label', {}, box, ' ' + label)
    }
    // off: this tab keeps the colour it is showing. on: it picks the shared colour straight back up
    sync.onchange = () => act(() => {
      if (!sync.checked) { const v = colorOf(tab); if (!ui.has('paper')) ui.set('paper', shared() || ''); store(tab, v) }
      ui.set('sync-' + tab, sync.checked)
    })
    refresh = () => { sync.checked = synced(tab); crumple.checked = textured(tab); paper.show(colorOf(tab)); bgSync.checked = bgSynced(); back.show(bgOf(tab)); cork.checked = !!ui.get('cork-' + tab) }
    // built like the graphs panel: header, then a divider and heading per group
    const section = (title, ...body) => [h('hr', { class: 'g-rule' }), h('h3', { class: 'g-head' }, title), h('div', { class: 'pg-box' }, ...body)]
    const close = tab === 'script' && h('button', { class: 'ghost', title: 'Close', 'aria-label': 'Close settings', onclick: () => sidebar.close() }, '\u2715')
    const condense = h('input', { type: 'checkbox', checked: root.classList.contains('condense-types') })
    condense.onchange = () => {
      root.classList.toggle('condense-types', condense.checked)
      try { localStorage.setItem('scripe_condense_types', condense.checked ? '1' : '') } catch {}
    }
    const shotToggle = () => {
      const box = h('input', { type: 'checkbox', checked: root.classList.contains('show-shots') })
      box.onchange = () => {
        root.classList.toggle('show-shots', box.checked)
        try { localStorage.setItem('scripe_shots', box.checked ? '1' : '') } catch {}
        window.dispatchEvent(new Event('scripe:shots'))
      }
      return h('label', {}, box, ' Show Shots')
    }
    panel.replaceChildren(
      h('div', { class: 'cbar-head' }, h('strong', {}, 'Settings'), h('span', { class: 'spacer' }), ...(close ? [close] : [])),
      ...(tab === 'shots' ? section('Storyboards', ...[['keepIO', ' Skip letters I and O'], ['keepSZ', ' Skip letters S and Z']].map(([key, text]) => {
        const meta = ydoc.getMap('shotmeta'), box = h('input', { type: 'checkbox', checked: !meta.get(key), disabled: !editable })
        box.onchange = () => meta.set(key, !box.checked)
        return h('label', {}, box, text)
      })) : []),
      ...(tab === 'script' ? section('General', h('label', {}, cursor, ' High-visibility cursor'), h('label', {}, condense, ' Condense type modes'),
        onByDefault('Highlight scene headers', 'no-scene-hl', 'scripe_scene_hl'), generalBlock()) : []),
      ...(tab === 'script' ? section('Shooting Script', shotToggle(), onByDefault('Show scene numbering', 'hide-snum', 'scripe_snum')) : []),
      ...(onPaper ? section('Paper', ...paper.els, h('label', {}, sync, ' Sync color with other tabs'), h('label', {}, crumple, ' Show paper texture')) : []),
      ...section('Background', ...back.els, h('label', {}, bgSync, ' Sync background across tabs'),
        tab === 'board' || tab === 'shots' ? h('label', {}, cork, ' Show cork texture') : null),
      ...(tab === 'script' ? section('Info', onByDefault('Show counters', 'hide-counters', 'scripe_counters'), h('label', {}, info, ' Show additional info in editor'), h('label', {}, zenInfo, ' Show info in fullscreen')) : []))
    refresh()
  }
  const apply = () => {
    TABS.forEach((k) => paint(k, colorOf(k)))
    TABS.forEach((k) => root.classList.toggle(texKey(k), textured(k)))
    paintBg(bgOf(tabOf()))
    for (const k of ['board', 'shots']) root.classList.toggle('cork-' + k, !!ui.get('cork-' + k))
    refresh()
  }
  ui.observe(apply)
  try { root.classList.toggle('condense-types', localStorage.getItem('scripe_condense_types') === '1') } catch {}
  let ownCursor = true
  try { ownCursor = localStorage.getItem('scripe_cursor') !== '0' } catch {}
  root.classList.toggle('cur-custom', ownCursor)
  try { root.classList.toggle('show-shots', !!localStorage.getItem('scripe_shots')) } catch {}
  try { root.classList.toggle('show-info', !!localStorage.getItem('scripe_info')) } catch {}
  try { root.classList.toggle('show-info-zen', !!localStorage.getItem('scripe_info_zen')) } catch {}
  try { root.classList.toggle('hide-counters', localStorage.getItem('scripe_counters') === '0') } catch {}

  try { root.classList.toggle('hide-snum', localStorage.getItem('scripe_snum') === '0') } catch {}
  try { root.classList.toggle('no-scene-hl', localStorage.getItem('scripe_scene_hl') === '0') } catch {}
  sidebar.add('settings', panel, gear)
  const sync = () => {
    tab = tabOf(); draw(); paintBg(bgOf(tab))
    const view = sidebar.current()
    // each of these belongs to one tab, where its button is
    if ((tab !== 'script' && ['cat', 'graph', 'comments', 'tips'].includes(view)) || (tab !== 'scratch' && view?.startsWith('comments:'))) sidebar.close()
  }
  const key = (e) => {
    if (e.key === 'Escape') return sidebar.close()
    const k = e.key.toLowerCase(), redo = k === 'y' || (k === 'z' && e.shiftKey)
    if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y') || !editable) return
    if (e.target.closest?.('.find-win, .chatwin, .cmt, .modal')) return // boxes that aren't part of the project keep the browser's own undo
    if (e.target.closest?.('.ProseMirror') && !(redo ? redoHere : undo.undoStack.at(-1)?.meta.get('at') > typedAt)) return
    redoHere = !redo || undo.redoStack.length > 1
    if (step(redo)) { e.preventDefault(); e.stopPropagation() }
  }
  document.addEventListener('keydown', key, true)
  window.addEventListener('hashchange', sync); window.addEventListener('scripe-tab', sync)
  root.append(sidebar.el, gear)
  sync(); apply()
  return () => { paintBg(null); pads.unobserve(trackPads); document.removeEventListener('click', newStep, true); script?.off('stack-item-added', stamp); script?.off('stack-item-updated', stamp); document.removeEventListener('keydown', key, true); window.removeEventListener('hashchange', sync); window.removeEventListener('scripe-tab', sync); for (const type of ['beforeinput', 'change', 'click']) document.removeEventListener(type, typed, true); undo.destroy() }
}
