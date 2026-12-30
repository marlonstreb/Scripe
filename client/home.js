// Home page extras: accent colour, welcome banner, settings sidebar
import { h, api, session, shrinkImage } from './util.js'
import { inkOn } from './script.js'

const DEFAULT = '#697f8c'
const HEX = /^#[0-9a-f]{6}$/i
const toHsv = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const v = Math.max(r, g, b), d = v - Math.min(r, g, b)
  const k = !d ? 0 : v === r ? (g - b) / d : v === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [(k * 60 + 360) % 360, v ? d / v : 0, v]
}
const toHex = ([hu, s, v]) => '#' + [5, 3, 1].map((n) => {
  const k = (n + hu / 60) % 6
  return Math.round(255 * v * (1 - s * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0')
}).join('')
// accents stay muted, around #697f8c and #8c4c49: saturation is capped and brightness kept near the middle
const MAX_S = 0.48, MIN_V = 0.35, MAX_V = 0.65
const full = (c) => c
const limit = ([hu, s, v]) => [hu, Math.min(s, MAX_S), Math.max(MIN_V, Math.min(v, MAX_V))]
const muted = (hex) => toHex(limit(toHsv(hex)))
export function applyAccent(c) {
  const root = document.documentElement.style
  if (!HEX.test(c || '')) { c = null; root.removeProperty('--accent'); root.removeProperty('--accent-ink') }
  else {
    c = muted(c)
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))
    root.setProperty('--accent', c)
    root.setProperty('--accent-ink', r * .299 + g * .587 + b * .114 > 170 ? '#222' : '#fff') // stays readable on pale accents
  }
  try { c ? localStorage.setItem('scripe_accent', c) : localStorage.removeItem('scripe_accent') } catch {}
}
try { applyAccent(localStorage.getItem('scripe_accent')) } catch {}
if (session.token) api('/me').then((r) => applyAccent(r.user.accent)).catch(() => {})
window.addEventListener('storage', (e) => e.key === 'scripe_accent' && applyAccent(e.newValue))

export function welcomeBanner(user) {
  const face = h('button', { class: 'wb-avatar', title: 'Change your picture', 'aria-label': 'Change your picture' })
  // the initial sits on the account colour; a picture covers it
  if (user.color) { face.style.background = user.color; face.style.color = inkOn(user.color) }
  // upload first, then Google picture, then initial; only an uploaded photo can be removed
  const show = (uploaded) => {
    const src = uploaded || user.picture
    face.replaceChildren(src ? h('img', { src, alt: '' }) : h('span', {}, [...user.name][0].toUpperCase()))
    if (uploaded) face.append(h('span', { class: 'wb-x', title: 'Remove photo', onclick: async (e) => {
      e.stopPropagation()
      const res = await fetch('/api/me/avatar', { method: 'DELETE', headers: { authorization: 'Bearer ' + session.token } }).catch(() => null)
      if (!res?.ok) return void (err.textContent = 'Photo not removed. Try again.')
      user.avatar = null; show(null)
    } }, '✕'))
  }
  const err = h('div', { class: 'err', role: 'alert' })
  const file = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', hidden: true })
  face.onclick = () => file.click()
  show(user.avatar)
  file.onchange = async () => {
    if (!file.files[0]) return
    err.textContent = ''
    try {
      const blob = await shrinkImage(file.files[0], 720)
      const res = await fetch('/api/me/avatar', { method: 'POST', headers: { 'content-type': blob.type, authorization: 'Bearer ' + session.token }, body: blob })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error)
      user.avatar = data.avatar; show(data.avatar)
    } catch (e) { err.textContent = e.message || 'Upload failed. Try another image.' }
    file.value = ''
  }
  const count = h('span', {}, '… projects')
  const since = new Date(user.created).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
  const tip = 'Projects you own or have been invited to. Projects in the trash are not counted.'
  const el = h('section', { class: 'wb' }, face, file,
    h('div', { class: 'wb-main' }, h('h1', {}, `Welcome, ${user.name}`), err),
    h('div', { class: 'wb-strip' },
      h('div', {}, `Creating since ${since}`),
      h('div', {}, count, h('button', { class: 'wb-q', 'aria-label': tip }, '?', h('span', { role: 'tooltip' }, tip)))))
  return { el, setCount: (n) => { count.textContent = `${n} ${n === 1 ? 'project' : 'projects'}` } }
}

let saveTimer
function colorPicker(start, own) {
  let hsv
  const cap = own ? 1 : MAX_S, lo = own ? 0 : MIN_V, hi = own ? 1 : MAX_V
  const fit = own ? full : limit
  const chip = h('span', { class: 'cw-chip', 'aria-hidden': 'true' })
  const dot = h('i', {})
  const disc = h('div', { class: own ? 'cw-disc cw-full' : 'cw-disc' })
  const wheel = h('div', { class: 'cw', tabIndex: 0, role: 'group', 'aria-label': 'Color wheel. Left and right change hue, up and down change saturation.' }, disc, dot)
  const bright = h('input', { type: 'range', min: lo * 100, max: hi * 100, 'aria-label': 'Brightness' })
  const field = h('input', { class: 'cw-hex', maxLength: 7, spellcheck: false, 'aria-label': 'Hex color' })
  const err = h('div', { class: 'err', role: 'alert' })
  function paint(hex, typing) {
    const a = hsv[0] * Math.PI / 180
    dot.style.left = 50 + 50 * hsv[1] / cap * Math.cos(a) + '%'
    dot.style.top = 50 + 50 * hsv[1] / cap * Math.sin(a) + '%'
    dot.style.background = hex
    disc.style.filter = `brightness(${hsv[2]})`
    bright.value = Math.round(hsv[2] * 100)
    if (!typing) field.value = hex
    chip.style.background = hex
    if (own) {
      bright.style.accentColor = hex
      const face = document.querySelector('.wb-avatar')
      if (face) { face.style.background = hex; face.style.color = inkOn(hex) }
    }
  }
  function save(accent) {
    clearTimeout(saveTimer)
    saveTimer = setTimeout(() => (session.token ? api('/me', 'PATCH', own ? { color: accent } : { accent }) : Promise.resolve()).then(() => { err.textContent = '' })
      .catch(() => { err.textContent = 'Color not saved to your account. Try again.' }), 400)
  }
  function pick(next, typing) { hsv = fit(next); const hex = toHex(hsv); paint(hex, typing); if (!own) applyAccent(hex); save(hex) }
  const point = (e) => {
    const r = wheel.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width * 2 - 1, y = (e.clientY - r.top) / r.height * 2 - 1
    pick([(Math.atan2(y, x) * 180 / Math.PI + 360) % 360, Math.min(1, Math.hypot(x, y)) * cap, hsv[2]])
  }
  wheel.onpointerdown = (e) => { wheel.setPointerCapture(e.pointerId); point(e) }
  wheel.onpointermove = (e) => wheel.hasPointerCapture(e.pointerId) && point(e)
  wheel.onkeydown = (e) => {
    const d = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, .025], ArrowDown: [0, -.025] }[e.key]
    if (!d) return
    e.preventDefault()
    pick([(hsv[0] + d[0] + 360) % 360, Math.min(cap, Math.max(0, hsv[1] + d[1])), hsv[2]])
  }
  bright.oninput = () => pick([hsv[0], hsv[1], bright.value / 100])
  field.oninput = () => {
    const v = '#' + field.value.trim().replace('#', '').toLowerCase()
    if (HEX.test(v)) { hsv = fit(toHsv(v)); const c = toHex(hsv); paint(c, true); if (!own) applyAccent(c); save(c) }
  }
  field.onchange = () => { field.value = toHex(hsv) } // show the colour that was actually applied
  const reset = h('button', { onclick: () => { hsv = toHsv(DEFAULT); paint(DEFAULT); applyAccent(null); save(null) } }, 'Reset to default')
  const raw = HEX.test(start || '') ? start : DEFAULT
  const initial = own ? raw : muted(raw)
  hsv = toHsv(initial); paint(initial)
  return h('div', { class: 'cw-box' }, wheel, bright, h('div', { class: 'cw-hexrow' }, field, chip), own ? null : reset, err)
}

export const GEAR = '<svg viewBox="0 0 24 24" width="1.75rem" height="1.75rem" fill="none" stroke="currentColor" stroke-width="0.1125rem" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M10 2h4l.5 3 2 1.2 2.900-1.100 2 3.500-2.400 2v2.800l2.400 2-2 3.500-2.900-1.100-2 1.200-.5 3h-4l-.5-3-2-1.200-2.900 1.100-2-3.500 2.400-2v-2.800l-2.400-2 2-3.500 2.900 1.100 2-1.200z"/></svg>'

function nameChanger(user) {
  const input = h('input', { value: user.name, maxLength: 80, 'aria-label': 'Account name' })
  const err = h('div', { class: 'err', role: 'alert' })
  async function save() {
    try {
      const next = input.value.trim(); await api('/me', 'PATCH', { name: next })
      const title = document.querySelector('.wb-main h1'); if (title) title.textContent = `Welcome, ${next}`
      document.querySelectorAll('.pcard-owner').forEach((el) => { if (el.textContent === user.name) el.textContent = next })
      user.name = next; form.hidden = true; err.textContent = ''
    } catch (e) { err.textContent = e.message }
  }
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') save() }
  input.onpointerdown = () => { window.focus(); setTimeout(() => input.focus()) }
  const form = h('div', { class: 'set-name-form' }, input, h('button', { class: 'primary', onclick: save }, 'Save'))
  form.hidden = true
  const open = h('button', { class: 'primary', onclick: () => { form.hidden = !form.hidden; if (!form.hidden) setTimeout(() => { window.focus(); input.focus(); input.select() }, 30) } }, 'Change Account name')
  return h('div', { class: 'set-name' }, open, form, err)
}

export function settings(user) {
  const gear = h('button', { class: 'gear', 'aria-label': 'Settings', title: 'Settings', 'aria-expanded': 'false' })
  gear.innerHTML = GEAR
  const panel = h('aside', { class: 'settings', 'aria-label': 'Settings' },
    h('div', { class: 'set-panel gbar' },
      h('div', { class: 'cbar-head' }, h('strong', {}, 'Settings')),
      h('hr', { class: 'g-rule' }), h('h3', { class: 'g-head' }, 'Site'), h('div', { class: 'pg-box' }, h('div', {}, 'Accent color'), colorPicker(user.accent)),
      h('hr', { class: 'g-rule' }), h('h3', { class: 'g-head' }, 'Account'), h('div', { class: 'pg-box' }, nameChanger(user), h('div', {}, 'Account color'), colorPicker(user.color, true))))
  panel.inert = true
  const toggle = (open) => {
    panel.classList.toggle('open', open)
    panel.inert = !open
    gear.setAttribute('aria-expanded', String(open))
  }
  const isOpen = () => panel.classList.contains('open')
  gear.onclick = () => toggle(!isOpen())
  const outside = (e) => (panel.isConnected || document.removeEventListener('pointerdown', outside), isOpen()) && !panel.contains(e.target) && !gear.contains(e.target) && toggle(false)
  const esc = (e) => { if (e.key === 'Escape' && isOpen()) { toggle(false); gear.focus() } }
  document.addEventListener('pointerdown', outside)
  document.addEventListener('keydown', esc)
  return { els: [panel, gear], dispose: () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', esc) } }
}
