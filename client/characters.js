// Character names and the character profiles page.

import { findButton } from './findreplace.js'
import { baseName, shortNames, splitName } from './aliases.js'
import * as Y from 'yjs'
import { splitPrefix, spell, titled } from './prefixes.js'
import { spellButton } from './spellcheck.js'
import { h, bindText, session, PHOTO_ICON, SETUP } from './util.js'

// "MARY (V.O.)" / "MARY (CONT'D)" / "MARY ^" all mean the character MARY
export const normName = (raw) => String(raw || '').replace(/\s*\^$/, '').replace(/\s*\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase()

const BULLET = '• '
const LIST_FIELDS = ['goals', 'relationships', 'lifestyle', 'presentation', 'dialogue']
// grey examples shown in the bottom lists until something is typed (a lone bullet does not count)
const EXAMPLES = {
  goals: 'Actionable want/need.',
  relationships: 'ie. Sean - brother',
  lifestyle: 'ie. thief',
  presentation: 'Clothing? Mannerisms?',
  dialogue: 'Dialect?\nStyle?\nCatchphrases?',
}
const TEXT_FIELDS = ['prefix', 'last', 'suffix', 'aliases', 'name', 'description', 'neg', 'core', 'stated', 'goals', 'relationships', 'lifestyle', 'presentation', 'dialogue']

// Quote marks around the core-belief prompt, the two block arrows and the long S-curve are drawn on one SVG under the boxes.
const ARROWS = `<svg viewBox="0 0 800 880" width="800" height="880" xmlns="http://www.w3.org/2000/svg">
  <line x1="0" y1="562" x2="800" y2="526" stroke="#a9a9b0" stroke-width="2" stroke-dasharray="9 7"/>
  <path d="M366 409 H404 V392 L436 419 L404 446 V429 H366 Z" style="fill:var(--accent)"/>
  <path d="M690 514 V522" style="stroke:var(--accent)" stroke-width="9" fill="none"/>
  <path d="M674 518 H706 L690 544 Z" style="fill:var(--accent)"/>
  <path d="M480 514 C480 560 200 530 200 560" style="stroke:var(--accent)" stroke-width="9" fill="none"/>
  <path d="M184 556 H216 L200 584 Z" style="fill:var(--accent)"/>
</svg>`

export function mountCharacters(panel, ydoc, editable, { getScriptNames, projectId }) {
  const arr = ydoc.getArray('characters')
  let disposers = []

  const txt = (m, f) => {
    let t = m.get(f)
    if (!(t instanceof Y.Text)) {
      t = new Y.Text(typeof t === 'string' ? t : '')
      if (editable) ydoc.transact(() => m.set(f, t), SETUP)
    }
    return t
  }

  // ---------- portrait photo (stored like the sticky-note photos; the card keeps only the image id) ----------
  const urls = new Map()
  const imageUrl = (id) => {
    if (!urls.has(id)) urls.set(id, fetch(`/api/projects/${projectId}/images/${id}`, { headers: { authorization: 'Bearer ' + session.token } })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('missing')))).then((b) => URL.createObjectURL(b)))
    return urls.get(id)
  }
  async function uploadBlob(blob) {
    const res = await fetch(`/api/projects/${projectId}/images`, { method: 'POST', headers: { authorization: 'Bearer ' + session.token, 'content-type': 'image/jpeg' }, body: blob })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Upload failed.')
    return data.id
  }

  // Reframe step: drag to position, scroll or slide to scale; nothing is uploaded until Enter / "Use photo". Resolves a 2:3 JPEG, or null if cancelled.
  async function reframe(file) {
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) throw new Error('Choose a JPEG, PNG, WebP or GIF image.')
    let bmp
    try { bmp = await createImageBitmap(file) } catch { throw new Error('That image could not be read.') }
    return new Promise((resolve) => {
      const W = 240, H = 360
      const cv = h('canvas', { width: W, height: H, class: 'cc-crop-cv' })
      const g = cv.getContext('2d')
      const min = Math.max(W / bmp.width, H / bmp.height)
      let s = min, ox = (W - bmp.width * s) / 2, oy = (H - bmp.height * s) / 2
      const zoom = h('input', { type: 'range', min: 1, max: 4, step: 0.01, value: 1, class: 'cc-crop-zoom' })
      const clamp = () => { ox = Math.min(0, Math.max(W - bmp.width * s, ox)); oy = Math.min(0, Math.max(H - bmp.height * s, oy)) }
      const draw = (c = g, k = 1) => { c.fillStyle = '#fff'; c.fillRect(0, 0, W * k, H * k); c.drawImage(bmp, ox * k, oy * k, bmp.width * s * k, bmp.height * s * k) }
      const paint = () => { clamp(); draw(); zoom.value = s / min }
      const zoomTo = (ns, cx = W / 2, cy = H / 2) => {
        ns = Math.min(min * 4, Math.max(min, ns))
        ox = cx - (cx - ox) * ns / s; oy = cy - (cy - oy) * ns / s; s = ns; paint()
      }
      zoom.oninput = () => zoomTo(min * Number(zoom.value))
      cv.addEventListener('wheel', (e) => { e.preventDefault(); const r = cv.getBoundingClientRect(); zoomTo(s * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top) }, { passive: false })
      let last = null
      cv.addEventListener('pointerdown', (e) => { last = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId) })
      cv.addEventListener('pointermove', (e) => { if (!last) return; ox += e.clientX - last[0]; oy += e.clientY - last[1]; last = [e.clientX, e.clientY]; paint() })
      cv.addEventListener('pointerup', () => { last = null })
      let finished = false
      const finish = (ok) => {
        if (finished) return
        finished = true
        document.removeEventListener('keydown', onKey, true)
        ov.remove()
        if (!ok) return resolve(null)
        const out = document.createElement('canvas')
        out.width = 600; out.height = 900
        draw(out.getContext('2d'), 600 / W)
        out.toBlob((b) => resolve(b), 'image/jpeg', 0.88)
      }
      const onKey = (e) => {
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(true) }
        else if (e.key === 'Escape') { e.preventDefault(); finish(false) }
      }
      const ov = h('div', { class: 'cc-crop-ov' },
        h('div', { class: 'cc-crop' },
          h('h3', {}, 'Frame the photo'),
          h('p', {}, 'Drag to position it, scroll or use the slider to scale it, then press Enter.'),
          cv, h('label', { class: 'cc-crop-row' }, 'Scale', zoom),
          h('div', { class: 'cc-crop-btns' }, h('button', { onclick: () => finish(false) }, 'Cancel'), h('button', { class: 'primary', onclick: () => finish(true) }, 'Use photo (Enter)'))))
      document.addEventListener('keydown', onKey, true)
      document.body.append(ov)
      paint()
    })
  }

  // ---------- names ----------
  const read = (m, f) => String(m.get(f) ?? '') // looks without creating the field
  const aliasesOf = (m) => read(m, 'aliases').split(',').map(normName).filter(Boolean)
  const cardName = (m) => normName(read(m, 'name'))
  // the name a card goes by in the graphs: first and last
  const parts = (m) => ['prefix', 'name', 'last', 'suffix'].map((f) => normName(read(m, f)))
  const fullName = (m) => spell(...parts(m))[0] || ''
  // every way of writing the card's own name
  const spellings = (m) => spell(...parts(m))
  const shortsOf = (m) => [...(cardName(m) ? shortNames(cardName(m), normName(read(m, 'last'))) : []), ...titled(...parts(m))].filter((s) => s !== fullName(m))
  // Which card a script name stands for. An alias counts as its character, and so does the first name alone
  // ("JOHN" for the card John Smith), unless two characters share it.
  function getResolver() {
    const alias = new Map(), exact = new Set(), suffixed = new Map(), first = new Map()
    for (const m of arr.toArray()) {
      const full0 = fullName(m)
      if (!full0) continue
      const full = fullName(m)
      exact.add(full)
      for (const s of spellings(m)) suffixed.set(s, full)
      for (const a of aliasesOf(m)) if (!alias.has(a)) alias.set(a, full)
      // null marks a short name that could mean more than one character
      for (const short of shortsOf(m)) first.set(short, first.has(short) && first.get(short) !== full ? null : full)
    }
    return (name) => { const n = normName(name); return alias.get(n) || (exact.has(n) ? n : suffixed.get(n) || first.get(n) || n) }
  }

  // a card still holding a whole name in its first-name box has it divided between the boxes
  // A name the script's Character lines use in full ("BILLY BOB") is left as it is.
  function setText(m, f, value) {
    const t = txt(m, f)
    t.delete(0, t.length)
    t.insert(0, value)
  }
  // a title typed or imported into the first-name box moves to the prefix box
  function movePrefix(m) {
    const p = !read(m, 'prefix').trim() && splitPrefix(cardName(m))
    if (!p) return
    const rest = cardName(m).slice(p.prefix.length).trim()
    setText(m, 'prefix', p.prefix)
    if (read(m, 'last').trim()) return setText(m, 'name', rest)
    for (const f of ['name', 'last', 'suffix']) if (p[f] || f !== 'suffix') setText(m, f, p[f])
  }
  function divide(m, used) {
    movePrefix(m)
    if (read(m, 'last').trim()) return
    if (used.has(cardName(m))) return
    const parts = splitName(cardName(m))
    if (!parts.last) return
    for (const f of ['name', 'last', 'suffix']) {
      if (f === 'suffix' && !parts.suffix) continue
      const t = txt(m, f)
      t.delete(0, t.length)
      t.insert(0, parts[f])
    }
  }

  // Cards for the script names that don't have one yet, with other spellings of a character filed under its aliases.
  function importNames(scriptNames) {
    const fresh = [], added = []
    const names = [...new Set(scriptNames)].filter(Boolean)
    // longer plain names first, so the shorter spellings have something to belong to
    const plain = names.filter((n) => !baseName(n)).sort((a, b) => b.split(' ').length - a.split(' ').length)
    ydoc.transact(() => {
      const used = new Set(names.flatMap((n) => [n, baseName(n)]))
      arr.toArray().forEach((m) => divide(m, used))
      const put = (n) => {
        const m = newCharacter(n), p = splitPrefix(n)
        if (p) for (const f of ['prefix', 'name', 'last', 'suffix']) m.set(f, new Y.Text(p[f]))
        arr.push([m]); fresh.push(n); return m
      }
      const addAlias = (m, n) => {
        const auto = m.get('auto') || []
        if (auto.includes(n)) return false
        const t = txt(m, 'aliases')
        t.insert(t.length, (t.toString().trim() ? ', ' : '') + n)
        const p = splitPrefix(n)
        if (p && p.last && !read(m, 'prefix').trim()) {
          setText(m, 'prefix', p.prefix)
          if (!read(m, 'last').trim() && cardName(m) === p.last) { setText(m, 'name', ''); setText(m, 'last', p.last) }
        }
        m.set('auto', [...auto, n])
        added.push(n)
        return true
      }
      const all = () => arr.toArray()
      const has = (n) => all().some((m) => spellings(m).includes(n) || aliasesOf(m).includes(n))
      const lookup = (base) => {
        const byName = all().find((m) => spellings(m).includes(base) || aliasesOf(m).includes(base)) || all().find((m) => cardName(m) === base)
        if (byName) return byName
        const byLast = all().filter((m) => normName(read(m, 'last')) === base)
        return byLast.length === 1 ? byLast[0] : null
      }
      for (const n of plain) {
        if (has(n)) continue
        const longer = all().filter((m) => shortsOf(m).includes(n))
        if (longer.length === 1 && addAlias(longer[0], n)) continue
        put(n)
      }
      for (const n of names.filter(baseName)) {
        if (has(n)) continue
        const owner = lookup(baseName(n))
        if (!owner || !addAlias(owner, n)) put(n)
      }
      // new cards go in the order their characters first appear in the script, under any of their spellings
      const start = arr.length - fresh.length
      const firstAt = (m) => Math.min(...[...spellings(m), ...aliasesOf(m)].map((n) => scriptNames.indexOf(n)).filter((i) => i >= 0))
      const sorted = arr.toArray().slice(start).sort((a, b) => firstAt(a) - firstAt(b)).map((m) => m.clone())
      arr.delete(start, sorted.length)
      arr.push(sorted)
    })
    return { characters: fresh.length, aliases: added.length }
  }

  function newCharacter(name = '') {
    const m = new Y.Map()
    // new characters start each of the bottom lists with a bullet, which can be deleted like any text
    for (const f of TEXT_FIELDS) m.set(f, new Y.Text(f === 'name' ? name : LIST_FIELDS.includes(f) ? BULLET : ''))
    m.set('gender', '')
    return m
  }

  const heading = (text, cls = '') => h('div', { class: 'cc-h ' + cls }, text)
  const area = (m, f, cls = '', ph = '') => {
    const ta = h('textarea', { class: 'cc-in ' + cls, spellcheck: true, placeholder: ph })
    bindText(ta, txt(m, f), editable)
    return ta
  }

  // one of the bottom lists: Enter starts another bullet, and the box grows to fit what is typed
  const list5 = (m, f) => {
    const ta = area(m, f, 'cc-tall')
    const example = h('div', { class: 'cc-example', 'aria-hidden': 'true' }, EXAMPLES[f])
    ta.setAttribute('aria-description', EXAMPLES[f])
    const grow = () => {
      example.hidden = !['', BULLET.trim()].includes(ta.value.trim())
      ta.style.height = '0'; ta.style.height = ta.scrollHeight + 2 + 'px'
    }
    ta.addEventListener('keydown', (e) => {
      const line = ta.value.slice(0, ta.selectionStart).split('\n').at(-1)
      if (e.key !== 'Enter' || e.shiftKey || e.isComposing || ta.readOnly || !line.startsWith(BULLET)) return
      e.preventDefault()
      ta.setRangeText('\n' + BULLET, ta.selectionStart, ta.selectionEnd, 'end')
      ta.dispatchEvent(new Event('input', { bubbles: true }))
    })
    ta.addEventListener('input', grow)
    const text = txt(m, f), later = () => requestAnimationFrame(grow)
    text.observe(later) // other people's typing
    disposers.push(() => text.unobserve(later))
    new ResizeObserver(([entry]) => { if (entry.contentRect.width !== ta.lastWidth) { ta.lastWidth = entry.contentRect.width; grow() } }).observe(ta)
    return h('div', { class: 'cc-list-box' }, ta, example)
  }

  function card(m) {
    const nameIn = h('input', { class: 'cc-name', placeholder: 'First', 'aria-label': 'First name', spellcheck: false, maxLength: 60 })
    const part = (field, label) => {
      const el = h('input', { class: 'cc-' + field, placeholder: label, 'aria-label': label, spellcheck: false, maxLength: field === 'aliases' ? 300 : 60 })
      bindText(el, txt(m, field), editable)
      return el
    }
    bindText(nameIn, txt(m, 'name'), editable)
    const gender = h('select', { class: 'cc-gender', disabled: !editable },
      h('option', { value: '' }, '------'), h('option', { value: 'male' }, 'Male'), h('option', { value: 'female' }, 'Female'))
    gender.value = m.get('gender') || ''
    gender.onchange = () => m.set('gender', gender.value)
    const watch = () => { gender.value = m.get('gender') || '' }
    m.observe(watch)
    disposers.push(() => m.unobserve(watch))

    const photoImg = h('img', { alt: '', draggable: false })
    const photoHint = h('span', { class: 'cc-photo-icon' })
    photoHint.innerHTML = PHOTO_ICON
    const photoDel = editable ? h('button', { class: 'cc-photo-del', title: 'Remove photo', onclick: (e) => { e.stopPropagation(); m.set('photo', '') } }, '\u00d7') : null
    const fileIn = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif', style: { display: 'none' } })
    const photoBox = h('div', { class: 'cc-photo', title: editable ? 'Upload a picture of this character' : '', onclick: () => editable && fileIn.click() }, photoImg, photoHint, photoDel, fileIn)
    photoBox.addEventListener('dragover', (e) => { if (editable && e.dataTransfer.types.includes('Files')) { e.preventDefault(); photoBox.style.outline = '2px solid var(--accent)' } })
    photoBox.addEventListener('dragleave', () => { photoBox.style.outline = '' })
    photoBox.addEventListener('drop', (e) => { photoBox.style.outline = ''; const f = e.dataTransfer.files[0]; if (editable && f) { e.preventDefault(); e.stopPropagation(); usePhoto(f) } })
    fileIn.onchange = () => { const f = fileIn.files[0]; fileIn.value = ''; usePhoto(f) }
    async function usePhoto(f) {
      if (!f) return
      try { const blob = await reframe(f); if (blob) m.set('photo', await uploadBlob(blob)) } catch (e) { alert(e.message) }
    }
    const paintPhoto = () => {
      const id = m.get('photo')
      photoBox.classList.toggle('has', !!id)
      if (!id) { photoImg.removeAttribute('src'); return }
      imageUrl(id).then((u) => { if (m.get('photo') === id) photoImg.src = u }).catch(() => {})
    }
    paintPhoto()
    const watchPhoto = (ev) => { if (ev.keysChanged.has('photo')) paintPhoto() }
    m.observe(watchPhoto)
    disposers.push(() => m.unobserve(watchPhoto))

    const arrows = h('div', { class: 'cc-arrows' })
    arrows.innerHTML = ARROWS
    const del = editable ? h('button', { class: 'cc-del ghost', title: 'Delete this character card', onclick: () => {
      const i = arr.toArray().indexOf(m)
      if (i < 0) return
      const copy = m.clone() // every field, photo included
      arr.delete(i, 1)
      document.querySelector('.toast')?.remove()
      const toast = h('div', { class: 'toast', role: 'status' }, 'Character deleted', h('button', { onclick: () => { toast.remove(); arr.insert(Math.min(i, arr.length), [copy]) } }, 'Undo'))
      document.body.append(toast)
      setTimeout(() => toast.remove(), 30000)
    } }, '\u00d7') : null

    const bottom = [['GOALS', 'goals'], ['RELATIONSHIPS', 'relationships'], ['LIFESTYLE', 'lifestyle'], ['PRESENTATION', 'presentation'], ['DIALOGUE', 'dialogue']]
    return h('div', { class: 'cc-card' },
      h('i', { class: 'grime', 'aria-hidden': 'true' }),
      arrows,
      heading('Character Map', 'cc-title'),
      h('div', { class: 'cc-names' }, part('prefix', 'Prefix'), nameIn, part('last', 'Last'), part('suffix', 'suffix'), part('aliases', 'Aliases')),
      photoBox,
      h('div', { class: 'cc-box cc-desc' }, heading('Description'), area(m, 'description', '', 'Who are they?')),
      h('div', { class: 'cc-rule' }),
      h('div', { class: 'cc-who' }, gender),
      h('div', { class: 'cc-box cc-neg' },
        heading('Negative Experience'),
        h('div', { class: 'cc-help' }, 'This could be a single event, or a pattern.'),
        area(m, 'neg')),
      h('div', { class: 'cc-box cc-core' },
        heading('Core Belief'),
        h('div', { class: 'cc-help' }, 'A coping mechanism.'),
        h('div', { class: 'cc-quote' },
          h('span', { class: 'cc-q cc-q-open' }, '\u201c'),
          h('div', { class: 'cc-prompt' }, 'To prevent this from affecting me again, I must ...'),
          h('span', { class: 'cc-q cc-q-close' }, '\u201d')),
        area(m, 'core', 'cc-core-in'),
        h('div', { class: 'cc-note' }, 'Note: this is a general solution to a specific problem.')),
      h('div', { class: 'cc-sub cc-sub-up' }, '\u25b2 SUBCONSCIOUS'),
      h('div', { class: 'cc-sub cc-sub-down' }, '\u25bc CONSCIOUS'),
      h('div', { class: 'cc-stated' },
        h('div', { class: 'cc-stated-body' },
          heading('Stated Belief (Lie)'),
          h('div', { class: 'cc-help' }, 'Unhealthy people usually aren\u2019t conscious of the fact that their beliefs are coping mechanisms, so they create a ', h('u', {}, 'narrative'), ' to justify the core belief.'),
          area(m, 'stated'))),
      h('div', { class: 'cc-box cc-affects' }, heading('The core belief affects all areas of their life')),
      h('div', { class: 'cc-bottom' },
        ...bottom.map(([title, f]) => h('div', { class: 'cc-col' }, heading(title), list5(m, f)))),
      del)
  }

  const list = h('div', { class: 'cc-list' })
  const status = h('span', { class: 'cc-status' })
  function renderList() {
    disposers.forEach((d) => d()); disposers = []
    const cards = arr.toArray().map((m, i) => { const el = card(m); el.dataset.cur = 'char:' + i; return el })
    const add = h('button', { class: 'cc-add', 'aria-label': 'Create a character', disabled: !editable, onclick: () => ydoc.transact(() => arr.push([newCharacter()])) })
    add.innerHTML = '<svg viewBox="40 40 80 80" width="50%" height="50%" overflow="visible" stroke="currentColor" stroke-width="4" stroke-linecap="round" aria-hidden="true"><path d="M40 80h80M80 40v80"/></svg>'
    list.classList.toggle('empty', !cards.length)
    list.replaceChildren(...(cards.length ? cards : [add, h('div', { class: 'cc-empty' }, editable ? 'Create a character.' : 'No characters yet.')]))
  }

  const importBtn = h('button', { disabled: !editable, onclick: () => {
    const got = importNames(getScriptNames())
    const count = (n, one) => (n ? `${n} ${n === 1 ? one : one + (one === 'alias' ? 'es' : 's')}` : '')
    const what = [count(got.characters, 'character'), count(got.aliases, 'alias')].filter(Boolean).join(' and ')
    status.textContent = what ? `Added ${what}.` : 'No new characters found in the script.'
  } }, 'Import Characters From Script')
  const addBtn = h('button', { class: 'primary', title: 'Add a character card', disabled: !editable, onclick: () => ydoc.transact(() => arr.push([newCharacter()])) }, '+ Character')

  panel.classList.add('cc-panel')
  panel.append(h('div', { class: 'script-toolbar' }, addBtn, spellButton(), findButton(), h('span', { class: 'spacer' }), status, importBtn), list)
  arr.observe(renderList)
  renderList()
  status.addEventListener('click', () => { status.textContent = '' })

  return {
    onShow() {},
    getResolver,
    observe(cb) { arr.observeDeep(cb) },
    // NAME -> 'male' | 'female' | '' for every character card
    getGenders() {
      const out = new Map()
      for (const m of arr.toArray()) {
        const n = fullName(m)
        if (n) out.set(n, m.get('gender') || '')
      }
      return out
    },
  }
}
