// Shooting script: shot boxes beside dialogue and lined-script rules, linked to the storyboard.
import * as Y from 'yjs'
import { h } from './util.js'
import { makeAnchor, anchorRange } from './comments.js'

const byOrder = (map) => [...map].sort((a, b) => (a[1].get('order') ?? 0) - (b[1].get('order') ?? 0))
export const letter = (i, a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') => (i >= a.length ? letter(Math.floor(i / a.length) - 1, a) : '') + a[i % a.length]
// I/O and S/Z are skipped unless the project turns them back on
const alphabet = (ydoc) => { const m = ydoc.getMap('shotmeta'), skip = (m.get('keepIO') ? '' : 'IO') + (m.get('keepSZ') ? '' : 'SZ'); return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].filter((c) => !skip.includes(c)).join('') }
export function sceneNumber(ydoc, id) {
  const scenes = ydoc.getMap('scenes')
  return String(scenes.get(id)?.get('num') ?? byOrder(scenes).findIndex(([k]) => k === id) + 1)
}
// "3C" for the third shot of scene 3; shots with no scene are just lettered
export function shotLabel(ydoc, id) {
  const shots = ydoc.getMap('shots'), scenes = ydoc.getMap('scenes')
  const sceneOf = (s) => (scenes.has(s?.get('scene')) ? s.get('scene') : null)
  // an instance borrows its original's name; only "home" shots use up letters
  const all = byOrder(shots), key = (k, s) => s?.get('same') || k
  const home = (g) => shots.get(g) || all.find(([k, s]) => key(k, s) === g)?.[1]
  const g = key(id, shots.get(id)), sc = sceneOf(home(g))
  const i = all.filter(([k, s]) => home(key(k, s)) === s && sceneOf(s) === sc).map(([k, s]) => key(k, s)).indexOf(g)
  return (sc ? sceneNumber(ydoc, sc) : '') + letter(Math.max(0, i), alphabet(ydoc))
}

export function mountShots({ editor, ydoc, paperCol, root, editable, openShot, showScript, types, comment }) {
  const view = editor.view
  const shots = ydoc.getMap('shots'), scenes = ydoc.getMap('scenes'), marks = ydoc.getMap('shotmarks')
  const layer = h('div', { class: 'shot-layer' })
  paperCol.append(layer)
  const on = () => root.classList.contains('show-shots')

  // every script line with the number of the scene it sits in
  function lines() {
    const out = []
    let scene = 0, heading = ''
    view.state.doc.forEach((node, pos) => {
      if (node.attrs.kind === 'scene') { scene++; heading = node.textContent.toUpperCase() }
      out.push({ node, pos, scene, heading })
    })
    return out
  }
  const markAt = (l) => [...marks].find(([, m]) => { const r = anchorRange(view.state, m.anchor); return r && r[0] >= l.pos && r[0] < l.pos + l.node.nodeSize })
  const parse = (v) => String(v || '').toUpperCase().replace(/\s/g, '').match(/^(\d*)([A-Z]+)$/)
  // the first line notated for a shot, by highlight or by box
  function findShot(id) {
    const r = anchorRange(view.state, shots.get(id)?.get('anchor'))
    if (r && r[1] > r[0]) return r[0]
    const label = shotLabel(ydoc, id)
    return lines().find((l) => {
      const p = l.node.attrs.kind === 'dialogue' && parse(markAt(l)?.[1].value)
      return p && (!p[1] || Number(p[1]) === l.scene) && l.scene + p[2] === label
    })?.pos
  }

  const boxes = []
  function box(i) {
    if (boxes[i]) return boxes[i]
    const input = h('input', { maxLength: 6, spellcheck: false, 'aria-label': 'Shot', disabled: !editable })
    const warn = h('span', { class: 'shot-warn', 'aria-label': 'Scene number does not match', 'data-tip': 'Scene number does not match' }, '!')
    const el = h('div', { class: 'shot-box' }, input, warn)
    const b = (boxes[i] = { el, input, warn, line: null })
    input.addEventListener('input', () => {
      const l = b.line, found = markAt(l), value = input.value.trim().toUpperCase()
      if (!value) { if (found) marks.delete(found[0]); return }
      const anchor = found?.[1].anchor || makeAnchor(view.state, l.pos + 1, l.pos + l.node.nodeSize - 1)
      if (anchor) marks.set(found?.[0] || crypto.randomUUID(), { anchor, value })
    })
    return b
  }

  let raf = 0
  function draw() {
    raf = 0
    layer.hidden = !on()
    if (!on() || !paperCol.offsetParent) return
    const top = paperCol.getBoundingClientRect().top
    const rect = (pos) => view.nodeDOM(pos)?.getBoundingClientRect?.()
    const all = lines()
    let n = 0
    for (const l of all) {
      if (l.node.attrs.kind !== 'dialogue') continue
      const q = rect(l.pos)
      if (!q) continue
      const b = box(n++)
      b.line = l
      const value = markAt(l)?.[1].value || ''
      if (document.activeElement !== b.input) b.input.value = value
      const p = parse(value)
      b.warn.hidden = !(p && p[1] && Number(p[1]) !== l.scene)
      b.el.style.top = q.top - top + (parseFloat(getComputedStyle(view.nodeDOM(l.pos)).paddingTop) || 0) + 'px'
      if (b.el.parentNode !== layer) layer.append(b.el)
    }
    boxes.slice(n).forEach((b) => b.el.remove())

    layer.querySelectorAll('.shot-rule').forEach((e) => e.remove())
    const ends = [] // where the last rule in each lane stops, so overlapping shots sit side by side
    const linked = [...shots].map(([id, s]) => [id, s, anchorRange(view.state, s.get('anchor'))]).filter(([, , r]) => r && r[1] > r[0]).sort((a, b) => a[2][0] - b[2][0])
    for (const [id, s, r] of linked) {
      const a = view.coordsAtPos(r[0]), z = view.coordsAtPos(r[1])
      let lane = ends.findIndex((end) => end < a.top)
      if (lane < 0) lane = ends.length
      ends[lane] = z.bottom
      const name = `${shotLabel(ydoc, id)} ${String(s.get('header') || '').split(/[ ,–-]/)[0]}`
      layer.append(h('div', { class: 'shot-rule', style: { top: a.top - top + 'px', height: z.bottom - a.top + 'px', left: 118 - lane * 16 + 'px' } },
        h('button', { title: 'Open in storyboard', onclick: () => openShot(id) }, name),
        editable ? h('button', { class: 'shot-unlink', title: 'Remove from script', onclick: () => s.delete('anchor') }, '\u00d7') : null))
    }
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(draw) }
  editor.on('transaction', schedule)
  for (const map of [shots, scenes, marks, ydoc.getMap('shotmeta')]) map.observeDeep(schedule)
  new ResizeObserver(schedule).observe(paperCol)
  window.addEventListener('scripe:shots', schedule)

  // ---------- the menu on a highlight ----------
  // widen a selection to whole lines
  function covered(from, to) {
    const hit = lines().filter((l) => l.pos + l.node.nodeSize > from && l.pos < Math.max(to, from + 1))
    const first = hit[0], last = hit.at(-1)
    return { ...first, from: first.pos + 1, to: last.pos + last.node.nodeSize - 1, text: hit.map((l) => l.node.textContent).join(' ') }
  }
  const sceneFor = (num) => [...scenes.keys()].find((id) => sceneNumber(ydoc, id) === String(num))
  function addShot(sel, type) {
    const anchor = makeAnchor(view.state, sel.from, sel.to)
    ydoc.transact(() => {
      let scene = sel.scene ? sceneFor(sel.scene) : null
      if (sel.scene && !scene) {
        scene = crypto.randomUUID()
        const sc = new Y.Map()
        sc.set('order', sel.scene); sc.set('num', String(sel.scene)); sc.set('name', new Y.Text(sel.heading))
        scenes.set(scene, sc)
      }
      const s = new Y.Map()
      s.set('order', Math.max(0, ...[...shots.values()].map((x) => x.get('order') ?? 0)) + 1)
      if (scene) s.set('scene', scene)
      s.set('header', new Y.Text(type)); s.set('text', new Y.Text(sel.text)); s.set('anchor', anchor)
      shots.set(crypto.randomUUID(), s)
    })
  }

  // the menu opens beside the pointer (or the caret, for keyboard selections) once text is selected
  let closeMenu = () => {}, shown = ''
  const rangeKey = () => `${view.state.selection.from}:${view.state.selection.to}`
  function selected(x, y) {
    const { from, to, empty } = view.state.selection
    if (empty || !on() || !editable) return
    shown = rangeKey()
    openMenu(from, to, x, y)
  }
  view.dom.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return
    window.addEventListener('mouseup', (up) => setTimeout(() => selected(up.clientX, up.clientY), 10), { once: true })
  })
  view.dom.addEventListener('keyup', (e) => {
    if (e.key === 'Escape' || rangeKey() === shown || view.state.selection.empty) return
    const at = view.coordsAtPos(view.state.selection.head)
    selected(at.left, at.bottom)
  })
  view.dom.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu() })
  // touch selections send no mouseup, so wait for the selection to settle
  let touch = false, settle = 0
  view.dom.addEventListener('pointerdown', (e) => { touch = e.pointerType === 'touch' })
  editor.on('selectionUpdate', () => {
    clearTimeout(settle)
    if (touch) settle = setTimeout(() => {
      if (rangeKey() === shown || view.state.selection.empty) return
      const at = view.coordsAtPos(view.state.selection.head)
      selected(at.left, at.bottom)
    }, 500)
  })
  editor.on('selectionUpdate', () => { if (view.state.selection.empty) { shown = ''; closeMenu() } })
  window.addEventListener('scripe:shots', () => closeMenu())
  window.addEventListener('hashchange', () => closeMenu())

  function openMenu(from, to, x, y) {
    closeMenu()
    document.querySelector('.shot-menu')?.remove()
    const sel = covered(from, to)
    const menu = h('div', { class: 'menu shot-menu' })
    const close = () => { menu.remove(); document.removeEventListener('pointerdown', outside, true) }
    const outside = (e) => { if (!menu.contains(e.target)) close() }
    closeMenu = close
    // pressing a button must not take focus or the selection away from the script
    menu.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault() })
    menu.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); view.focus() } })
    const item = (label, fn) => h('button', { onclick: fn }, label)
    const newShot = () => {
      const type = h('input', { placeholder: 'Shot type, e.g. ECU, MW', list: 'shot-types', spellcheck: false })
      const add = h('button', { class: 'primary', disabled: true, onclick: () => { addShot(sel, type.value.trim()); close() } }, 'Add shot')
      type.oninput = () => { add.disabled = !type.value.trim() }
      type.onkeydown = (e) => { if (e.key === 'Enter' && !add.disabled) add.click() }
      menu.replaceChildren(type, h('datalist', { id: 'shot-types' }, ...types.map(([a, d]) => h('option', { value: a }, d))), add)
      type.focus()
    }
    const existing = () => {
      const id = sel.scene && sceneFor(sel.scene)
      const list = byOrder(shots).filter(([, s]) => (id ? s.get('scene') === id : !s.get('scene')))
      menu.replaceChildren(...(list.length ? list.map(([k, s]) => item(`${shotLabel(ydoc, k)} ${s.get('header') || ''}`, () => { s.set('anchor', makeAnchor(view.state, sel.from, sel.to)); close() })) : [h('div', { class: 'muted' }, 'No shots in this scene yet.')]))
    }
    menu.append(item('Comment\u2026', () => { close(); comment(from, to) }), item('Add new shot', newShot), item('Label as existing shot', existing))
    menu.style.cssText = 'position:fixed;z-index:60'
    document.body.append(menu)
    menu.style.left = Math.max(8, Math.min(x + 12, innerWidth - menu.offsetWidth - 8)) + 'px'
    // leave room for the list of shots, which is taller than the first three choices
    menu.style.top = Math.max(8, Math.min(y + 12, innerHeight - 232)) + 'px'
    document.addEventListener('pointerdown', outside, true)
  }

  return {
    canJump: (id) => on() && findShot(id) != null,
    jump(id) {
      showScript()
      requestAnimationFrame(() => {
        const pos = findShot(id)
        if (pos == null) return
        const $p = view.state.doc.resolve(pos)
        view.nodeDOM($p.depth ? $p.before(1) : pos)?.scrollIntoView({ block: 'center' })
      })
    },
  }
}
