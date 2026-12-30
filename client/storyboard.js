// Storyboard frames and shot headers.

import { shotLabel, sceneNumber } from './shotmarks.js'
import COPY_ICON from '@phosphor-icons/core/assets/regular/copy.svg?raw'
// Cyan, Magenta, Lime, Purple, Yellow, Light Blue, Orange, White, Blue, Pink, Light Gray, Red, Gray, Green, Black, Brown
const DOTS = ['#00ffff', '#ff00ff', '#80ff00', '#8b2fc9', '#ffe600', '#7ec8ff', '#ff8c00', '#ffffff', '#1f4fff', '#ff8fbf', '#c9c9c9', '#e32222', '#7a7a7a', '#178a2e', '#000000', '#8b5a2b']
const CHAIN = '<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8"/></svg>'
import LINK_ICON from '@phosphor-icons/core/assets/regular/link-simple.svg?raw'
import { openDraw, DRAW_ICON } from './draw.js'
import { zip } from './exporters.js'
import { openTemplates, TPL_ICON } from './shottemplates.js'
import { findButton } from './findreplace.js'
import * as Y from 'yjs'
import { spellButton } from './spellcheck.js'
import { h, bindText, session } from './util.js'
import { popup } from './board.js'

// Shot types offered while typing in the header of a frame: [abbreviation, description]
export const SHOT_TYPES = [
  ['EST', 'Establishing shot'], ['EWS', 'Extreme wide shot'], ['WS', 'Wide shot'], ['MWS', 'Medium wide shot'], ['MS', 'Medium shot'],
  ['MCU', 'Medium close-up'], ['CU', 'Close-up'], ['ECU', 'Extreme close-up'], ['OTS', 'Over the shoulder'], ['2S', 'Two shot'],
  ['3S', 'Three shot'], ['GROUP', 'Group shot'], ['POV', 'Point of view'], ['INSERT', 'Insert'], ['CUTAWAY', 'Cutaway'],
  ['REACTION', 'Reaction shot'], ['HA', 'High angle'], ['LA', 'Low angle'], ['EL', 'Eye level'], ['DUTCH', 'Dutch angle'],
  ['BEV', "Bird's-eye view"], ['AERIAL', 'Aerial shot'], ['PAN', 'Pan'], ['TILT', 'Tilt'], ['DOLLY', 'Dolly'], ['TRACK', 'Tracking shot'],
  ['ZOOM', 'Zoom'], ['HH', 'Handheld'], ['STEADI', 'Steadicam'], ['CRANE', 'Crane shot'], ['SILH', 'Silhouette'], ['SPLIT', 'Split screen'],
]
const label = ([a, d]) => `${a} – ${d}`

const CAP_H = 30 + 56 + 24          // header + two-line caption + padding under the picture
const GAP = 18

const CHEVRON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>'
const UNLINK_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 17H7A5 5 0 0 1 7 7h1M15 7h2a5 5 0 0 1 3.5 8.5M4 4l16 16"/></svg>'

export function mountStoryboard(root, ydoc, editable, { projectId, getSceneHeadings = () => [], getBeats = () => [], script }) {
  const shots = ydoc.getMap('shots'), meta = ydoc.getMap('shotmeta'), scenes = ydoc.getMap('scenes')
  const secEls = new Map()
  const collapseKey = `scripe_sb_collapsed_${projectId}`
  let collapsed = new Set()
  try { collapsed = new Set(JSON.parse(localStorage.getItem(collapseKey)) || []) } catch {}
  let view = null            // null = every scene; otherwise the id of the one scene on show
  let lastScene = null       // the scene you last clicked in: new shots go there
  const els = new Map()
  const imgUrls = new Map()
  const getRows = () => Math.min(5, Math.max(3, Math.round((Number(meta.get('rows')) || 4) * 2) / 2))

  // ---------- toolbar ----------
  const rowSel = h('input', { type: 'range', min: 1, max: 5, step: 1, value: 3, disabled: !editable, class: 'zoom sizer', title: 'Frame size' })
  const rowLbl = h('span', {}, '3')
  rowSel.addEventListener('input', () => meta.set('rows', 5 - (Number(rowSel.value) - 1) / 2))
  const sceneBtn = h('button', { class: 'scenepick', title: 'Pick a scene, or import scenes', onclick: () => openScenes() })
  const note = h('span', { class: 'muted' })
  let noteTimer = null
  const say = (msg) => { note.textContent = msg; clearTimeout(noteTimer); noteTimer = setTimeout(() => (note.textContent = ''), 5000) }
  const RATIOS = ['4:3', '1.33:1', '1.37:1', '1.43:1', '16:9', '1.85:1', '17:9', '1.90:1', '2:1', '2.39:1', '2.4:1', '2.76:1']
  const arSel = h('select', { disabled: !editable }, ...RATIOS.map((r) => h('option', { value: r }, r)))
  const paintAr = () => {
    arSel.value = meta.get('aspect') || '16:9'
    const [a, b] = arSel.value.split(':').map(Number)
    root.style.setProperty('--ar', a / b)
  }
  arSel.addEventListener('change', () => meta.set('aspect', arSel.value))
  meta.observe(paintAr); paintAr(); root.classList.add('shots-panel')
  const importBtn = h('button', { disabled: !editable, 'aria-haspopup': 'menu', onclick: () => {
    let close = () => {}
    const item = (label, fn) => h('div', { class: 'menu-item', role: 'menuitem', onclick: () => { close(); fn() } }, label)
    close = popup(importBtn, h('div', { class: 'menu' }, item('From screenplay', fromScreenplay), item('From beat sheet', fromBeats), item('From sticky notes', fromStickies)))
  } }, 'Import \u25be')
  const bar = h('div', { class: 'script-toolbar' },
    h('button', { class: 'primary', disabled: !editable, onclick: () => addShot() }, '+ Shot'),
    h('button', { class: 'primary', disabled: !editable, onclick: () => addScene() }, '+ Scene'),
    sceneBtn,
    importBtn,
    h('label', { class: 'check' }, 'Aspect ratio', arSel), h('label', { class: 'zoomlabel' }, 'Size', rowSel, rowLbl),
    spellButton(), findButton(), h('span', { class: 'spacer' }), note,
    editable ? null : h('span', { class: 'muted' }, 'View-only'),
    h('span', { class: 'muted' }, 'Drag the shot letter to reorder'),
    h('button', { class: 'clearbtn', disabled: !editable, title: 'Delete every scene (shots stay under \"No scene\")', onclick: () => clearScenes() }, 'Clear all scenes'))
  const stack = h('div', { class: 'sb-stack' })
  const area = h('div', { class: 'sb-area' }, stack)
  root.append(bar, area)
  const dropLine = h('div', { class: 'sc-dropline' })
  dropLine.hidden = true
  area.append(dropLine)
  // where a dragged scene would land: before the first scene whose middle is below the pointer, else at the end
  function dropSpot(y) {
    const els = [...stack.children].filter((el) => !el.classList.contains('loose'))
    let i = els.findIndex((el) => { const r = el.getBoundingClientRect(); return y < r.top + r.height / 2 })
    if (i < 0) i = els.length
    return { els, i }
  }
  area.addEventListener('dragover', (e) => {
    if (!editable || !e.dataTransfer.types.includes('text/x-scene')) return
    e.preventDefault()
    const { els, i } = dropSpot(e.clientY)
    if (!els.length) return
    const prev = els[i - 1], next = els[i]
    const top = !prev ? next.offsetTop - 7 : !next ? prev.offsetTop + prev.offsetHeight + 7 : (prev.offsetTop + prev.offsetHeight + next.offsetTop) / 2
    Object.assign(dropLine.style, { top: stack.offsetTop + top - 2 + 'px', left: stack.offsetLeft + 'px', width: stack.offsetWidth + 'px' })
    dropLine.hidden = false
  })
  area.addEventListener('dragleave', (e) => { if (!area.contains(e.relatedTarget)) dropLine.hidden = true })
  area.addEventListener('drop', (e) => {
    const from = editable && e.dataTransfer.getData('text/x-scene')
    dropLine.hidden = true
    if (!from) return
    e.preventDefault()
    const { els, i } = dropSpot(e.clientY)
    const ids = els.map((el) => [...secEls].find(([, x]) => x === el)?.[0])
    if (ids.length) i < ids.length ? dropScene(from, ids[i], false) : dropScene(from, ids.at(-1), true)
  })

  // ---------- sizing: N rows of frames fill the height of the window ----------
  function layout() {
    const rows = getRows()
    rowSel.value = String((5 - rows) * 2 + 1); rowLbl.textContent = rowSel.value
    const avail = (area.clientHeight || 700) - GAP * (rows + 1)
    const picH = Math.max(110, Math.floor(avail / rows) - CAP_H)
    const picW = Math.round(picH * 16 / 9)
    area.style.setProperty('--sb-w', picW + 'px')
    area.style.setProperty('--sb-rows', rows)
  }

  // ---------- images ----------
  async function imageUrl(id) {
    if (imgUrls.has(id)) return imgUrls.get(id)
    const p = fetch(`/api/projects/${projectId}/images/${id}`, { headers: { authorization: 'Bearer ' + session.token } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b))
    imgUrls.set(id, p)
    return p
  }
  async function shrink(file) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Choose a JPEG, PNG, WebP or GIF image.')
    if (file.size > 12 * 1024 * 1024) throw new Error('That image is over 12 MB. Pick a smaller one.')
    const bmp = await createImageBitmap(file)
    const k = Math.min(1, 1280 / Math.max(bmp.width, bmp.height))
    const cv = document.createElement('canvas')
    cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
    const g = cv.getContext('2d')
    g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height)
    for (const q of [0.82, 0.65, 0.5, 0.35]) {
      const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q))
      if (blob && blob.size <= 1500 * 1024) return blob
    }
    throw new Error('That image is still too large after shrinking it.')
  }
  async function upload(file) {
    const blob = await shrink(file)
    const res = await fetch(`/api/projects/${projectId}/images`, { method: 'POST', headers: { authorization: 'Bearer ' + session.token, 'content-type': blob.type || 'image/jpeg' }, body: blob })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Upload failed.')
    return data.id
  }

  // ---------- data ----------
  const sorted = () => [...shots].sort((a, b) => (a[1].get('order') ?? 0) - (b[1].get('order') ?? 0))
  const sortedScenes = () => [...scenes].sort((a, b) => (a[1].get('order') ?? 0) - (b[1].get('order') ?? 0))
  const sceneOf = (shot) => { const sc = shot.get('scene'); return sc && scenes.has(sc) ? sc : null }
  function targetScene() {
    if (view && scenes.has(view)) return view
    if (lastScene && scenes.has(lastScene)) return lastScene
    return sortedScenes().at(-1)?.[0] ?? null
  }
  function addShot(sceneId) {
    const s = new Y.Map()
    const id = crypto.randomUUID()
    const last = sorted().at(-1)
    let into = sceneId === undefined ? targetScene() : sceneId
    ydoc.transact(() => {
      // the very first shot gets a scene of its own
      if (!into && !shots.size && !scenes.size) { into = addScene('', null, false); lastScene = into }
      s.set('order', (last ? (last[1].get('order') ?? 0) : 0) + 1)
      if (into) s.set('scene', into)
      s.set('header', new Y.Text())
      s.set('text', new Y.Text())
      shots.set(id, s)
    })
    if (into && collapsed.has(into)) { collapsed.delete(into); saveCollapsed() }
    requestAnimationFrame(() => els.get(id)?.querySelector('.sb-head')?.focus())
  }
  function moveShot(id, beforeId, sceneId) {
    ydoc.transact(() => {
      if (sceneId !== undefined && (shots.get(id).get('scene') || null) !== sceneId) shots.get(id).set('scene', sceneId)
      const ids = sorted().map(([i]) => i).filter((i) => i !== id)
      const at = beforeId ? ids.indexOf(beforeId) : ids.length
      ids.splice(at < 0 ? ids.length : at, 0, id)
      ids.forEach((i, n) => { const s = shots.get(i); if (s.get('order') !== n) s.set('order', n) })
    })
  }


  // ---------- scenes ----------
  // the scene new shots go into is outlined
  function markSelected() { for (const [i, el] of secEls) el.classList.toggle('sel', i === (view || lastScene)) }
  function dropScene(from, to, after) {
    if (from === to) return
    const ids = sortedScenes().map(([i]) => i).filter((i) => i !== from)
    ids.splice(ids.indexOf(to) + (after ? 1 : 0), 0, from)
    ydoc.transact(() => ids.forEach((i, n) => { const sc = scenes.get(i); if (sc && sc.get('order') !== n) sc.set('order', n) }))
  }
  const saveCollapsed = () => { try { localStorage.setItem(collapseKey, JSON.stringify([...collapsed])) } catch {} }
  function addScene(name = '', src, focus = true) {
    const id = crypto.randomUUID()
    const sc = new Y.Map(), yn = new Y.Text()
    if (name) yn.insert(0, name)
    const last = sortedScenes().at(-1)
    ydoc.transact(() => {
      sc.set('order', (last ? (last[1].get('order') ?? 0) : 0) + 1)
      sc.set('name', yn)
      if (src) sc.set('src', src)
      scenes.set(id, sc)
    })
    if (!name && focus) {
      if (view) view = id
      lastScene = id
      sync()
      requestAnimationFrame(() => { secEls.get(id)?.scrollIntoView({ block: 'nearest' }); secEls.get(id)?.querySelector('.sc-name')?.focus() })
    }
    return id
  }
  function deleteScene(id) {
    ydoc.transact(() => {
      shots.forEach((s) => { if (s.get('scene') === id) s.set('scene', null) })
      scenes.delete(id)
    })
    if (view === id) view = null
    if (lastScene === id) lastScene = null
  }
  function clearScenes() {
    ydoc.transact(() => {
      shots.forEach((s) => { if (s.get('scene')) s.set('scene', null) })
      Array.from(scenes.keys()).forEach((k) => scenes.delete(k))
    })
    view = null; lastScene = null
  }
  // which group "Clear scene shots" means: a scene id, null for shots with no scene, undefined if it can't tell
  function currentGroup() {
    if (view && scenes.has(view)) return view
    if (!scenes.size) return null
    if (lastScene === 'none' || (lastScene && scenes.has(lastScene))) return lastScene === 'none' ? null : lastScene
    const used = new Set([...shots.values()].map(sceneOf))
    return used.size === 1 ? [...used][0] : undefined
  }
  function clearShots(group) {
    if (group === undefined) return say('Click into a scene first, then clear its shots.')
    const ids = [...shots].filter(([, s]) => sceneOf(s) === group).map(([k]) => k)
    if (!ids.length) return say('No shots to clear.')
    ydoc.transact(() => ids.forEach((k) => shots.delete(k)))
  }
  function moveScene(id, dir) {
    const ids = sortedScenes().map(([i]) => i)
    const at = ids.indexOf(id), to = at + dir
    if (at < 0 || to < 0 || to >= ids.length) return
    ids.splice(to, 0, ids.splice(at, 1)[0])
    ydoc.transact(() => ids.forEach((i, n) => { const sc = scenes.get(i); if (sc.get('order') !== n) sc.set('order', n) }))
  }
  // Add one scene per name, skipping names that are already a scene (a name that really appears twice becomes two scenes)
  function importNames(names, from) {
    const have = new Map()
    scenes.forEach((sc) => { const k = (sc.get('name')?.toString() || '').trim().toLowerCase(); if (k) have.set(k, (have.get(k) || 0) + 1) })
    const seen = new Map()
    let added = 0
    ydoc.transact(() => {
      for (const raw of names) {
        const name = String(raw || '').replace(/\s+/g, ' ').trim().slice(0, 120)
        if (!name) continue
        const k = name.toLowerCase(), nth = seen.get(k) || 0
        seen.set(k, nth + 1)
        if (nth < (have.get(k) || 0)) continue
        addScene(name, from)
        added++
      }
    })
    say(added ? `Added ${added} ${added === 1 ? 'scene' : 'scenes'} from ${from}.` : `No new scenes to add from ${from}.`)
    return added
  }
  const fromScript = () => importNames(getSceneHeadings(), 'the script')
  // every scene in the screenplay, numbered as it is there; scenes already here are matched by name, not duplicated
  function fromScreenplay() {
    const used = new Set()
    let added = 0
    ydoc.transact(() => {
      getSceneHeadings().forEach((raw, i) => {
        const name = raw.replace(/\s+/g, ' ').trim().slice(0, 120)
        let id = sortedScenes().find(([k, sc]) => !used.has(k) && (sc.get('name')?.toString() || '').trim().toUpperCase() === name)?.[0]
        if (!id) { id = addScene(name, 'the script', false); added++ }
        used.add(id)
        scenes.get(id).set('num', String(i + 1)); scenes.get(id).set('order', i + 1)
      })
      sortedScenes().filter(([k]) => !used.has(k)).forEach(([, sc], i) => sc.set('order', used.size + i + 1))
    })
    say(added ? `Added ${added} ${added === 1 ? 'scene' : 'scenes'}.` : 'All screenplay scenes are already here.')
  }
  const fromBeats = () => importNames(getBeats().map((b) => b.name), 'the beat sheet')
  const fromStickies = () => {
    const rows = []
    ydoc.getMap('cards').forEach((c) => {
      const t = (c.get('text')?.toString() || '').trim()
      if (t) rows.push({ t: t.split('\n')[0], x: c.get('x') ?? 0, y: c.get('y') ?? 0 })
    })
    rows.sort((a, b) => a.y - b.y || a.x - b.x)
    return importNames(rows.map((r) => r.t), 'sticky notes')
  }

  // the scene dropdown: pick a scene to look at, with the import buttons at the bottom
  function openScenes() {
    let close = () => {}
    const pick = (id) => { view = id; close(); sync(); area.scrollTop = 0 }
    const count = (id) => [...shots].filter(([, s]) => sceneOf(s) === id).length
    const list = h('div', { class: 'sc-list' },
      h('div', { class: 'menu-item' + (view === null ? ' on' : ''), onclick: () => pick(null) }, 'All scenes', h('span', { class: 'sc-n' }, String(shots.size))),
      ...sortedScenes().map(([id, sc]) => h('div', { class: 'menu-item' + (view === id ? ' on' : ''), onclick: () => pick(id) },
        sc.get('name')?.toString().trim() || 'Untitled scene', h('span', { class: 'sc-n' }, String(count(id))))),
      scenes.size ? null : h('div', { class: 'muted sc-none' }, 'No scenes yet. Use + Scene, or Import.'))
    close = popup(sceneBtn, h('div', { class: 'menu sc-menu' }, list))
  }

  // one scene = a header (fold arrow, name, count, buttons) and a grid of its frames
  function buildSection(id, sc) {
    if (!sc.get('name') && editable) sc.set('name', new Y.Text())
    const chev = h('button', { type: 'button', class: 'sc-chev', title: 'Show or hide the shots', 'aria-label': 'Show or hide the shots', innerHTML: CHEVRON })
    const name = h('input', { class: 'sc-name', placeholder: 'Scene name', spellcheck: false, autocomplete: 'off' })
    const n = h('span', { class: 'sc-count muted' })
    const grid = h('div', { class: 'sb-grid' })
    const sceneNum = h('input', { class: 'sc-num', title: 'Scene number', 'aria-label': 'Scene number', maxLength: 5, disabled: !editable })
    name.dataset.cur = 'scene:' + id + ':name'
    sceneNum.dataset.cur = 'scene:' + id + ':num'
    sceneNum.addEventListener('change', () => { sceneNum.value.trim() ? sc.set('num', sceneNum.value.trim()) : sc.delete('num') })
    const grip = h('button', { class: 'ghost sc-grip', title: 'Drag to reorder scenes (or use the up and down arrow keys)', 'aria-label': 'Reorder scene', draggable: true })
    grip.innerHTML = '<svg viewBox="0 0 24 24" width="1.125rem" height="1.125rem" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.8"/><circle cx="15" cy="6" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="15" cy="12" r="1.8"/><circle cx="9" cy="18" r="1.8"/><circle cx="15" cy="18" r="1.8"/></svg>'
    grip.addEventListener('keydown', (e) => {
      const dir = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
      if (dir) { e.preventDefault(); moveScene(id, dir); grip.focus() }
    })
    const head = h('div', { class: 'sc-head' }, chev, sceneNum, name, n, h('span', { class: 'spacer' }),
      editable ? h('button', { class: 'ghost', title: 'Add a shot to this scene', onclick: () => addShot(id) }, '+ Shot') : null,
      editable ? h('button', { class: 'ghost', title: 'Delete every shot in this scene', onclick: () => clearShots(id) }, 'Clear shots') : null,
      editable ? grip : null,
      editable ? h('button', { class: 'ghost', title: 'Delete scene', onclick: () => deleteScene(id) }, '✕') : null)
    const el = h('div', { class: 'sb-scene' }, head, grid)
    if (sc.get('name')) bindText(name, sc.get('name'), editable)
    chev.addEventListener('click', () => { collapsed.has(id) ? collapsed.delete(id) : collapsed.add(id); saveCollapsed(); sync() })
    el.addEventListener('focusin', () => { lastScene = id; markSelected() })
    el.addEventListener('pointerdown', () => { lastScene = id; markSelected() })
    grip.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('text/x-scene', id); e.dataTransfer.effectAllowed = 'move'
      e.dataTransfer.setDragImage(head, 12, 12)
    })
    // a scene with no shots has no open grid, so the whole bar takes a dropped shot
    el.addEventListener('dragover', (e) => { if (editable && el.classList.contains('noshots') && e.dataTransfer.types.includes('text/x-shot')) e.preventDefault() })
    el.addEventListener('drop', (e) => {
      const shot = editable && el.classList.contains('noshots') && e.dataTransfer.getData('text/x-shot')
      if (shot) { e.preventDefault(); moveShot(shot, null, id) }
    })
    grip.addEventListener('dragend', () => { dropLine.hidden = true })
    wireGridDrop(grid, id)
    el.__grid = grid; el.__count = n; el.__chev = chev; el.__sceneNum = sceneNum
    return el
  }
  // a shot dropped on empty space in a scene goes to the end of that scene
  function wireGridDrop(grid, sceneId) {
    if (!editable) return
    grid.addEventListener('dragover', (e) => { if (e.target === grid && [...(e.dataTransfer?.types || [])].includes('text/x-shot')) e.preventDefault() })
    grid.addEventListener('drop', (e) => {
      const from = e.dataTransfer.getData('text/x-shot')
      if (!from || e.target !== grid) return
      e.preventDefault()
      moveShot(from, null, sceneId)
    })
  }

  // ---------- autofill for the header ----------
  let menu = null
  const closeMenu = () => { menu?.remove(); menu = null }
  function matches(text) {
    const q = text.trim().toLowerCase()
    if (!q) return []
    const abbr = SHOT_TYPES.filter(([a]) => a.toLowerCase().startsWith(q))
    const name = SHOT_TYPES.filter(([a, d]) => !abbr.includes([a, d]) && !a.toLowerCase().startsWith(q) && d.toLowerCase().split(/[\s-]+/).some((w) => w.startsWith(q)))
    return [...abbr, ...name].filter(([a, d]) => label([a, d]).toLowerCase() !== q).slice(0, 6)
  }
  function wireAutofill(input) {
    let list = [], on = 0
    const accept = (item) => {
      input.value = label(item)
      input.dispatchEvent(new Event('input', { bubbles: true }))
      closeMenu(); list = []
    }
    const show = () => {
      closeMenu()
      if (!editable || document.activeElement !== input) return
      list = matches(input.value)
      if (!list.length) return
      on = 0
      menu = h('div', { class: 'autofill sb-auto' }, ...list.map((it, i) => h('div', { class: 'af-item' + (i === on ? ' on' : ''), onmousedown: (e) => { e.preventDefault(); accept(it) } }, label(it))))
      document.body.append(menu)
      const r = input.getBoundingClientRect()
      menu.style.left = r.left + 'px'; menu.style.top = r.bottom + 2 + 'px'; menu.style.minWidth = r.width + 'px'
    }
    const mark = () => menu && [...menu.children].forEach((c, i) => c.classList.toggle('on', i === on))
    input.addEventListener('input', show)
    input.addEventListener('blur', closeMenu)
    input.addEventListener('keydown', (e) => {
      if (!menu) return
      if (e.key === 'ArrowDown') { e.preventDefault(); on = (on + 1) % list.length; mark() }
      else if (e.key === 'ArrowUp') { e.preventDefault(); on = (on - 1 + list.length) % list.length; mark() }
      else if (e.key === 'Enter' && e.shiftKey) closeMenu()
      else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); accept(list[on]) }
      else if (e.key === 'Escape') closeMenu()
    })
  }

  // ---------- a frame ----------
  function build(id, shot) {
    const head = h('input', { class: 'sb-head', placeholder: 'Shot, e.g. OTS, WS, ECU', spellcheck: false, autocomplete: 'off' })
    const num = h('span', { class: 'sb-num', title: editable ? 'Drag to reorder' : '' })
    const pic = h('div', { class: 'sb-pic' })
    const cap = h('textarea', { class: 'sb-cap', rows: 2, placeholder: 'Description...', spellcheck: true })
    head.dataset.cur = 'shot:' + id + ':head'
    cap.dataset.cur = 'shot:' + id + ':cap'
    const del = editable ? h('span', { class: 'sb-del', title: 'Delete frame', onclick: () => { shots.delete(id) } }, '✕') : null
    const jump = h('button', { class: 'ghost sb-jump', title: 'jump to in script', 'aria-label': 'jump to in script', onclick: () => script.jump(id) }, '\u2191')
    const dup = (instance) => {
      const s = new Y.Map(), nid = crypto.randomUUID(), list = sorted(), i = list.findIndex(([k]) => k === id)
      const a = shot.get('order') ?? 0, next = list[i + 1]?.[1].get('order')
      ydoc.transact(() => {
        for (const [k, v] of shot) if (k !== 'anchor' && k !== 'same') s.set(k, v instanceof Y.Text ? new Y.Text(v.toString()) : v)
        s.set('order', next === undefined ? a + 1 : (a + next) / 2)
        if (instance) s.set('same', shot.get('same') || id)
        shots.set(nid, s)
      })
    }
    const tool = (title, html, run) => h('button', { type: 'button', class: 'sb-act', title, 'aria-label': title, innerHTML: html, onclick: run })
    const acts = editable ? [tool('Duplicate', COPY_ICON, () => dup(false)), tool('Duplicate as Instance', COPY_ICON + LINK_ICON, () => dup(true))] : []
    // gives this card its own name again; any other copies of the shot stay linked to each other
    const realize = () => ydoc.transact(() => {
      const key = shot.get('same') || id
      const others = sorted().filter(([k, s]) => k !== id && (s.get('same') || k) === key)
      shot.delete('same')
      if (key !== id || !others.length) return
      const [first, head] = others[0]
      head.delete('same')
      others.slice(1).forEach(([, s]) => s.set('same', first))
    })
    const real = editable ? tool('Realize Instance', UNLINK_ICON, realize) : null
    if (real) { real.hidden = true; acts.push(real) }
    const link = h('span', { class: 'sb-linked', title: 'Instanced shot', 'aria-hidden': 'true', innerHTML: CHAIN })
    link.hidden = true
    const el = h('div', { class: 'sb-card' }, h('div', { class: 'sb-top' }, num, head, jump, ...acts, del), pic, h('div', { class: 'sb-capwrap' }, cap, link))

    // the caption holds at most two lines: stop at one line break, and trim whatever would spill onto a third line
    const clamp = () => {
      const lines = cap.value.split('\n')
      if (lines.length > 2) cap.value = lines.slice(0, 2).join('\n') + lines.slice(2).join(' ')
      let guard = 400
      while (cap.scrollHeight > cap.clientHeight + 1 && cap.value.length && guard--) cap.value = cap.value.slice(0, -1)
    }
    cap.addEventListener('input', clamp)      // registered before bindText, so the shared text only ever sees the trimmed value
    bindText(head, shot.get('header'), editable)
    bindText(cap, shot.get('text'), editable)
    wireAutofill(head)

    let shownImg
    const paint = () => {
      const img = shot.get('image') || null
      if (img === shownImg && pic.firstChild) return
      shownImg = img
      pic.replaceChildren()
      if (editable && !img) pic.append(h('button', { class: 'sb-tpl', title: 'Shot templates', 'aria-label': 'Shot templates', onclick: (e) => {
        e.stopPropagation()
        openTemplates(Number(getComputedStyle(root).getPropertyValue('--ar')), (file, abbr) => {
          attach(file)
          if (!head.value.trim()) { head.value = abbr; head.dispatchEvent(new Event('input')) }
        })
      } }))
      if (editable && !img) {
        pic.firstChild.innerHTML = TPL_ICON
        const d = h('button', { class: 'sb-tpl sb-draw', title: 'Draw', 'aria-label': 'Draw', onclick: (e) => { e.stopPropagation(); openDraw(Number(getComputedStyle(root).getPropertyValue('--ar')) || 16 / 9, attach) } })
        d.innerHTML = DRAW_ICON
        pic.append(d)
      }
      if (img) {
        const im = h('img', { alt: '', draggable: false })
        imageUrl(img).then((u) => { if (shownImg === img) im.src = u }).catch(() => {})
        pic.append(im, editable ? h('span', { class: 'sb-picx', title: 'Remove image', onclick: (e) => { e.stopPropagation(); shot.set('image', null) } }, '✕') : null)
        pic.classList.add('has')
      } else {
        pic.classList.remove('has')
        pic.append(h('span', { class: 'sb-ph' }, editable ? 'Click or drop an image' : '16:9'))
      }
    }
    shot.observe(paint)
    paint()

    const attach = async (file) => {
      if (!file) return
      try { shot.set('image', await upload(file)) } catch (e) { alert(e.message) }
    }
    if (editable) {
      pic.addEventListener('click', (e) => {
        if (e.target.classList.contains('sb-picx')) return
        const inp = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif' })
        inp.onchange = () => attach(inp.files[0])
        inp.click()
      })
      pic.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); pic.classList.add('over') } })
      pic.addEventListener('dragleave', () => pic.classList.remove('over'))
      pic.addEventListener('drop', (e) => { pic.classList.remove('over'); const f = e.dataTransfer?.files?.[0]; if (f) { e.preventDefault(); e.stopPropagation(); attach(f) } })

      // reordering: pick the frame up by its number
      num.addEventListener('mousedown', () => { el.draggable = true })
      el.addEventListener('dragstart', (e) => { if (!el.draggable) return; e.dataTransfer.setData('text/x-shot', id); e.dataTransfer.effectAllowed = 'move'; el.classList.add('lifting') })
      el.addEventListener('dragend', () => { el.draggable = false; el.classList.remove('lifting'); els.forEach((x) => x.classList.remove('drop-before', 'drop-after')) })
      el.addEventListener('dragover', (e) => {
        if (![...(e.dataTransfer?.types || [])].includes('text/x-shot')) return
        e.preventDefault()
        const r = el.getBoundingClientRect()
        const after = e.clientX > r.left + r.width / 2
        el.classList.toggle('drop-before', !after); el.classList.toggle('drop-after', after)
      })
      el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'))
      el.addEventListener('drop', (e) => {
        const from = e.dataTransfer.getData('text/x-shot')
        if (!from) return
        e.preventDefault()
        const after = el.classList.contains('drop-after')
        el.classList.remove('drop-before', 'drop-after')
        if (from === id) return
        const rest = sorted().map(([i]) => i).filter((i) => i !== from)
        // dropping next to a frame in another scene moves the frame into that scene
        moveShot(from, rest[rest.indexOf(id) + (after ? 1 : 0)] ?? null, sceneOf(shot))
      })
    }
    el.__num = num
    el.__pic = pic
    el.__link = link
    el.__real = real
    el.__jump = jump
    el.__clamp = clamp
    return el
  }

  // frames that belong to no scene (older storyboards, or shots whose scene was deleted)
  const looseEl = (() => {
    const chev = h('button', { type: 'button', class: 'sc-chev', title: 'Show or hide the shots', 'aria-label': 'Show or hide the shots', innerHTML: CHEVRON })
    const n = h('span', { class: 'sc-count muted' })
    const grid = h('div', { class: 'sb-grid' })
    const el = h('div', { class: 'sb-scene loose' }, h('div', { class: 'sc-head' }, chev, h('span', { class: 'sc-name static' }, 'No Scene')), grid)
    chev.addEventListener('click', () => { collapsed.has('none') ? collapsed.delete('none') : collapsed.add('none'); saveCollapsed(); sync() })
    wireGridDrop(grid, null)
    el.addEventListener('focusin', () => { lastScene = 'none' })
    el.addEventListener('pointerdown', () => { lastScene = 'none' })
    el.__grid = grid; el.__count = n; el.__chev = chev
    return el
  })()

  function fill(el, ids, key) {
    const g = el.__grid
    const same = ids.length === g.children.length && ids.every((id, i) => g.children[i] === els.get(id))
    if (!same) g.replaceChildren(...ids.map((id) => els.get(id)))   // only touch the DOM when the order really changed, so typing never loses focus
    ids.forEach((id) => { els.get(id).__num.textContent = shotLabel(ydoc, id); els.get(id).__jump.hidden = !script.canJump(id) })
    if (el.__sceneNum && document.activeElement !== el.__sceneNum) el.__sceneNum.value = sceneNumber(ydoc, key)
    const fold = !ids.length || (!view && collapsed.has(key))      // an empty scene is just its bar
    el.classList.toggle('noshots', !ids.length)
    const word = ids.length === 1 ? 'shot' : 'shots'
    el.__count.textContent = `${ids.length} ${word[0].toUpperCase() + word.slice(1)}`
    el.classList.toggle('collapsed', fold)
    el.__chev.disabled = !ids.length      // nothing to open
    el.__chev.setAttribute('aria-expanded', String(!fold))
  }

  // A link mark on every instanced shot. Once two or more different shots are instanced, each also gets a
  // dot on its picture, one colour per shot, handed out in storyboard order. On screen only: exports use the images.
  function markInstances(groups) {
    const keyOf = (id) => shots.get(id)?.get('same') || id
    const count = new Map()
    for (const id of shots.keys()) count.set(keyOf(id), (count.get(keyOf(id)) || 0) + 1)
    const order = []
    for (const scene of [null, ...sortedScenes().map(([i]) => i)]) for (const id of groups.get(scene) || []) {
      const k = keyOf(id)
      // the original decides a shot's name, so it also decides its place in the colour order
      if (count.get(k) > 1 && !order.includes(k) && (id === k || !shots.has(k))) order.push(k)
    }
    for (const [id, el] of els) {
      const k = keyOf(id), linked = count.get(k) > 1
      el.__link.hidden = !linked
      if (el.__real) el.__real.hidden = !linked
      el.__pic.querySelector('.sb-dot')?.remove()
      if (linked && order.length > 1) el.__pic.append(h('i', { class: 'sb-dot', 'aria-hidden': 'true', style: { background: DOTS[order.indexOf(k) % DOTS.length] } }))
    }
  }

  function sync() {
    shots.forEach((shot, id) => { if (!els.has(id)) els.set(id, build(id, shot)) })
    for (const [id, el] of els) if (!shots.has(id)) { el.remove(); els.delete(id) }
    scenes.forEach((sc, id) => { if (!secEls.has(id)) secEls.set(id, buildSection(id, sc)) })
    for (const [id, el] of secEls) if (!scenes.has(id)) { el.remove(); secEls.delete(id) }
    if (view && !scenes.has(view)) view = null
    if (lastScene && lastScene !== 'none' && !scenes.has(lastScene)) lastScene = null

    const groups = new Map()
    sorted().forEach(([id, shot]) => { const k = sceneOf(shot); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(id) })
    const wanted = []
    const loose = groups.get(null) || []
    if (!view && loose.length) {
      fill(looseEl, loose, 'none')
      looseEl.classList.remove('collapsed')
      wanted.push(looseEl)
    }
    for (const [id] of sortedScenes()) {
      if (view && view !== id) continue
      const el = secEls.get(id)
      fill(el, groups.get(id) || [], id)
      wanted.push(el)
    }
    const same = wanted.length === stack.children.length && wanted.every((e, i) => stack.children[i] === e)
    if (!same) stack.replaceChildren(...wanted)
    markInstances(groups)
    markSelected()
    area.classList.toggle('empty', shots.size === 0 && scenes.size === 0)
    const cur = view ? scenes.get(view)?.get('name')?.toString().trim() || 'Untitled scene' : scenes.size ? 'All scenes' : 'Scenes'
    sceneBtn.textContent = cur + ' ▾'
  }
  shots.observeDeep(sync)
  meta.observe(sync)
  window.scripeShotZip = async (title) => {
    const files = {}
    for (const [sid, s] of shots) {
      if (!s.get('image')) continue
      const im = new Image()
      im.src = await imageUrl(s.get('image'))
      await im.decode()
      const c = h('canvas', { width: im.naturalWidth, height: im.naturalHeight }), g = c.getContext('2d')
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0)
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'))
      let name = shotLabel(ydoc, sid)
      for (let n = 2; files[name + '.png']; n++) name = shotLabel(ydoc, sid) + ' (' + n + ')'
      files[name + '.png'] = new Uint8Array(await blob.arrayBuffer())
    }
    if (!Object.keys(files).length) return alert('No shots have an image yet.')
    const a = h('a', { href: URL.createObjectURL(new Blob([zip(files)], { type: 'application/zip' })), download: title + ' shots.zip' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  }
  scenes.observeDeep(sync)
  meta.observe(layout)
  ydoc.getMap('shotmarks').observe(sync)
  sync(); layout()
  const ro = new ResizeObserver(() => layout())
  ro.observe(area)
  return {
    reveal(id) {
      view = null
      const sc = shots.get(id)?.get('scene')
      collapsed.delete(sc || 'none'); sync()
      requestAnimationFrame(() => els.get(id)?.scrollIntoView({ block: 'center' }))
    },
    onShow() { sync(); layout(); els.forEach((el) => el.__clamp()) },
    destroy() { ro.disconnect(); closeMenu(); clearTimeout(noteTimer) },
  }
}
