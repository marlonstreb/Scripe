// Sharing links (web), the Host button and invitation pop-ups (desktop).
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }
import './toasts.js'
const missed = () => { try { return JSON.parse(localStorage.getItem('scripe_missed')) || [] } catch { return [] } }
const keep = (list) => { try { localStorage.setItem('scripe_missed', JSON.stringify(list.slice(-20))) } catch {} }
let accept
function inviteRow(m, done) {
  return [el('span', { textContent: `${m.from} is hosting “${m.title}”` }),
    el('button', { className: 'primary', textContent: 'Join', style: 'background:var(--accent)', onclick: () => accept(m, done) }),
    el('button', { className: 'danger-solid', textContent: 'Delete', onclick: done })]
}
window.scripeBell = () => {
  const b = el('button', { title: 'Notifications', ariaLabel: 'Notifications', className: 'bell', style: 'width:3.5rem;height:3.5rem;padding:0;border-radius:50%!important;display:grid;place-items:center',
    innerHTML: '<svg viewBox="0 0 24 24" width="1.75rem" height="1.75rem" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.7 21a2 2 0 0 1-3.4 0"/></svg>' })
  b.onclick = () => {
    const box = el('dialog', { style: 'background:var(--panel);color:var(--ink);border:1px solid var(--line);width:min(460px,90vw);min-height:160px;padding:18px' })
    const paint = () => {
      const list = missed()
      box.replaceChildren(...(list.length ? list.map((m, i) => el('div', { style: 'display:flex;gap:8px;align-items:center;margin-bottom:8px' }, ...inviteRow(m, () => { keep(missed().filter((_, j) => j !== i)); paint() })))
        : [el('div', { textContent: 'No notifications.', style: 'text-align:center;margin:45px 0' })]), el('button', { textContent: 'Close', onclick: () => box.close() }))
    }
    paint(); box.onclose = () => box.remove(); document.body.append(box); box.showModal()
  }
  return b
}
const desktop = !!window.scripeDesktop && location.hostname === '127.0.0.1'

// home header: project search, plus a server address box in the desktop app
let query = '', join
function header() {
  const brand = document.querySelector('.dash .topbar > strong')
  if (brand && !document.querySelector('.proj-search')) {
    query = ''
    const search = el('input', { className: 'proj-search', type: 'search', placeholder: 'Search projects', oninput: () => { query = search.value.trim().toLowerCase(); filter() } })
    brand.after(search)
    if (desktop) {
      const box = el('input', { className: 'server-addr', placeholder: 'Enter join code' })
      box.onkeydown = (e) => { if (e.key === 'Enter' && box.value.trim()) join(box.value.trim()) }
      const bell = document.querySelector('.dash .topbar .bell')
      if (bell) bell.before(box); else search.after(box)
    }
  }
  filter()
}
function filter() {
  document.querySelectorAll('.dash .pcard').forEach((c) => {
    const show = !query || (c.querySelector('.pcard-title')?.textContent || '').toLowerCase().includes(query)
    if (c.hidden === show) c.hidden = !show
    const display = show ? '' : 'none'
    if (c.style.display !== display) c.style.display = display
  })
}
new MutationObserver(header).observe(document.documentElement, { childList: true, subtree: true })

// a button that copies some text and says so
function copyButton(text, label = 'Copy link') {
  const b = el('button', { type: 'button', textContent: label })
  b.onclick = () => navigator.clipboard.writeText(text).then(() => { b.textContent = 'Copied'; setTimeout(() => { b.textContent = label }, 1500) }, () => prompt('Copy this link:', text))
  return b
}
// after Invite in the Share window
window.scripeShared = (msg, r) => {
  if (r.link) msg.replaceChildren(r.emailed ? 'Invite emailed. You can also send the link yourself: ' : 'Send this person their private link: ', copyButton(r.link))
  else msg.textContent = r.desktop ? 'Added for accounts on this computer. To let in someone on another computer, use an invite code.' : 'Role updated.'
}

const cookie = () => document.cookie.match(/scripe_token=([a-f0-9]+)/)?.[1]
const api = async (p, method = 'GET', body) => {
  const token = cookie()
  if (!token) throw new Error('Please sign in.')
  const r = await fetch('/api' + p, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), { status: r.status })
  return j
}

// ---------- accepting a web invite link ----------
const link = location.hash.match(/^#\/invite\/([\w-]+)$/)?.[1]
if (link) { sessionStorage.setItem('scripe_invite', link); history.replaceState(null, '', '#/') }
let accepting = false, tried = ''
async function acceptInvite() {
  const token = sessionStorage.getItem('scripe_invite')
  if (!token || accepting || !cookie() || tried === cookie() + token) return
  accepting = true
  tried = cookie() + token
  try {
    const { id } = await api('/accept', 'POST', { token })
    sessionStorage.removeItem('scripe_invite')
    location.hash = `#/p/${id}/script`
  } catch (e) {
    if (e.status === 404) sessionStorage.removeItem('scripe_invite')
    alert(e.message)
  }
  accepting = false
}
if (!desktop) setInterval(acceptInvite, 1000)

if (desktop) {
  const card = 'background:#2a2a2c;color:#f2efe9;border:1px solid #555;border-radius:10px;padding:18px;box-shadow:0 8px 30px #0008;'
  const line = (...kids) => el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px;margin:8px 0' }, ...kids)

  async function openHost(id) {
    const [lan, net] = await Promise.all([api(`/projects/${id}/lan`), api(`/projects/${id}/host`)])
    const lanNote = el('div', { className: 'muted' }), netNote = el('div', { className: 'muted', style: 'user-select:text' })
    const lanBtn = el('button', { className: 'primary' })
    let lanOn = false
    const remember = el('input', { type: 'checkbox', checked: lan.remember })
    const btn = el('button', { className: 'primary' })
    let on = net.on

    const paint = () => {
      btn.textContent = on ? 'Stop' : 'Start'
    }
    const showLan = (s) => {
      lanOn = !!s.lan
      lanBtn.textContent = lanOn ? 'Stop' : 'Start'
      lanNote.textContent = !lanOn ? '' : s.addresses.length ? 'Anyone on your network can join as a reviewer.' : 'No network connection'
    }
    const put = (body) => api(`/projects/${id}/lan`, 'PUT', body).then(showLan, (e) => { lanNote.textContent = e.message })
    lanBtn.onclick = () => put({ lan: lanOn ? '' : 'reviewer' })
    remember.onchange = () => put({ remember: remember.checked })
    const showNet = (s) => { on = s.on; netNote.textContent = s.url; paint() }
    btn.onclick = async () => {
      btn.disabled = true
      btn.textContent = on ? 'Stopping…' : 'Starting…'
      try {
        showNet(await api(`/projects/${id}/host`, 'PUT', { on: !on })); mark()
        // hosting has started: swap this window for Share, where the invite link is
        if (on && box.isConnected) {
          box.close()
          ;[...document.querySelectorAll('button.primary')].find((b) => b.textContent === 'Share' || b.textContent === 'Multiplayer')?.click()
        }
      } catch (e) { paint(); netNote.textContent = e.message }
      btn.disabled = false
    }
    showLan(lan); showNet(net)
    if (!net.on) api(`/projects/${id}/host/warm`, 'POST').catch(() => {}) // get the address ready while this window is open
    const hr = () => el('hr', { style: 'border-color:#555;margin:16px 0' })
    const box = el('dialog', { style: card + 'width:min(420px,90vw)' }, el('h2', { textContent: 'Host' }),
      line(el('div', { textContent: 'Host to LAN' }), lanBtn), lanNote, el('label', { className: 'check' }, remember, ' Remember for this project'),
      hr(), line(el('div', { textContent: 'Host to server' }), btn), netNote,
      el('div', { style: 'text-align:right;margin-top:16px' }, el('button', { textContent: 'Done', onclick: () => box.close() })))
    box.onclose = () => box.remove()
    document.body.append(box)
    box.showModal()
  }

  // the invite link rows at the top of the Share window
  window.scripeInvites = (id, joined) => {
    const create = el('button', { type: 'button', className: 'primary', textContent: 'Create invite code' })
    const link = el('button', { type: 'button', className: 'invite-link', title: 'Click to copy', disabled: true })
    const spot = el('span', { className: 'copy-spot invite-spot' }, link)
    const uses = el('select', { ariaLabel: 'Uses' }, ...[1, 2, 3, 4].map((n) => el('option', { value: n, textContent: n === 1 ? '1 person' : `${n} people` })))
    const count = el('span', { className: 'muted' })
    const cancel = el('button', { type: 'button', textContent: 'Cancel active code', disabled: true })
    const msg = el('div', { className: 'muted' })
    const box = el('div', { className: 'invite-box' },
      el('div', { className: 'row' }, create, spot, el('span', { textContent: 'Uses:' }), uses),
      el('div', { className: 'row' }, count, cancel), msg)
    const show = (url) => { link.textContent = url; link.disabled = !url }
    let guests
    const paint = (s) => {
      count.textContent = `${s.unused} unused code use${s.unused === 1 ? '' : 's'}`
      cancel.disabled = !s.unused
      show(s.unused ? s.code : '') // still there when the window is opened again
      // someone joined while the window was open: redraw the list of people
      if (guests !== undefined && guests !== s.guests.length) joined()
      guests = s.guests.length
    }
    const refresh = () => api(`/projects/${id}/guests`).then(paint, (e) => { msg.textContent = e.message })
    const copied = (textContent) => {
      spot.querySelector('.copied-pop')?.remove()
      const pop = el('span', { className: 'copied-pop', textContent })
      pop.onanimationend = () => pop.remove()
      spot.append(pop)
    }
    link.onclick = () => navigator.clipboard.writeText(link.textContent).then(() => copied('Copied'), () => copied('Copy failed'))
    create.onclick = async () => {
      create.disabled = true
      msg.textContent = ''
      try {
        show((await api(`/projects/${id}/guests`, 'POST', { uses: Number(uses.value) })).code)
        await refresh()
      } catch (e) { msg.textContent = e.message }
      create.disabled = false
    }
    cancel.onclick = () => api(`/projects/${id}/guests`, 'DELETE').then((s) => { msg.textContent = ''; paint(s) }, (e) => { msg.textContent = e.message })
    refresh()
    const timer = setInterval(() => (box.isConnected ? refresh() : clearInterval(timer)), 3000)
    return box
  }

  // hosting look: button text, ring on your own icon
  async function mark() {
    const id = location.hash.match(/^#\/p\/([^/?]+)/)?.[1]
    const b = document.querySelector('button[data-host]')
    const on = !!(id && b && (await api(`/projects/${id}/host`).catch(() => null))?.on)
    if (on) document.body.dataset.hosting = id; else delete document.body.dataset.hosting
    if (b) { const t = on ? 'Hosting...' : 'Host'; if (b.textContent !== t) b.textContent = t }
  }
  setInterval(mark, 2000)

  // put "Host" to the left of Share, for owners and co-owners
  let busy = false
  async function addButton() {
    const id = location.hash.match(/^#\/p\/([^/?]+)/)?.[1]
    const share = [...document.querySelectorAll('button.primary')].find((b) => b.textContent === 'Share' || b.textContent === 'Multiplayer')
    if (!share || !id || busy || share.previousElementSibling?.dataset.host === id) return
    busy = true
    try {
      await api(`/projects/${id}/lan`) // refused unless this person may host
      if (share.isConnected) share.before(el('button', { className: 'primary', textContent: 'Host', onclick: () => openHost(id).catch((e) => alert(e.message)) }))
      if (share.previousElementSibling) share.previousElementSibling.dataset.host = id
    } catch { share.dataset.nohost = id }
    setTimeout(() => { busy = false }, 1000)
  }
  new MutationObserver(addButton).observe(document.documentElement, { childList: true, subtree: true })

  // ask the host (through this computer's own server) before opening its page
  const enter = async (body) => {
    const r = await api('/knock', 'POST', body)
    location.href = `${r.url}/#/lan/${encodeURIComponent(JSON.stringify({ ...r.ticket, project: r.project, back: location.origin }))}`
  }
  join = async (text) => {
    try {
      const from = /^https?:/i.test(text) ? `hosted at ${new URL(text).host}` : `with the code ${text.toUpperCase()}`
      if (!confirm(`Join the project ${from}?\n\nOnly continue if this came from someone you trust.`)) return
      await enter({ link: text })
    } catch (e) { alert(e instanceof TypeError ? 'Could not reach your own Scripe. Restart the app.' : e.message) }
  }

  let seen
  try { seen = new Set(JSON.parse(localStorage.getItem('scripe_seen'))) } catch { seen = new Set() }
  let pop
  accept = async (m, done) => {
    try { await enter({ host: m.hid }); done() } catch (e) { alert(e.message) }
  }
  async function check() {
    if (pop?.isConnected) return
    const list = await api('/invites').catch(() => [])
    const key = (x) => x.url + x.project + x.n
    const m = list.find((x) => !seen.has(key(x)))
    if (!m) return
    seen.add(key(m))
    try { localStorage.setItem('scripe_seen', JSON.stringify([...seen].slice(-50))) } catch {}
    pop = el('div', { className: 'del-toast', role: 'alertdialog' })
    pop.append(...inviteRow(m, () => pop.remove()))
    pop.addEventListener('expired', () => keep([...missed(), m]))
    document.body.append(pop)
  }
  // someone on this network is hosting: a toast offers to join
  const offered = () => { try { return JSON.parse(sessionStorage.getItem('scripe_lan_seen')) || [] } catch { return [] } }
  async function nearby() {
    const me = await api('/me').catch(() => null)
    if (!me || me.user.email === 'offline@scripe.local' || !me.user.name?.trim()) return
    const found = await window.scripeDesktop.lanList?.().catch(() => null)
    if (!found) return
    const key = (p) => `${p.url} ${p.id}`
    const before = offered()
    for (const p of found) {
      if (before.includes(key(p))) continue
      const toast = el('div', { className: 'del-toast', role: 'alertdialog' })
      const enterLan = async () => {
        try {
          const who = await api('/lan-ticket', 'POST', { host: p.url })
          location.href = `${p.url}/#/lan/${encodeURIComponent(JSON.stringify({ ...who, project: p.id, back: location.origin }))}`
        } catch (e) { alert(e.message) }
      }
      toast.append(el('span', { textContent: `${p.owner || p.host} is hosting “${p.title}” on your network` }),
        el('button', { className: 'primary', textContent: 'Join', style: 'background:var(--accent)', onclick: enterLan }),
        el('button', { textContent: 'Dismiss', onclick: () => toast.remove() }))
      document.body.append(toast)
    }
    // forget the ones that stopped, so hosting again is announced again
    try { sessionStorage.setItem('scripe_lan_seen', JSON.stringify(found.map(key))) } catch {}
  }
  setInterval(nearby, 4000)

  // a join link opened from a browser: join once someone is signed in
  let taking = false
  setInterval(async () => {
    if (taking || !cookie()) return
    taking = true
    try {
      const me = await api('/me').catch(() => null)
      const link = me && await window.scripeDesktop.takeLink?.()
      if (link) await join(link)
    } finally { taking = false }
  }, 1000)

  setTimeout(check, 4000)
  setInterval(check, 30000)
}
