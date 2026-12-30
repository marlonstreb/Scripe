import { canEdit, canManage, PROJECT_TYPES } from '../shared/roles.js'
// the "add a picture" icon used on project cards and character photos
export const PHOTO_ICON = '<svg viewBox="0 0 27.3 27.3" width="1.70625rem" height="1.70625rem" fill="none" stroke="currentColor" stroke-width="0.125rem" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="1" width="25.3" height="25.3" rx="4.2"/><circle cx="9.5" cy="10" r="2"/><path d="M26 18l-7-7L6 26"/></svg>'
export const clamp = (n, min, max) => Math.max(min, Math.min(max, n))
export { canEdit, canManage, PROJECT_TYPES }
// browsers only offer randomUUID on https or localhost, and LAN addresses are neither
crypto.randomUUID ||= () => '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16))
// The sign-in token lives in a cookie: with no max-age it ends with the browser session
export const session = {
  get token() { return document.cookie.match(/(?:^|; )scripe_token=([a-f0-9]+)/)?.[1] || null },
  set token(v) { this.save(v) },
  save(v, remember) {
    const always = v && remember === 'always'
    // browsers cap cookies at 400 days, so "always" is renewed each time the app is opened
    const age = !v ? '; max-age=0' : always ? `; max-age=${400 * 86400}` : remember ? `; max-age=${8 * 86400}` : ''
    document.cookie = `scripe_always=1; path=/; samesite=lax${always ? age : '; max-age=0'}`
    document.cookie = `scripe_token=${v || ''}; path=/; samesite=lax${location.protocol === 'https:' ? '; secure' : ''}${age}`
  },
}
try { localStorage.removeItem('scripe_token') } catch {}
if (session.token && /(?:^|; )scripe_always=1/.test(document.cookie)) session.save(session.token, 'always')

export async function api(path, method = 'GET', body) {
  const res = await fetch('/api' + path, {
    method,
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (session.token || '') },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  let data = {}
  try { data = await res.json() } catch {}
  if (res.status === 401 && !path.startsWith('/login') && !path.startsWith('/register')) {
    session.token = null
    location.hash = '#/login'
  }
  if (!res.ok) throw new Error(data.error || 'Request failed')
  return data
}

// tiny DOM helper: h('div', {class:'x', onclick: fn}, child, 'text')
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v)
    else if (k === 'class') el.className = v
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
    else if (k in el && k !== 'list') el[k] = v
    else el.setAttribute(k, v)
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)))
  }
  return el
}

export function modal(content, { wide = false, onClose } = {}) {
  const bg = h('div', { class: 'modal-bg', onmousedown: (e) => { if (e.target === bg) close() } })
  const box = h('div', { class: 'modal' + (wide ? ' wide' : '') }, content)
  bg.append(box)
  document.body.append(bg)
  function close() { bg.remove(); onClose?.() }
  return { close, box }
}

export const fmtTime = (ms) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
export const ROLE_LABELS = { owner: 'Owner', coowner: 'Co-owner', editor: 'Editor', reviewer: 'Reviewer' }

// Things the page fills in by itself, such as empty text for a new box, are stored with this origin: they are nobody's
// edit, so Ctrl+Z must never take them away (tabsettings.js only tracks edits without an origin).
export const SETUP = 'setup'

// Bind a <textarea>/<input> to a Y.Text so several people can type in it together. Binding a box again moves it to the
// new text, which is needed when its old one was replaced: writing to a deleted Y.Text is silently lost.
export function bindText(el, ytext, editable) {
  el.__unbind?.()
  el.value = ytext.toString()
  el.readOnly = !editable
  const typed = () => {
    const a = ytext.toString()
    const b = el.value
    let s = 0
    while (s < a.length && s < b.length && a[s] === b[s]) s++
    let ea = a.length, eb = b.length
    while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb-- }
    ytext.doc.transact(() => {
      if (ea > s) ytext.delete(s, ea - s)
      if (eb > s) ytext.insert(s, b.slice(s, eb))
    })
  }
  const changed = () => {
    const old = el.value
    const now = ytext.toString()
    if (old === now) return // this box made the change
    let pos = el.selectionStart ?? 0
    let p = 0
    while (p < old.length && p < now.length && old[p] === now[p]) p++
    if (pos > p) pos = Math.max(p, pos + (now.length - old.length))
    el.value = now
    if (document.activeElement === el) el.setSelectionRange(pos, pos)
  }
  el.addEventListener('input', typed)
  ytext.observe(changed)
  el.__unbind = () => { el.removeEventListener('input', typed); ytext.unobserve(changed) }
}

// Make a text input exactly as wide as what is typed in it (min..max px). Text stays left-aligned and is never scrolled off the left edge.
export function fitInput(input, { min = 120, max = 100000 } = {}) {
  let ctx = null
  const fit = () => {
    const cs = getComputedStyle(input)
    ctx = ctx || document.createElement('canvas').getContext('2d')
    ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
    const text = input.value || input.placeholder || ''
    const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth)
    input.style.width = Math.min(max, Math.max(min, Math.ceil(ctx.measureText(text).width + pad + 6))) + 'px'
    if (document.activeElement !== input) input.scrollLeft = 0
  }
  input.addEventListener('input', fit)
  input.addEventListener('blur', () => { input.scrollLeft = 0; fit() })
  document.fonts?.ready.then(fit)
  requestAnimationFrame(fit)
  return fit
}

// Pictures for project cards etc: fetched with the login token, cached as blob URLs.
const blobUrls = new Map()
export function imageBlobUrl(projectId, imageId) {
  const key = projectId + '/' + imageId
  if (!blobUrls.has(key)) {
    blobUrls.set(key, fetch(`/api/projects/${projectId}/images/${imageId}`, { headers: { authorization: 'Bearer ' + (session.token || '') } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)))
  }
  return blobUrls.get(key)
}

// Shrink a chosen picture to a JPEG small enough to upload.
export async function shrinkImage(file, maxDim = 1280, maxBytes = 1500 * 1024) {
  if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Choose a JPEG, PNG, WebP or GIF image.')
  if (file.size > 24 * 1024 * 1024) throw new Error('That image is over 24 MB. Pick a smaller one.')
  if (file.type === 'image/gif') return file   // keep the animation: the server compresses it
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, maxDim / Math.max(bmp.width, bmp.height))
  const cv = document.createElement('canvas')
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
  const g = cv.getContext('2d')
  g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(bmp, 0, 0, cv.width, cv.height)
  for (const q of [0.82, 0.65, 0.5, 0.35]) {
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', q))
    if (blob && blob.size <= maxBytes) return blob
  }
  throw new Error('That image is still too large after shrinking it.')
}

export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
