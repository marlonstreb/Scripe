// Desktop: projects joined on another computer stay on the home page while the host keeps Scripe open.
// Imports nothing, so it also runs on its own.
if (window.scripeDesktop && location.hostname === '127.0.0.1') {
  const ROLES = { coowner: 'Co-Owner', editor: 'Editor', reviewer: 'Reviewer' }
  const el = (tag, className, ...kids) => { const e = document.createElement(tag); e.className = className; e.append(...kids.filter(Boolean)); return e }
  const api = async (p, body) => {
    const token = document.cookie.match(/scripe_token=([a-f0-9]+)/)?.[1]
    if (!token) throw new Error('Please sign in.')
    const r = await fetch('/api' + p, { method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.error || 'Something went wrong.')
    return j
  }
  let found = [], asking = false, seen = null

  const open = async (p) => {
    try {
      const r = await api('/knock', { host: p.hid })
      location.href = `${r.url}/#/lan/${encodeURIComponent(JSON.stringify({ ...r.ticket, project: r.project, back: location.origin }))}`
    } catch (e) { alert(e instanceof TypeError ? 'Could not reach the host.' : e.message) }
  }
  function card(p) {
    const c = el('div', 'pcard',
      el('div', 'pcard-head', el('span', 'pcard-title', p.title), el('span', 'pcard-type', p.type)),
      el('div', 'pcard-who', el('span', 'pcard-owner', p.owner), el('span', 'pcard-role', 'Joined'), ROLES[p.role] && el('span', 'pcard-role', ROLES[p.role])),
      p.people > 1 && el('div', 'pcard-pages', `${p.people} people`),
      el('div', 'pcard-foot', `${p.pages} ${p.pages === 1 ? 'page' : 'pages'}${p.updated ? ' \u00b7 edited ' + new Date(p.updated).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}`))
    c.dataset.joined = p.id
    c.onclick = () => open(p)
    if (p.color) {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(p.color.slice(i, i + 2), 16))
      const ink = r * .299 + g * .587 + b * .114 > 145 ? '#1a1a1a' : '#fff'
      c.style.background = p.color
      c.style.color = ink
      c.style.setProperty('--title-ink', ink)
      c.classList.add('colored')
    }
    return c
  }
  // the page redraws its own cards at times, so put these back whenever they differ
  function paint() {
    const list = document.querySelector('.dash .proj-grid')
    if (!list) return
    // a project already listed as hosted on this network is not listed twice
    const nearby = new Set([...list.querySelectorAll('[data-lan] .pcard-title')].map((t) => t.textContent))
    const show = found.filter((p) => !nearby.has(p.title))
    const want = JSON.stringify(show)
    const have = list.querySelectorAll('[data-joined]')
    if (list === seen?.list && want === seen.want && have.length === show.length) return
    seen = { list, want }
    have.forEach((c) => c.remove())
    list.append(...show.map(card))
    if (show.length) list.parentElement.classList.remove('no-scroll')
  }
  async function ask() {
    if (asking || !document.querySelector('.dash .proj-grid')) return
    asking = true
    try { found = await api('/joined'); paint() } catch {}
    asking = false
  }
  let home = null
  setInterval(() => {
    const list = document.querySelector('.dash .proj-grid')
    if (list && list !== home) ask() // just arrived on the home page
    home = list
    paint()
  }, 500)
  setInterval(ask, 4000)
}
