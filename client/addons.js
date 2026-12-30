// Project chat, character sheet reordering and beat sheet page numbers.
// No imports, so it works on the shared document it is handed by main.js.
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n }
const ICON = '<svg viewBox="0 0 24 24" width="1.625rem" height="1.625rem" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="position:absolute;inset:0;margin:auto"><path d="M4 4h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H8l-5 4V5a1 1 0 0 1 1-1Z"/><path d="M7.5 9h9M7.5 13h6"/></svg>'
const firstName = (s) => { const n = String(s || '').trim().split(/[\s@]+/)[0] || 'Someone'; return n[0].toUpperCase() + n.slice(1).toLowerCase() }
let stop = null

window.addEventListener('scripe-project', ({ detail: { ydoc, me, role, id, provider } }) => {
  stop?.()
  const chat = ydoc.getArray('chat'), chars = ydoc.getArray('characters')
  const canSort = role !== 'reviewer'

  // ---------- chat ----------
  const btn = el('button', 'gear chatbtn'); btn.innerHTML = ICON; btn.title = 'Chat'; btn.setAttribute('aria-label', 'Chat')
  const win = el('div', 'chatwin'); win.hidden = true
  const bar = el('div', 'chat-bar'), x = el('button', 'chat-x', '✕'), list = el('div', 'chat-list')
  const input = el('textarea'), send = el('button', 'primary', 'Send'), foot = el('div', 'chat-foot')
  bar.append(el('strong', '', 'Chat'), x)
  input.rows = 2; input.placeholder = 'Enter message..'
  foot.append(input, send); win.append(bar, list, foot)

  const paint = () => {
    list.replaceChildren(...chat.toArray().map((m) => {
      const row = el('div', 'chat-msg')
      const t = new Date(m.at), hm = [t.getHours(), t.getMinutes()].map((n) => String(n).padStart(2, '0')).join(':')
      row.append(el('strong', '', firstName(m.name) + ': '), m.text, el('span', 'chat-time', ' | ' + hm))
      return row
    }))
    list.scrollTop = list.scrollHeight
  }
  const post = () => {
    const text = input.value.trim()
    if (!text) return
    chat.push([{ name: me.name || me.email, text: text.slice(0, 4000), at: Date.now() }])
    input.value = ''; input.focus()
  }
  send.onclick = post
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); post() } }

  // position and size, kept inside the window
  let box = null
  const place = (b) => {
    const w = Math.min(Math.max(b.w, 180), innerWidth), h = Math.min(Math.max(b.h, 200), innerHeight)
    box = { w, h, x: Math.min(Math.max(b.x, 0), innerWidth - w), y: Math.min(Math.max(b.y, 0), innerHeight - h) }
    Object.assign(win.style, { left: box.x + 'px', top: box.y + 'px', width: w + 'px', height: h + 'px' })
  }
  const toggle = () => {
    win.hidden = !win.hidden
    btn.classList.toggle('open', !win.hidden)
    if (win.hidden) return
    btn.classList.remove('unread')
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize)
    place(box || { w: 20.78125 * rem, h: innerHeight / 2, x: 4.25 * rem, y: innerHeight / 2 - 1.5 * rem })
    paint(); input.focus()
  }
  btn.onclick = x.onclick = toggle

  // edges: any of n, s, e, w; "move" is the title bar
  const drag = (handle, dir) => {
    handle.onpointerdown = (e) => {
      if (e.button !== 0 || e.target === x) return
      e.preventDefault(); handle.setPointerCapture(e.pointerId)
      const s = { ...box }, sx = e.clientX, sy = e.clientY
      handle.onpointermove = (ev) => {
        const dx = ev.clientX - sx, dy = ev.clientY - sy, b = { ...s }
        if (dir === 'move') { b.x += dx; b.y += dy }
        if (dir.includes('e') && dir !== 'move') b.w = Math.min(s.w + dx, innerWidth - s.x)
        if (dir.includes('s')) b.h = Math.min(s.h + dy, innerHeight - s.y)
        if (dir !== 'move' && dir.includes('w')) { b.w = Math.min(Math.max(s.w - dx, 180), s.x + s.w); b.x = s.x + s.w - b.w }
        if (dir.includes('n')) { b.h = Math.min(Math.max(s.h - dy, 200), s.y + s.h); b.y = s.y + s.h - b.h }
        place(b)
      }
      handle.onlostpointercapture = () => { handle.onpointermove = null }
    }
  }
  drag(bar, 'move')
  for (const d of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) { const g = el('i', 'chat-grip g-' + d); win.append(g); drag(g, d) }
  const onResize = () => { if (!win.hidden) place(box) }
  addEventListener('resize', onResize)
  chat.observe(paint)
  // red dot: someone else's message arrived while the window was closed. The history loaded on opening doesn't count.
  const key = (m) => `${m.at}|${m.name}|${m.text}`
  let seen = null
  const settle = () => { seen ||= new Set(chat.toArray().map(key)) }
  provider.on('synced', settle)
  const notify = (event) => {
    if (!seen) return
    const fresh = chat.toArray().filter((m) => !seen.has(key(m)))
    for (const m of fresh) seen.add(key(m))
    if (fresh.length && win.hidden && !event.transaction.local) btn.classList.add('unread')
  }
  chat.observe(notify)
  document.body.append(btn, win)

  // ---------- character sheet order ----------
  let from = null
  const index = (card) => Number(card.dataset.cur.split(':')[1])
  const addGrips = () => {
    if (!canSort) return
    for (const card of document.querySelectorAll('.cc-card[data-cur]')) {
      if (card.querySelector(':scope > .cc-grip')) continue
      const grip = el('div', 'cc-grip', '⠿'); grip.title = 'Drag to reorder'; grip.draggable = true
      grip.ondragstart = (e) => { from = index(card); e.dataTransfer.setData('application/x-scripe-card', ''); e.dataTransfer.setDragImage(grip, 0, 0); card.classList.add('cc-moving') }
      grip.ondragend = () => { from = null; card.classList.remove('cc-moving') }
      card.addEventListener('dragover', (e) => { if (from !== null) e.preventDefault() })
      card.addEventListener('drop', (e) => {
        if (from === null) return
        e.preventDefault()
        const a = from, b = index(card); from = null
        if (a === b || a >= chars.length || b >= chars.length) return
        // the dragged sheet takes the place of the one it is dropped on
        ydoc.transact(() => { const copy = chars.get(a).clone(); chars.delete(a, 1); chars.insert(b, [copy]) })
      })
      card.append(grip)
    }
  }

  // ---------- beat sheet page numbers follow the Save the Cat sidebar ----------
  const syncPages = () => {
    const pages = new Map([...document.querySelectorAll('.catbar .cat-beat')].map((b) => [
      b.querySelector('strong').textContent, b.querySelector('.cat-pg').textContent.slice(1, -1)]))
    for (const beat of document.querySelectorAll('.beats .beat')) {
      const to = pages.get(beat.querySelector('h3')?.textContent), pg = beat.querySelector('.pg')
      if (to && pg && pg.textContent !== to) pg.textContent = to
    }
  }

  let queued = 0
  const watch = new MutationObserver(() => { queued ||= requestAnimationFrame(() => { queued = 0; addGrips(); syncPages() }) })
  watch.observe(document.body, { childList: true, subtree: true })

  const leave = () => { if (!location.hash.startsWith('#/p/' + id)) stop() }
  addEventListener('hashchange', leave)
  stop = () => {
    stop = null
    watch.disconnect(); chat.unobserve(paint); chat.unobserve(notify); provider.off('synced', settle); btn.remove(); win.remove()
    removeEventListener('resize', onResize); removeEventListener('hashchange', leave)
  }
})

// ---------- desktop app: typing can stop working after a system dialog until the window is refocused ----------
for (const k of ['confirm', 'alert']) {
  const native = window[k].bind(window)
  window[k] = (m) => { const r = native(m); window.scripeDesktop?.refocus?.(); return r }
}

// ---------- confirm before deleting a revision ----------
let quietUntil = 0
window.scripeAskDelete = (label, remove) => {
  if (Date.now() < quietUntil) return remove()
  document.querySelector('.del-ask')?.remove()
  const bg = el('div', 'modal-bg del-ask'), box = el('div', 'modal'), row = el('div', 'row')
  const dot = el('input'), pick = el('label', 'quiet'), no = el('button', '', 'Cancel'), yes = el('button', 'primary', 'Delete')
  dot.type = 'radio'
  let on = false
  dot.onclick = () => { on = !on; dot.checked = on } // a second click clears the dot
  pick.append(dot, "Don't ask again for 5 minutes")
  const close = () => { bg.remove(); removeEventListener('keydown', key, true); removeEventListener('hashchange', close) }
  const key = (e) => { if (e.key === 'Escape') { e.preventDefault(); close() } }
  no.onclick = close
  yes.onclick = () => { if (on) quietUntil = Date.now() + 300000; close(); remove() }
  bg.onmousedown = (e) => { if (e.target === bg) close() }
  row.append(el('span', 'spacer'), no, yes)
  box.append(el('h2', '', 'Delete revision?'), el('p', '', `"${label}" will be permanently deleted. This cannot be undone.`), pick, row)
  bg.append(box); document.body.append(bg)
  addEventListener('keydown', key, true); addEventListener('hashchange', close)
  no.focus()
}
