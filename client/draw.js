import { h } from './util.js'
import iPencil from '@phosphor-icons/core/assets/duotone/pencil-simple-duotone.svg?raw'
import iEraser from '@phosphor-icons/core/assets/duotone/eraser-duotone.svg?raw'
import iBucket from '@phosphor-icons/core/assets/duotone/paint-bucket-duotone.svg?raw'
import iUndo from '@phosphor-icons/core/assets/regular/arrow-counter-clockwise.svg?raw'
import iRedo from '@phosphor-icons/core/assets/regular/arrow-clockwise.svg?raw'
export const DRAW_ICON = iPencil

const COLORS = '#ffffff #c1c1c1 #ef130b #ff7100 #ffe400 #00cc00 #00b2ff #231fd3 #a300ba #d37caa #a0522d #000000 #4c4c4c #740b07 #c23800 #e8a200 #005510 #00569e #0e0865 #550069 #a75574 #63300d'.split(' ')

export function openDraw(ar, save) {
  const c = h('canvas', { width: 1280, height: Math.round(1280 / ar), style: { display: 'block', width: '100%', background: '#fff', touchAction: 'none', cursor: 'crosshair' } })
  const g = c.getContext('2d', { alpha: false, willReadFrequently: true })
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height)
  g.lineCap = g.lineJoin = 'round'
  let tool = 'pencil', color = '#000000', size = 8, last = null
  const past = [], future = []
  const snap = () => g.getImageData(0, 0, c.width, c.height)
  const step = (from, to) => { if (from.length) { to.push(snap()); g.putImageData(from.pop(), 0, 0) } }
  const at = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height] }
  const line = (a, b) => { g.strokeStyle = tool === 'eraser' ? '#fff' : color; g.lineWidth = size; g.beginPath(); g.moveTo(...a); g.lineTo(b[0] + 0.01, b[1]); g.stroke() }
  function fill(x, y) {
    const img = snap(), d = img.data, w = c.width, start = (Math.floor(y) * w + Math.floor(x)) * 4
    const from = [d[start], d[start + 1], d[start + 2]], to = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16))
    const seen = new Uint8Array(w * c.height), todo = [start / 4]
    while (todo.length) {
      const p = todo.pop()
      if (p < 0 || p >= seen.length || seen[p]) continue
      seen[p] = 1
      if (from.some((v, k) => Math.abs(d[p * 4 + k] - v) > 64)) continue
      d.set(to, p * 4)
      if (p % w) todo.push(p - 1)
      if (p % w < w - 1) todo.push(p + 1)
      todo.push(p - w, p + w)
    }
    g.putImageData(img, 0, 0)
  }
  let touched = false
  c.onpointerdown = (e) => {
    if (e.button) return
    touched = true
    past.push(snap()); if (past.length > 30) past.shift()
    future.length = 0
    const p = at(e)
    if (tool === 'bucket') return fill(...p)
    c.setPointerCapture(e.pointerId); line(p, p); last = p
  }
  c.onpointermove = (e) => { if (last) { const p = at(e); line(last, p); last = p } }
  c.onpointerup = c.onpointercancel = () => { last = null }

  const btn = (title, html, onclick, extra = {}) => h('button', { type: 'button', title, 'aria-label': title, onclick, style: { width: '2.25rem', height: '2.25rem', padding: '.3rem', display: 'grid', placeItems: 'center', ...extra } })
  const icon = (title, svg, onclick) => { const b = btn(title, '', onclick); b.innerHTML = svg; b.firstChild.setAttribute('width', '100%'); return b }
  const pick = (list, b) => list.forEach((x) => { x.style.outline = x === b ? '2px solid var(--accent)' : '' })
  const viewer = h('div', { style: { width: '3rem', height: '3rem', background: color, border: '1px solid #888' } })
  const swatches = h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(11, 1.25rem)' } }, ...COLORS.map((col) =>
    h('button', { type: 'button', title: col, 'aria-label': col, style: { width: '1.25rem', height: '1.25rem', minWidth: '0', padding: '0', border: '0', background: col }, onclick: () => { color = viewer.style.background = col } })))
  const tools = [['pencil', 'Pencil', iPencil], ['eraser', 'Eraser', iEraser], ['bucket', 'Paint bucket', iBucket]].map(([key, name, svg]) => {
    const b = icon(name, svg, () => { tool = key; pick(tools, b) }); return b })
  const sizes = [3, 8, 18, 40].map((n, i) => {
    const b = btn(`Size ${i + 1}`, '', () => { size = n; pick(sizes, b) })
    b.className = 'draw-size'
    b.append(h('span', { style: { width: `${4 + i * 5}px`, height: `${4 + i * 5}px`, borderRadius: '50%', background: 'currentColor', display: 'block' } }))
    return b })
  pick(tools, tools[0]); pick(sizes, sizes[1])

  const layer = (box) => { const bg = h('div', { class: 'modal-bg' }, box); document.body.append(bg); return bg }
  const discard = () => {
    if (!touched) return win.remove()
    const q = layer(h('div', { class: 'modal' }, h('h2', {}, 'Discard drawing?'), h('p', {}, 'Are you sure you want to Discard?'),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => q.remove() }, 'Cancel'),
        h('button', { class: 'danger-solid', onclick: () => { q.remove(); win.remove() } }, 'Discard'))))
  }
  const row = (...kids) => h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '.5rem', alignItems: 'center', marginTop: '.6rem' } }, ...kids)
  const win = layer(h('div', { class: 'modal', style: { width: 'min(80rem, 95vw)', maxWidth: '95vw', maxHeight: '96vh', overflow: 'auto' } },
    // the canvas shrinks on short windows so the controls stay in view, keeping its shape
    h('div', { style: { maxWidth: `calc((96vh - 11rem) * ${ar})`, margin: '0 auto' } }, c),
    row(icon('Undo', iUndo, () => step(past, future)), icon('Redo', iRedo, () => step(future, past)), viewer, swatches, ...tools, h('span', { class: 'draw-sep' }), ...sizes, h('span', { class: 'spacer' }),
      h('button', { class: 'primary', onclick: () => c.toBlob((blob) => { save(new File([blob], 'drawing.png', { type: 'image/png' })); win.remove() }, 'image/png') }, 'Save'),
      h('button', { onclick: discard }, 'Discard'))))
}
