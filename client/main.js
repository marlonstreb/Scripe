// Client entry point: home page, project views and routing.

import { boxCursors } from './boxcursors.js'
import '@fontsource/courier-prime/400.css'
import '@fontsource/courier-prime/700.css'
import '@fontsource/courier-prime/400-italic.css'
import '@fontsource/inter/300.css'
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/inter/700.css'
import '@fontsource/inter/700-italic.css'
import './zoom.js'
import { uiScale, applyScale } from './uiscale.js'
import { withContd } from '../shared/contd.js'
import { lineDiff } from '../shared/linediff.js'
import { find as findBox } from './boxcursors.js'
import { findButton } from './findreplace.js'
import './style.css'
import { mountHeader } from './header.js'
import './addons.js'
import { mountTabSettings } from './tabsettings.js'
import { createSidebar } from './sidebar.js'
import './egg.js'
import { mountTimers } from './timers.js'
import { trackProgress } from './progress.js'
import iNote from '@phosphor-icons/core/duotone/note-blank-duotone.svg?raw'
import iImage from '@phosphor-icons/core/duotone/image-duotone.svg?raw'
import iScript from '@phosphor-icons/core/duotone/file-text-duotone.svg?raw'
import iPad from '@phosphor-icons/core/duotone/notepad-duotone.svg?raw'
import iUser from '@phosphor-icons/core/duotone/user-duotone.svg?raw'
import iPlus from '@phosphor-icons/core/bold/plus-bold.svg?raw'
import iCheck from '@phosphor-icons/core/bold/check-bold.svg?raw'
import titleRaw from './title_entry_text.txt?raw'
import { renderAuth } from './auth.js'
import { VERSION } from '../shared/version.js'
import './waiting.js'
import './host.js'
import './joined.js'
import './updates.js'
import { applyAccent, welcomeBanner, settings } from './home.js'
import { HocuspocusProvider } from '@hocuspocus/provider'
import { h, api, session, modal, fmtTime, ROLE_LABELS, PROJECT_TYPES, canEdit, canManage, fitInput, imageBlobUrl, shrinkImage, PHOTO_ICON } from './util.js'
import { spellButton } from './spellcheck.js'
import { kindMenu } from './kindmenu.js'
import { mountFullscreen } from './fullscreen.js'
import { mountTips } from './tips.js'
import { tooltip } from './tooltip.js'
import { yUndoPluginKey } from '@tiptap/y-tiptap'
import { KINDS, createScriptEditor, cursorPos, inkOn, currentKind, nextKind, setCurrentKind, scriptLines, toFountain, mergeExtensions } from './script.js'
import { parseScript, parseFdx, summarize } from './scriptparse.js'
import { pdfToText } from './pdftext.js'
import { PROJECT_FILES, parseProjectFile } from './importers.js'
import { toFdx, toDocx, toRtf, toTxt } from './exporters.js'
import { mountBoard, PALETTE, inkFor, popup } from './board.js'
import splashRaw from './splash.txt?raw'
import taglineRaw from './tagline.txt?raw'
import { mountBeats, BEAT_GUIDE } from './beats.js'
import { mountStoryboard } from './storyboard.js'
import { mountScratchpad } from './scratchpad.js'
import { mountCharacters, normName } from './characters.js'
import { mountShots } from './shotmarks.js'
import { SHOT_TYPES } from './storyboard.js'
import { createGraphBar } from './graph.js'
import { localDay } from './util.js'
import { modeMenu } from './modemenu.js'
import './mobile.css'
import './selectmenu.js'
import { toggleRevNotes, closeRevNotes } from './revnotes.js'
import { mountMobile } from './mobile.js'
import { mountTitlePage } from './titlepage.js'
import { mountComments } from './comments.js'
import { makeCommentBar } from './comments.js'
import { listSuggestions, resolveSuggestions } from './suggest.js'

// rolled once per page load
const SHARE_LABEL = Math.random() < 0.05 ? 'Multiplayer' : 'Share'

// the role tag on a home-page project card, from the viewer's permission on that project
const CARD_ROLES = { owner: 'Owner', coowner: 'Co-Owner', editor: 'Editor', reviewer: 'Reviewer' }

const app = document.getElementById('app')
let cleanup = null

function render(node) {
  if (cleanup) { try { cleanup() } catch {} cleanup = null }
  app.replaceChildren(node)
  applyScale()
}

// ---------------- routing ----------------
let routeSeq = 0
// arriving from another Scripe on the network: sign in here as the same person, and remember the way home
async function joinLan(hash) {
  history.replaceState(null, '', '#/lan')
  let d
  try { d = JSON.parse(decodeURIComponent(hash.slice(6))) } catch { return (location.hash = '#/') }
  if (/^http:\/\/127\.0\.0\.1:\d+$/.test(d.back)) sessionStorage.setItem('scripe_back', d.back)
  const next = d.project ? `#/p/${encodeURIComponent(d.project)}/script` : '#/'
  sessionStorage.setItem('scripe_next', next) // survives any detour before the project opens
  const now = session.token && await api('/me').catch(() => null)
  if (now?.user.email !== d.email) {
    try { session.save((await api('/lan-join', 'POST', d)).token, 'always') }
    catch (e) {
      if (location.hostname !== '127.0.0.1') { alert(e.message); return (location.href = sessionStorage.getItem('scripe_back') || '#/') }
      // this email already has its own password here
      sessionStorage.setItem('scripe_next', next)
      session.save(null)
      return (location.hash = '#/login')
    }
  }
  location.hash = next
}

// an invite link opened in a web browser: hand it to the Scripe app
function openInApp() {
  const link = location.href
  const app = `scripe://join?link=${encodeURIComponent(link)}`
  const note = h('p', {}, 'If nothing happens, copy the link and paste it into Scripe.')
  const open = h('button', { class: 'primary' }, 'Open in Scripe')
  open.onclick = () => (location.href = app)
  const copy = h('button', {}, 'Copy link')
  copy.onclick = () => navigator.clipboard.writeText(link).then(() => (copy.textContent = 'Copied'))
  render(h('div', { style: 'min-height:100vh;display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;text-align:center;padding:24px' },
    h('h1', {}, 'Join this project in Scripe'), open, copy, note))
  location.href = app
}

async function route() {
  routeSeq++
  const hash = location.hash || '#/'
  if (hash.startsWith('#join=') && !window.scripeDesktop) return openInApp()
  if (/^#\/(login|signup|forgot|reset|terms|privacy)\b/.test(hash)) return renderAuth(hash, render)
  if (hash.startsWith('#/lan/')) return joinLan(hash)
  if (!session.token) { location.hash = '#/login'; return }
  const m = hash.match(/^#\/p\/([^/]+)(?:\/(script|board|beats|shots|scratch|chars))?/)
  const want = sessionStorage.getItem('scripe_next')
  sessionStorage.removeItem('scripe_next')
  if (m) return renderProject(m[1], m[2] || 'script')
  if (want) return (location.hash = want)
  // a guest's own projects live on their own computer
  const back = sessionStorage.getItem('scripe_back')
  if (back) return location.replace(back)
  return renderDashboard()
}
window.addEventListener('hashchange', route)
route()

// ---------------- dashboard ----------------
async function renderDashboard() {
  const seq = routeSeq
  const list = h('div', { class: 'proj-grid' })
  const splashes = splashRaw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  const splash = splashes.length ? splashes[Math.floor(Math.random() * splashes.length)] : ''
  const taglines = taglineRaw.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  const tagline = taglines.length ? taglines[Math.floor(Math.random() * taglines.length)] : 'Your projects'
  const me = await api('/me').catch(() => null)
  if (!me || seq !== routeSeq) return
  applyAccent(me.user.accent)
  const banner = welcomeBanner(me.user)
  const prefs = settings(me.user)
  const firstCaps = (name) => name.replace(/(^|[\s-])(\p{L})/gu, (_, gap, letter) => gap + letter.toUpperCase())
  const titles = titleRaw.split('\n').map((l) => l.trim()).filter(Boolean)
  const newTitle = h('input', { placeholder: titles[Math.floor(Math.random() * titles.length)] || 'New project title', 'aria-label': 'New project title', maxLength: 128 })
  const newType = h('select', {}, ...PROJECT_TYPES.map((t) => h('option', { value: t }, t)))
  async function create() {
    const r = await api('/projects', 'POST', { title: newTitle.value, type: newType.value })
    location.hash = `#/p/${r.id}/script?new`
  }
  newTitle.addEventListener('keydown', (e) => e.key === 'Enter' && create())
  // trash button (next to Create project): lists deleted projects (owners and co-owners only) so they can be restored or erased for good
  const trashIcon = () => {
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '22'); svg.setAttribute('height', '22')
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor'); svg.setAttribute('stroke-width', '2')
    svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round')
    const path = document.createElementNS(ns, 'path')
    path.setAttribute('d', 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6')
    svg.append(path)
    return svg
  }
  async function openTrash() {
    const body = h('div', {})
    const m = modal([h('h2', {}, 'Trash'), body, h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Close'))])
    async function refresh() {
      body.replaceChildren(h('p', { class: 'muted' }, 'Loading…'))
      try {
        const { projects } = await api('/trash')
        if (!projects.length) { body.replaceChildren(h('p', { class: 'muted' }, 'The trash is empty.')); return }
        body.replaceChildren(...projects.map((t) => h('div', { class: 'row', style: { alignItems: 'center', padding: '8px 0' } },
          h('div', {}, h('strong', {}, t.title), h('div', { class: 'muted' }, `Deleted ${fmtTime(t.deleted)}${t.deleted_by_name ? ' by ' + t.deleted_by_name : ''}`)),
          h('span', { class: 'spacer' }),
          h('button', { onclick: async () => { try { await api(`/trash/${t.id}/restore`, 'POST'); await refresh(); loadProjects() } catch (e) { alert(e.message) } } }, 'Restore'),
          h('button', { class: 'danger-solid', onclick: async () => {
            if (!confirm(`Permanently delete "${t.title}"? This cannot be undone.`)) return
            try { await api(`/trash/${t.id}`, 'DELETE'); refresh() } catch (e) { alert(e.message) }
          } }, 'Delete forever'))))
      } catch (e) { body.replaceChildren(h('p', { class: 'err' }, e.message)) }
    }
    refresh()
  }
  const trashBtn = h('button', { class: 'trashbtn', title: 'Trash', 'aria-label': 'Trash', onclick: openTrash }, trashIcon())

  // ----- sort drop-down: remembered in this browser. "owned by me" / "not owned by me" moves that group to the front, it hides nothing -----
  const SORTS = {
    opened: ['Recently opened by me', (a, b) => (b.opened || b.created) - (a.opened || a.created)],
    edited: ['Recently edited', (a, b) => b.updated - a.updated],
    newest: ['Newest', (a, b) => b.created - a.created],
    starred: ['Starred', (a, b) => !!b.starred - !!a.starred || b.updated - a.updated],
    alpha: ['Alphabetical', (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true })],
  }
  const order = { by: 'opened', first: null }      // first: 'mine', 'others' or null
  try { Object.assign(order, JSON.parse(localStorage.getItem('scripe_sort2'))) } catch {}
  if (!SORTS[order.by]) order.by = 'opened'
  let cards = []
  const arrange = () => {
    const front = (p) => !!order.first && ['owner', 'coowner'].includes(p.role) === (order.first === 'mine')
    const want = [...cards].sort((a, b) => front(b.p) - front(a.p) || SORTS[order.by][1](a.p, b.p)).map((c) => c.card)
    // only move cards when the order is wrong, so a background refresh never disturbs the page
    const own = new Set(want), now = [...list.children].filter((c) => own.has(c))
    if (want.some((c, i) => c !== now[i])) list.append(...want)
  }
  const sortBtn = h('button', { class: 'sortbtn', 'aria-haspopup': 'true', onclick: openSort })
  const paintSort = () => { sortBtn.textContent = `Sort by: ${SORTS[order.by][0]} \u25BE` }
  paintSort()
  const saveSort = () => {
    try { localStorage.setItem('scripe_sort2', JSON.stringify(order)) } catch {}
    paintSort(); arrange()
  }
  function openSort() {
    const boxes = [['mine', 'Owned by me'], ['others', 'Not owned by me']].map(([key, label]) => {
      const box = h('input', { type: 'checkbox', checked: order.first === key })
      box.onchange = () => {
        order.first = box.checked ? key : null
        boxes.forEach((b) => { if (b.box !== box) b.box.checked = false }) // only one of the two at a time
        saveSort()
      }
      return { box, el: h('label', {}, box, label) }
    })
    const items = Object.entries(SORTS).map(([key, [label]]) => h('div', { class: 'menu-item' + (key === order.by ? ' on' : ''), onclick: (e) => {
      order.by = key
      items.forEach((n) => n.classList.toggle('on', n === e.currentTarget))
      saveSort()
    } }, label))
    popup(sortBtn, h('div', { class: 'menu sort-menu' },
      h('div', { class: 'sort-own' }, h('div', { class: 'menu-label' }, 'Show first'), ...boxes.map((b) => b.el)),
      h('div', {}, h('div', { class: 'menu-label' }, 'Sort by'), ...items)))
  }
  // a huge "Scripe." across the bottom of the page, sized so it runs the full width of the screen
  const streakEl = h('div', { class: 'streak' })
  api('/streak?today=' + localDay()).then(({ streak, away }) => {
    const text = streak === 1 ? ' You wrote on one whole day!' : ` You've written for ${streak} consecutive days!`
    streakEl.replaceChildren(streak ? h('span', {}, h('strong', {}, `${streak} Day Streak!`), text) : h('span', {}, 'Start writing to start a streak'))
    if (away > 7) streakEl.append(h('span', {}, ` It’s been ${away} days since you last logged on.`))
  }).catch(() => {})
  const mark = h('div', { class: 'watermark', 'aria-hidden': 'true' }, h('span', {}, 'Scripe.'), h('div', { class: 'wm-splash' }, ...splash.split(/\*([^*]+)\*/).map((t, i) => (i % 2 ? h('em', {}, t) : t))))
  const fitMark = () => {
    mark.style.fontSize = '100px'
    const w = mark.firstChild.getBoundingClientRect().width
    if (w) mark.style.fontSize = (100 * document.documentElement.clientWidth / w) + 'px'
    // a long splash line would run off the left edge: shrink just that line until it fits
    const line = mark.lastChild
    line.style.fontSize = ''
    const room = document.documentElement.clientWidth * .96 - 8, len = line.getBoundingClientRect().width
    if (len > room) line.style.fontSize = (parseFloat(getComputedStyle(line).fontSize) * room / len) + 'px'
  }
  banner.el.querySelector('h1').after(streakEl)
  // no scrolling while there are no projects: tighten the layout to fit, and only if it still can't fit, allow scrolling so nothing is unreachable
  let empty = false
  const fitPage = () => {
    const wrap = list.parentElement
    if (!wrap) return
    wrap.classList.remove('tight', 'no-scroll')
    if (!empty) return
    wrap.scrollTop = 0
    if (wrap.scrollHeight > wrap.clientHeight) wrap.classList.add('tight')
    if (wrap.scrollHeight <= wrap.clientHeight) wrap.classList.add('no-scroll')
  }
  window.addEventListener('resize', fitPage)
  render(h('div', { class: 'dash' },
    h('div', { class: 'app-ver' }, 'ver ' + VERSION),
    h('div', { class: 'topbar' },
      h('strong', {}, 'Scripe'), h('span', { class: 'spacer' }),
      window.scripeBell(),
      h('span', { class: 'muted' }, me.user.name + ' · ' + me.user.email),
      h('button', { class: 'signout', onclick: async () => { await api('/logout', 'POST').catch(() => {}); session.token = null; applyAccent(null); location.hash = '#/login' } }, 'Sign out'),
      prefs.els[1]), // the settings gear
    h('div', { class: 'wrap wide' },
      banner.el,
      h('h2', {}, ...tagline.replace('The catalyst: A writer', () => 'The catalyst: ' + firstCaps(me.user.name)).split(/\*([^*]+)\*/).map((t, i) => (i % 2 ? h('em', {}, t) : t))),
      h('div', { class: 'row new-proj' }, newTitle, newType, h('button', { class: 'primary', onclick: create }, 'Create project'), trashBtn, sortBtn),
      list),
    mark, prefs.els[0]))
  // ready to type a title as soon as the home page is up
  requestAnimationFrame(() => { window.focus(); newTitle.focus({ preventScroll: true }) })
  window.addEventListener('resize', fitMark)
  // the settings sidebar starts under the header, whatever height the header is at this window size
  const dash = list.closest('.dash'), head = dash.querySelector('.topbar')
  const headSize = new ResizeObserver(() => dash.style.setProperty('--dash-top', head.offsetHeight + 'px'))
  headSize.observe(head)
  cleanup = () => { headSize.disconnect(); window.removeEventListener('resize', fitMark); window.removeEventListener('resize', fitPage); prefs.dispose() }
  requestAnimationFrame(fitMark)
  document.fonts?.ready.then(fitMark)
  loadProjects()
  // ----- quick delete: hold Shift and point at a project that isn't starred -----
  let delToast = null
  const closeToast = () => { delToast?.remove(); delToast = null }
  function confirmToast(message, action, run) {
    closeToast()
    const yes = h('button', { class: 'danger-solid', onclick: async () => {
      yes.disabled = true
      try { await run(); closeToast(); loadProjects() } catch (e) { closeToast(); alert(e.message) }
    } }, action)
    delToast = h('div', { class: 'del-toast', role: 'alertdialog', 'aria-label': 'Confirm ' + action.toLowerCase() },
      h('span', {}, message), yes, h('button', { onclick: closeToast }, 'Cancel'))
    list.closest('.dash').append(delToast)
  }
  const confirmDelete = (p) => confirmToast(`Are you sure you want to delete \u201c${p.title}\u201d?`, 'Delete',
    () => api('/projects/' + p.id, 'DELETE'))
  const confirmLeave = (p) => confirmToast(`Remove \u201c${p.title}\u201d? You will be removed as a collaborator and will no longer have access to it.`, 'Remove',
    () => api(`/projects/${p.id}/members`, 'DELETE', { email: me.user.email }))
  // a notice that goes away by itself
  function notice(message) {
    closeToast()
    const mine = delToast = h('div', { class: 'del-toast', role: 'status' }, h('span', {}, message))
    list.closest('.dash').append(mine)
    setTimeout(() => { if (delToast === mine) closeToast() }, 30000)
  }
  // ----- the three dots on a card -----
  const menuIcon = (d) => { const s = h('span', { class: 'pmenu-ico', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`; return s }
  function openCardMenu(anchor, p) {
    let close = () => {}
    const item = (icon, label, run) => h('button', { class: 'menu-item', role: 'menuitem', onclick: () => { close(); run() } }, menuIcon(icon), label)
    const own = p.role === 'owner'
    close = popup(anchor, h('div', { class: 'menu pcard-menu', role: 'menu' },
      item('M4 7h16M9 7V4h6v3M6 7v13h12V7M10 11v5M14 11v5', own ? 'Delete' : 'Remove', () => (own ? confirmDelete(p) : confirmLeave(p))),
      canManage(p.role) ? item('M4 20h4L19 9l-4-4L4 16zM13 7l4 4', 'Rename', () => anchor.closest('.pcard').querySelector('.pcard-title')?.dispatchEvent(new Event('rename'))) : null,
      item('M18 14v5H5V6h5M14 4h6v6M20 4l-9 9', 'Open in new tab', () => window.open(`#/p/${p.id}/script`, '_blank', 'noopener'))))
  }
  const shift = (e) => list.closest('.dash')?.classList.toggle('shift', !!e.shiftKey)
  const onKey = (e) => { shift(e); if (e.key === 'Escape') closeToast() }
  const noShift = () => shift({})
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', shift); window.addEventListener('blur', noShift)
  list.addEventListener('mousemove', shift) // also catches Shift pressed while another window had the keyboard
  const beforeDelete = cleanup
  cleanup = () => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', shift); window.removeEventListener('blur', noShift); beforeDelete() }

  // a click on the title opens the project like the rest of the card; Rename is in the card's menu
  function titleSpan(p) {
    const span = h('span', { class: 'pcard-title' }, p.title)
    span.addEventListener('rename', () => {
      if (!canManage(p.role)) return notice('Renaming disabled; insufficient permissions')
      const input = h('input', { class: 'pcard-rename', value: p.title, maxLength: 128, spellcheck: false, 'aria-label': 'Project title' })
      let done = false
      const finish = async (keep) => {
        if (done) return
        done = true
        const title = input.value.trim()
        input.replaceWith(span)
        if (!keep || !title || title === p.title) return
        const before = p.title
        p.title = span.textContent = title
        try { await api('/projects/' + p.id, 'PATCH', { title }); arrange() } catch (err) { p.title = span.textContent = before; alert(err.message) }
      }
      input.addEventListener('click', (ev) => ev.stopPropagation())
      input.addEventListener('dblclick', (ev) => ev.stopPropagation())
      input.addEventListener('keydown', (ev) => {
        if (ev.isComposing || (ev.key !== 'Enter' && ev.key !== 'Escape')) return
        ev.preventDefault()
        finish(ev.key === 'Enter')
      })
      input.addEventListener('blur', () => finish(true))
      span.replaceWith(input)
      input.focus()
      input.select()
    })
    return span
  }

  async function openLan(p) {
    try {
      const who = await api('/lan-ticket', 'POST', { host: p.url })
      location.href = `${p.url}/#/lan/${encodeURIComponent(JSON.stringify({ ...who, project: p.id, back: location.origin }))}`
    } catch (e) { alert(e.message) }
  }

  async function showLan() {
    const found = me.user.email === 'offline@scripe.local' ? [] : await window.scripeDesktop?.lanList?.().catch(() => [])
    if (!list.isConnected || !found) return
    list.querySelectorAll('[data-lan]').forEach((c) => c.remove())
    list.append(...found.map((p) => h('div', { class: 'pcard', 'data-lan': '1', onclick: () => openLan(p), style: p.color ? { background: p.color, color: inkFor(p.color) } : {} },
      h('div', { class: 'pcard-head' }, h('span', { class: 'pcard-title' }, p.title), h('span', { class: 'pcard-type' }, p.type)),
      h('div', { class: 'pcard-who' }, h('span', { class: 'pcard-owner' }, p.owner), h('span', { class: 'pcard-role' }, 'LAN'), CARD_ROLES[p.role] ? h('span', { class: 'pcard-role' }, CARD_ROLES[p.role]) : null),
      p.people > 1 ? h('div', { class: 'pcard-pages' }, `${p.people} people`) : null,
      h('div', { class: 'pcard-foot' }, `${p.pages || 1} ${(p.pages || 1) === 1 ? 'page' : 'pages'}${p.updated ? ' \u00b7 edited ' + fmtTime(p.updated) : ''}`))))
    list.querySelectorAll('[data-lan]').forEach((c, i) => {
      const p = found[i]
      c.classList.toggle('colored', !!p.color)
      if (!p.cover) return
      c.classList.add('photo')
      c.prepend(h('div', { class: 'pcard-photo', style: { backgroundImage: `url("${p.url}/api/lan-cover/${encodeURIComponent(p.id)}/${p.cover}")` } }))
    })
  }
  if (window.scripeDesktop && location.hostname === '127.0.0.1') {
    const timer = setInterval(() => (list.isConnected ? showLan() : clearInterval(timer)), 4000)
    setTimeout(showLan, 500)
  }

  // fetch the latest details and put the cards back in the chosen order
  async function refreshCards() {
    const r = await api('/projects').catch(() => null)
    if (!r || !list.isConnected) return
    for (const n of r.projects) cards.find((c) => c.p.id === n.id)?.sync(n)
    if (!list.querySelector('.pcard-rename')) arrange()
  }
  const refresh = setInterval(() => (list.isConnected ? refreshCards() : stopRefresh()), 4000)
  // coming back to this window, or back to the page, counts as a visit too
  const revisit = () => (list.isConnected ? document.visibilityState === 'visible' && refreshCards() : stopRefresh())
  const stopRefresh = () => {
    clearInterval(refresh)
    window.removeEventListener('focus', revisit); window.removeEventListener('pageshow', revisit); document.removeEventListener('visibilitychange', revisit)
  }
  window.addEventListener('focus', revisit); window.addEventListener('pageshow', revisit); document.addEventListener('visibilitychange', revisit)

  async function loadProjects() {
  list.replaceChildren()
  cards = []
  const { projects } = await api('/projects')
  banner.setCount(projects.length)
  empty = !projects.length
  requestAnimationFrame(fitPage)
  projects.forEach((p) => {
    const card = h('div', { class: 'pcard', onclick: () => (location.hash = `#/p/${p.id}/script`) },
      h('div', { class: 'pcard-head' }, titleSpan(p), h('span', { class: 'pcard-type' }, p.type || 'Feature')),
      h('div', { class: 'pcard-who' },
        h('span', { class: 'pcard-owner' }, p.owner_name || p.owner_email),
        CARD_ROLES[p.role] ? h('span', { class: 'pcard-role' }, CARD_ROLES[p.role]) : null),
      p.people > 1 ? h('div', { class: 'pcard-pages' }, `${p.people} people`) : null,
      h('div', { class: 'pcard-foot' }, `${p.pages || 1} ${(p.pages || 1) === 1 ? 'page' : 'pages'} \u00b7 edited ${fmtTime(p.updated)}`))
    const paint = () => {
      card.style.background = p.color || ''
      card.style.color = p.color ? inkFor(p.color) : ''
      card.classList.toggle('colored', !!p.color)
      paintTitle()
    }
    // white or dark title, whichever reads against what is behind it: the card colour, with any photo over it
    let shade = null
    const paintTitle = () => {
      const base = p.color || '#38383b'
      let rgb = [1, 3, 5].map((i) => parseInt(base.slice(i, i + 2), 16))
      if (shade && p.cover) rgb = rgb.map((v, i) => v * (1 - shade[3]) + shade[i] * shade[3])
      card.style.setProperty('--title-ink', rgb[0] * .299 + rgb[1] * .587 + rgb[2] * .114 > 145 ? '#1a1a1a' : '#fff')
    }
    const readPhoto = (url) => {
      const im = new Image()
      im.onload = () => {
        const c = document.createElement('canvas'); c.width = 24; c.height = 10
        const g = c.getContext('2d', { willReadFrequently: true })
        const s = Math.max(24 / im.width, 10 / im.height)
        g.drawImage(im, (24 - im.width * s) / 2, (10 - im.height * s) / 2, im.width * s, im.height * s)
        // the title's corner of the card; the photo is mostly faded out this far to the left
        const d = g.getImageData(0, 0, 14, 4).data, sum = [0, 0, 0]
        for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k]
        shade = [...sum.map((v) => v / (d.length / 4)), .3]
        paintTitle()
      }
      im.src = url
    }
    const sw = h('div', { class: 'pcard-sw swatch', title: 'Color this project' })
    sw.innerHTML = '<svg viewBox="1.2 2.2 21.6 18.6" fill="none" stroke="currentColor" stroke-width="1.38" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="pal" fill-rule="evenodd" d="M12 3C6.500 3 2 6.800 2 11.500S6.500 20 11.500 20c1.500 0 2.300-.9 2.300-2 0-1.300-1-1.600-1-2.700 0-1 .8-1.600 2-1.600h3c2.500 0 4.200-1.500 4.200-4C22 5.800 17.500 3 12 3z"/><circle cx="7" cy="12.5" r="1"/><circle cx="8.5" cy="8.3" r="1"/><circle cx="13" cy="7" r="1"/><circle cx="17.3" cy="9" r="1"/></svg>'
    sw.style.setProperty('--sw', p.color || 'transparent')
    sw.addEventListener('click', (e) => {
      e.stopPropagation()
      const pick = (hex) => { p.color = hex; paint(); sw.style.setProperty('--sw', hex || 'transparent'); close(); api(`/projects/${p.id}/color`, 'PATCH', { color: hex }).catch(() => {}) }
      const close = popup(sw, h('div', {},
        h('div', { class: 'swatches' }, ...PALETTE.map(([name, hex]) => {
          const on = p.color?.toLowerCase() === hex.toLowerCase()
          return h('div', { class: 'swatch pick', title: name, style: { background: hex, color: inkFor(hex), display: 'grid', placeItems: 'center', font: '700 16px/1 Inter, system-ui, sans-serif' }, onclick: () => pick(hex) }, on ? '✓' : '')
        }))))
    })
    const canStyle = canEdit(p.role)      // colour and photo belong to the project: everyone sees them, editors change them
    if (canStyle) card.append(sw)

    // optional photo: fully visible at the right edge, fading to nothing by 33% of the way across
    const photo = h('div', { class: 'pcard-photo' })
    card.prepend(photo)
    const showPhoto = () => {
      photo.style.backgroundImage = ''
      card.classList.toggle('photo', !!p.cover)
      shade = null; paintTitle()
      if (p.cover) { const cid = p.cover; imageBlobUrl(p.id, cid).then((u) => { if (p.cover === cid) { photo.style.backgroundImage = `url("${u}")`; readPhoto(u) } }).catch(() => {}) }
    }
    const choosePhoto = () => {
      const inp = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/webp,image/gif' })
      inp.onchange = async () => {
        const f = inp.files[0]
        if (!f) return
        try {
          const blob = await shrinkImage(f, 1100, 900 * 1024)
          const res = await fetch(`/api/projects/${p.id}/cover`, { method: 'POST', headers: { authorization: 'Bearer ' + session.token, 'content-type': blob.type || 'image/jpeg' }, body: blob })
          const data = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(data.error || 'Upload failed.')
          p.cover = data.id
          showPhoto()
        } catch (err) { alert(err.message) }
      }
      inp.click()
    }
    const imgBtn = h('div', { class: 'pcard-img', title: 'Add a photo to this project' })
    imgBtn.innerHTML = PHOTO_ICON
    imgBtn.addEventListener('click', (e) => {
      e.stopPropagation()
      if (!p.cover) return choosePhoto()
      const close = popup(imgBtn, h('div', { class: 'menu' },
        h('div', { class: 'menu-item', onclick: () => { close(); choosePhoto() } }, 'Change photo'),
        h('div', { class: 'menu-item', onclick: () => { close(); p.cover = null; showPhoto(); api(`/projects/${p.id}/cover`, 'DELETE').catch(() => {}) } }, 'Remove photo')))
    })
    if (canStyle) card.append(imgBtn)
    const star = h('button', { class: 'pcard-star', title: 'Star this project', onclick: (e) => {
      e.stopPropagation()
      p.starred = p.starred ? 0 : 1; paintStar(); arrange()
      api(`/projects/${p.id}/star`, 'PATCH', { starred: p.starred }).catch((err) => { p.starred = p.starred ? 0 : 1; paintStar(); arrange(); alert(err.message) })
    } })
    const paintStar = () => { star.innerHTML = `<svg viewBox="2.56 2.11 18.88 18.88" overflow="visible" width="1.70625rem" height="1.70625rem" fill="${p.starred ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="0.08625rem" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z"/></svg>`; star.setAttribute('aria-pressed', String(!!p.starred)); card.classList.toggle('starred', !!p.starred) }
    paintStar()
    card.append(star)
    if (canManage(p.role)) {      // only owners and co-owners can delete
      const del = h('button', { class: 'pcard-del', title: 'Delete this project', 'aria-label': 'Delete ' + p.title, onclick: (e) => { e.stopPropagation(); confirmDelete(p) } }, trashIcon())
      card.append(del)
    }
    const dots = h('button', { class: 'pcard-more', title: 'More options', 'aria-label': 'More options for ' + p.title, 'aria-haspopup': 'menu', onclick: (e) => { e.stopPropagation(); openCardMenu(dots, p) } })
    dots.innerHTML = '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>'
    card.append(dots)
    showPhoto()
    paint()
    // pick up a colour or photo someone else has changed
    const sync = (n) => {
      p.opened = n.opened; p.updated = n.updated; p.starred = n.starred; p.title = n.title; p.role = n.role
      const title = card.querySelector('.pcard-title')
      if (title) title.textContent = n.title
      card.querySelector('.pcard-foot').textContent = `${n.pages || 1} ${(n.pages || 1) === 1 ? 'page' : 'pages'} \u00b7 edited ${fmtTime(n.updated)}`
      paintStar()
      if (n.color !== p.color) { p.color = n.color; paint(); sw.style.setProperty('--sw', p.color || 'transparent') }
      if (n.cover !== p.cover) { p.cover = n.cover; showPhoto() }
    }
    cards.push({ p, card, sync })
  })
  arrange()
  }
}

// ---------------- project view ----------------
async function renderProject(id, tab) {
  const seq = routeSeq
  let info
  try { info = await api('/projects/' + id) } catch (e) {
    return render(h('div', { class: 'wrap' }, h('p', {}, e.message), h('a', { href: '#/' }, 'Back to projects')))
  }
  if (seq !== routeSeq) return      // a newer navigation superseded this one while it loaded: never draw (or connect) twice
  const { project, role, me } = info
  const editable = canEdit(role)
  const reviewer = role === 'reviewer'          // reviewers type in Suggesting mode only
  let members = info.members
  let charsApi, boardApi, shotsApi, scratchApi, editor, commentsApi, titlePage, toolRO, poll = null
  let isNew = location.hash.endsWith('?new')

  const provider = new HocuspocusProvider({
    url: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/collab`,
    name: id,
    token: session.token,
    onAuthenticationFailed: () => status.textContent = 'No access',
    // the server turned down a reviewer's change (server/reviewers.js), so this copy no longer matches the project
    onStateless: ({ payload }) => {
      if (payload !== 'refused') return
      let last = 0
      try { last = Number(sessionStorage.getItem('scripe_refused')) || 0; sessionStorage.setItem('scripe_refused', Date.now()) } catch {}
      alert('Reviewers can only suggest changes. The last change was not saved.')
      if (Date.now() - last > 60000) location.reload() // never over and over
    },
  })
  const ydoc = provider.document
  window.dispatchEvent(new CustomEvent('scripe-project', { detail: { ydoc, me, role, id, provider } }))

  const status = h('span', { class: 'status off' }, 'Connecting…')
  const presence = h('div', { class: 'presence' })
  // LAN guests: say plainly when the host has gone, because typing still appears to work
  const guest = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|[a-z0-9-]+\.trycloudflare\.com$)/.test(location.hostname)
  let wasLive = false, lost = null
  const hostToast = (s) => {
    if (s === 'connected') {
      wasLive = true
      if (!lost) return
      const el = lost
      lost = null
      el.textContent = 'Reconnected to the host.'
      setTimeout(() => el.remove(), 3000)
    } else if (s === 'disconnected' && guest && wasLive && !lost && status.isConnected) {
      lost = h('div', { class: 'host-lost', role: 'alert' }, 'Host disconnected. New changes are not saved yet: keep this window open until it reconnects.')
      document.body.append(lost)
    }
  }
  window.addEventListener('hashchange', () => { if (!status.isConnected) lost?.remove() })
  // "Live" shows only while others can be here; "Offline" always shows
  let shared = false
  const showLive = () => { status.style.display = status.classList.contains('live') && !shared ? 'none' : '' }
  new MutationObserver(showLive).observe(status, { attributes: true, attributeFilter: ['class'] })
  const askLive = () => api(`/projects/${id}/live`).then((r) => { shared = r.live; showLive() }, () => {})
  askLive()
  const liveTimer = setInterval(() => (status.isConnected ? askLive() : clearInterval(liveTimer)), 3000)
  provider.on('status', ({ status: s }) => {
    hostToast(s)
    status.className = 'status ' + (s === 'connected' ? 'live' : 'off')
    status.textContent = s === 'connected' ? 'Live' : 'Offline'
  })
  // one button per person, kept between repaints: rebuilding them on every cursor move would swallow clicks
  const faces = new Map()
  let tip = null, tipFor = null
  const hideTip = () => { tip?.remove(); tip = tipFor = null }
  const moveTip = (e) => {
    if (!tip) return
    tip.style.left = Math.max(4, Math.min(e.clientX + 12, window.innerWidth - tip.offsetWidth - 8)) + 'px'
    tip.style.top = e.clientY + 18 + 'px'
  }
  function face(key) {
    const el = h('button', { type: 'button', class: 'avatar', onclick: () => { if (!el.__self) jumpTo(el.__client) } })
    const show = (e) => {
      if (e.pointerType === 'touch') return
      hideTip()
      tipFor = el
      tip = h('div', { class: 'who-tip', role: 'tooltip' }, el.__self && document.body.dataset.hosting ? h('div', {}, 'Host') : null, h('div', {}, el.__name), el.__self ? null : h('div', { class: 'who-jump' }, 'Jump to'))
      document.body.append(tip)
      moveTip(e)
    }
    el.addEventListener('pointerenter', show)
    el.addEventListener('pointermove', moveTip)
    el.addEventListener('pointerleave', hideTip)
    faces.set(key, el)
    return el
  }
  function paintPresence() {
    const self = provider.awareness.clientID
    const people = new Map()
    provider.awareness.getStates().forEach((st, client) => {
      const u = st.user
      if (!u || (client !== self && u.email === me.email)) return
      const key = u.email || u.name
      const had = people.get(key)
      // someone with the project open twice: follow whichever window they used last
      if (!had || (st.at?.t || 0) > (had.st.at?.t || 0)) people.set(key, { st, client })
    })
    const list = [...people].map(([key, { st, client }]) => {
      const el = faces.get(key) || face(key)
      el.__client = client
      el.__self = client === self
      el.classList.toggle('me', el.__self)
      el.disabled = el.__self
      el.__name = st.user.name || '?'
      el.setAttribute('aria-label', el.__self ? el.__name : `Jump to ${el.__name}`)
      el.style.background = st.user.color
      el.style.color = inkOn(st.user.color)
      el.textContent = el.__name[0].toUpperCase()
      return el
    })
    for (const [key, el] of faces) if (!people.has(key)) { if (el === tipFor) hideTip(); faces.delete(key) }
    if (list.length !== presence.children.length || list.some((el, i) => presence.children[i] !== el)) presence.replaceChildren(...list)
  }
  window.addEventListener('hashchange', hideTip)
  function jumpTo(client) {
    const st = provider.awareness.getStates().get(client)
    if (!st) return
    const tabName = panels[st.tab] ? st.tab : 'script'
    showTab(tabName)
    // after the tab has been shown and its pages measured
    const go = () => {
      if (tabName === 'script') return scrollToCursor(st)
      const box = st.box || st.lastBox
      const el = box && findBox(box)
      if (!el) return
      el.scrollIntoView({ block: 'center', inline: 'center' })
      // pan any container that still has it off centre (the board)
      for (let p = el.parentElement; p; p = p.parentElement) {
        if (p.scrollWidth <= p.clientWidth && p.scrollHeight <= p.clientHeight) continue
        const a = el.getBoundingClientRect(), b = p.getBoundingClientRect()
        p.scrollLeft += a.left + a.width / 2 - b.left - b.width / 2
        p.scrollTop += a.top + a.height / 2 - b.top - b.height / 2
      }
    }
    setTimeout(go, 80); setTimeout(go, 450)
  }
  function scrollToCursor(st) {
    const pos = st.own ? editor.state.selection.head : cursorPos(editor, st.at || st.cursor)
    if (pos == null) return goToPage(1)
    const top = editor.view.coordsAtPos(pos).top - scrollEl.getBoundingClientRect().top - scrollEl.clientHeight / 2
    scrollEl.scrollBy({ top, behavior: 'smooth' })
  }
  provider.awareness.on('change', paintPresence)

  const titleInput = h('input', { class: 'title', value: project.title, readOnly: !canManage(role), maxLength: 128, spellcheck: false })
  const refitTitle = fitInput(titleInput, { min: 120 })
  titleInput.addEventListener('change', () => api('/projects/' + id, 'PATCH', { title: titleInput.value }).catch((e) => alert(e.message)))
  // a title entered on the title page names the project (only people who can rename it; blank titles are ignored)
  // only while the project still has its default name
  const titleFromPage = (text) => {
    const name = text.trim().replace(/\s+/g, ' ').slice(0, 128)
    if (!name || !canManage(role) || titleInput.value !== 'Untitled project') return
    titleInput.value = name
    refitTitle()
    api('/projects/' + id, 'PATCH', { title: name }).catch((e) => alert(e.message))
  }

  const panels = { script: h('div'), board: h('div', { style: { display: 'none' } }), beats: h('div', { style: { display: 'none' } }), shots: h('div', { style: { display: 'none' } }), scratch: h('div', { style: { display: 'none' } }), chars: h('div', { style: { display: 'none' } }) }
  for (const [k, el] of Object.entries(panels)) el.dataset.cur = k
  titleInput.dataset.cur = 'ptitle'
  const tabBtns = {}
  const tabs = h('div', { class: 'tabs' })
  const labels = { script: 'Screenplay', chars: 'Characters', beats: 'Beat Sheet', board: 'Sticky Notes', scratch: 'Scratchpad', shots: 'Storyboard' }
  const catSvg = '<svg data-icon="cat" viewBox="0 0 24 24" width="1.625rem" height="1.625rem" fill="none" stroke="currentColor" stroke-width="0.10625rem" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.2l3.6 3c1-.3 2.2-.5 3.4-.5s2.4.2 3.4.5l3.6-3c.7 2 .9 3.9.5 5.6.5 1 .8 2 .8 3.1 0 4-3.7 7-8.3 7s-8.3-3-8.3-7c0-1.1.3-2.1.8-3.1C4.1 8.1 4.3 6.200 5 4.200z"/><circle cx="9" cy="12" r=".6" fill="currentColor"/><circle cx="15" cy="12" r=".6" fill="currentColor"/><path d="M11 14.500h2l-1 1.100z"/><path d="M3 14.500l3.500.700M3.200 17l3.300-.8M21 14.500l-3.500.700M20.800 17l-3.300-.8"/></svg>'
  // the note icon's own shading only covers its folded corner: shade the whole sheet like the other tabs
  const noteIcon = iNote.replace(/<[^>]*opacity[^>]*>/, '<path d="M40 40H216V160L160 216H40Z" opacity="0.2"/>')
  const icons = { board: noteIcon, shots: iImage, script: iScript, scratch: iPad, chars: iUser, beats: catSvg }
  const logo = h('a', { class: 'tab-logo', href: '#/', title: 'Back to projects' })
  logo.innerHTML = '<svg viewBox="0 0 24 24" width="1.625rem" height="1.625rem" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="transform:scale(.95)"><path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1Z"/></svg>'
  logo.setAttribute('aria-label', 'Back to projects')
  // keep "Scripe." centred over the page rather than the window: checked every frame, written only when it moves
  let frame, brand, page, shown
  const centre = () => {
    frame = requestAnimationFrame(centre)
    if (!brand?.isConnected) { brand = document.querySelector('.proj-root .top-brand'); shown = null }
    if (!brand) return
    if (!page?.isConnected || !page.offsetWidth) page = [...document.querySelectorAll('.paper-col, .sb-area')].find((el) => el.offsetWidth)
    const r = page?.getBoundingClientRect()
    const x = r ? `${r.left + r.width / 2}px` : ''
    if (x !== shown) brand.style.left = shown = x
  }
  frame = requestAnimationFrame(centre)
  const stopCentre = (ev) => {
    if (location.hash.startsWith('#/p/' + id)) return
    cancelAnimationFrame(frame)
    window.removeEventListener('hashchange', stopCentre)
  }
  window.addEventListener('hashchange', stopCentre)
  tabs.append(logo)
  Object.keys(labels).forEach((k) => {
    const icon = h('span', { class: 'tab-ico', 'aria-hidden': 'true' })
    icon.innerHTML = icons[k]
    tabBtns[k] = h('button', { class: 'tab', onclick: () => showTab(k) }, icon, h('span', {}, labels[k]))
    tabs.append(tabBtns[k])
  })
  function showTab(k) {
    provider.awareness.setLocalStateField('tab', k)
    history.replaceState(null, '', `#/p/${id}/${k}`)
    for (const key of Object.keys(panels)) {
      panels[key].style.display = key === k ? '' : 'none'
      tabBtns[key].classList.toggle('active', key === k)
    }
    window.dispatchEvent(new Event('scripe-tab'))
    revbar.classList.toggle('show', k === 'script')
    panels.script.classList.toggle('has-rev', k === 'script')
    if (k === 'board') boardApi?.onShow()
    if (k === 'shots') shotsApi?.onShow()
    if (k === 'scratch') scratchApi?.onShow()
    if (k === 'script') requestAnimationFrame(() => {
      titlePage?.refit()
      editor?.view.dom.dispatchEvent(new Event('scripe-remeasure'))
      commentsApi?.layout()
    })
  }

  const revList = h('div')
  const saveBtn = h('button', { class: 'savebtn primary', title: 'Save version', 'aria-label': 'Save version', disabled: !editable, onclick: saveVersion, onmousedown: (e) => e.preventDefault() })
  saveBtn.innerHTML = iPlus
  const revbar = h('div', { class: 'revbar' }, h('h4', {}, 'Revisions'), saveBtn, revList)
  async function loadRevs() {
    try {
      const { versions } = await api(`/projects/${id}/versions?kind=manual`)
      closeRevNotes()
      revList.replaceChildren(...(versions.length ? versions.map((v) => h('div', { class: 'rev' },
        notesButton(v),
        h('div', { class: 'rev-t', title: editable ? 'Double-click to rename' : undefined, ondblclick: editable ? (e) => renameRev(e.currentTarget, v) : undefined }, v.label),
        h('div', { class: 'rev-m' }, fmtTime(v.created) + (v.author_name ? ' · ' + v.author_name : '')),
        h('div', { class: 'rev-a' }, h('button', { onclick: () => previewVersion(v) }, 'Preview'),
          editable ? h('button', { onclick: async (e) => { if (!confirm(`Restore \"${v.label}\"? Your current script is backed up first. The current version can be restored at any time from the History tab.`)) return; e.currentTarget.disabled = true; try { await api(`/projects/${id}/versions/${v.id}/restore`, 'POST'); setTimeout(() => location.reload(), 400) } catch (err) { alert(err.message) } } }, 'Restore') : null,
          canManage(role) ? h('button', { class: 'rev-x', title: 'Delete revision', 'aria-label': 'Delete ' + v.label, onclick: () => window.scripeAskDelete(v.label, async () => { try { await api(`/projects/${id}/versions/${v.id}`, 'DELETE'); loadRevs() } catch (e) { alert(e.message) } }) }, '✕') : null))) : [h('div', { class: 'muted' }, 'No saved revisions yet.')]))
    } catch {}
  }
  loadRevs()
  function notesButton(v) {
    const button = h('button', { class: 'rev-note ghost' + (v.notes ? ' has' : ''), title: 'Notes', 'aria-label': 'Notes for ' + v.label,
      onclick: () => toggleRevNotes(button.parentElement, button, v, { editable,
        save: (notes) => api(`/projects/${id}/versions/${v.id}`, 'PATCH', { notes }).catch((e) => alert(e.message)) }) })
    button.innerHTML = noteIcon
    return button
  }
  // a text box in the sidebar: Enter keeps the name, Escape drops it, clicking away does `onBlur`
  function revInput(value, onDone, onBlur) {
    let finished = false
    const finish = (keep) => { if (finished) return; finished = true; onDone(keep ? input.value.trim() : null, input) }
    const input = h('input', { class: 'rev-input', value, maxLength: 120, 'aria-label': 'Revision name' })
    input.addEventListener('keydown', (e) => {
      if (e.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
      e.preventDefault()
      e.stopPropagation()
      finish(e.key === 'Enter')
    })
    input.addEventListener('blur', () => finish(onBlur === 'keep'))
    return input
  }
  function renameRev(title, v) {
    const input = revInput(v.label, async (label, el) => {
      if (label && label !== v.label) {
        try { await api(`/projects/${id}/versions/${v.id}`, 'PATCH', { label }); v.label = title.textContent = label } catch (e) { alert(e.message) }
      }
      el.replaceWith(title)
    }, 'keep')
    title.replaceWith(input)
    input.focus()
    input.select()
  }
  const typeSel = h('select', { class: 'ptype', disabled: !canManage(role), title: 'Project type' }, ...PROJECT_TYPES.map((t) => h('option', { value: t, selected: t === (project.type || 'Feature') }, t)))
  typeSel.addEventListener('change', () => api('/projects/' + id, 'PATCH', { type: typeSel.value }).catch((e) => alert(e.message)))
  const shareBtn = h('button', { class: 'primary', onclick: () => openShare() }, SHARE_LABEL)
  const exportBtn = h('button', { onclick: () => openExport() }, 'Export')
  const histBtn = h('button', { onclick: () => openHistory() }, 'History')
  render(h('div', { class: 'proj-root' },
    tabs,
    h('div', { class: 'topbar' },
      titleInput, typeSel, h('strong', { class: 'top-brand' }, 'Scripe.'),
      h('span', { class: 'badge' }, ROLE_LABELS[role]), h('span', { class: 'spacer' }),
      uiScale(), status, presence, histBtn, shareBtn, exportBtn),
    h('div', { class: 'panels' }, panels.script, panels.board, panels.beats, panels.shots, panels.scratch, panels.chars, revbar)))
  let lastTop = 0
  const setTopH = () => { const v = topbarEl.offsetHeight; if (!v || v === lastTop) return; lastTop = v; document.documentElement.style.setProperty('--topbar-h', v + 'px') }
  const topbarEl = tabs.nextElementSibling
  const topRO = new ResizeObserver(setTopH); topRO.observe(topbarEl); setTopH()
  const stopBoxes = boxCursors(provider)
  cleanup = () => { stopBoxes(); topRO.disconnect(); toolRO?.disconnect(); shotsApi?.destroy(); scratchApi?.destroy(); provider.destroy(); clearInterval(poll); commentsApi?.destroy() }

  // ----- script tab -----
  const HK_MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? 'Cmd' : 'Ctrl'
  const pageInfo = h('span', { class: 'muted pageinfo' })
  const toolbar = h('div', { class: 'script-toolbar script-tb' })
  // the script toolbar is fixed under the top bar (not sticky); its height is published so the page can leave room for it
  let lastTool = 0
  toolRO = new ResizeObserver(() => { const v = toolbar.offsetHeight; if (!v || v === lastTool) return; lastTool = v; document.documentElement.style.setProperty('--toolbar-h', v + 'px') })
  toolRO.observe(toolbar)
  const kindSel = kindMenu({ kinds: KINDS, disabled: !editable, onPick: (k) => setCurrentKind(editor, k),
    shortcut: (i) => (i > 9 ? '' : HK_MOD === 'Ctrl' ? `Ctrl+${(i + 1) % 10}` : `⌘${(i + 1) % 10}`) })
  toolbar.append(kindSel.bar, kindSel.button)

  const suggestCtx = { on: reviewer, author: me.name, canResolve: editable }
  const modeBtn = modeMenu({ mode: reviewer ? 'suggest' : 'edit', disabled: reviewer || !editable,
    onChange: (mode) => { suggestCtx.on = mode === 'suggest'; editor.commands.focus(null, { scrollIntoView: false }) } }) // switching modes must not move the page
  const acceptAll = h('button', { disabled: true, onclick: () => resolveSuggestions(editor.view, listSuggestions(editor.state.doc).map((x) => x.id), true) }, 'Accept all')
  const rejectAll = h('button', { disabled: true, onclick: () => resolveSuggestions(editor.view, listSuggestions(editor.state.doc).map((x) => x.id), false) }, 'Reject all')
  const commentsBtn = h('button', { disabled: true }, 'Comments')
  const moreBtn = h('button', { class: 'morebtn', title: 'More options', 'aria-label': 'More options', onclick: () => openMore() })
  moreBtn.innerHTML = '<svg viewBox="0 0 24 24" width="1.25rem" height="1.25rem" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>'
  // past a divider so it doesn't read as part of the typing controls; page 1 is the first sheet after the title page
  const topBtn = h('button', { class: 'topjump', title: 'Scroll to page 1', onclick: () => goToPage(1) }, 'Jump to top')
  toolbar.append(h('span', { class: 'tb-sep', 'aria-hidden': 'true' }), topBtn, spellButton(), findButton(), h('span', { class: 'spacer' }), modeBtn, acceptAll, rejectAll, commentsBtn, moreBtn)

  const titleEl = h('div', { class: 'page titlepage' })
  const pageEl = h('div', { class: 'page' })
  titleEl.dataset.cur = 'tp'
  // each sheet gets its own texture layers, turned or mirrored in a cycle so neighbouring pages never match
  const TURNS = ['none', 'rotate(180deg)', 'scaleX(-1)', 'scaleY(-1)']
  // creased paper strength per sheet, 0 to 1 of full: mostly around 60%, high on the title page and the last page,
  // and never close to the sheet before
  const fades = [], ends = []
  const draw = () => Math.pow((Math.random() + Math.random()) / 2, 0.75)
  const endFade = (n) => (ends[n] ??= 1 - Math.random() * 0.15)
  function paintFades(count) {
    let before
    for (let n = 0; n <= count; n++) {
      let f = fades[n] ??= draw()
      if (n === 0 || n === count) f = endFade(n)
      // a one page script has its two ends side by side
      if (n === 1 && count === 1) f = endFade(0) - 0.2
      else if (n > 0) {
        const clash = (v) => Math.abs(v - before) < 0.2 || (n === count - 1 && v > endFade(count) - 0.2)
        if (n < count) { while (clash(f)) f = fades[n] = draw() }
      }
      before = f
      const layer = n === 0 ? titleEl.querySelector(':scope > .wrinkle') : pageEl.querySelectorAll(':scope > .wrinkle')[n - 1]
      layer?.style.setProperty('--fade', f.toFixed(3))
    }
  }
  function addSheet(page, row, n) {
    for (const kind of ['wrinkle', 'grime']) {
      const layer = h('i', { class: 'sheet-tex ' + kind, 'aria-hidden': 'true' })
      layer.style.top = `calc(${row} * (11in + 28px))`
      layer.style.transform = TURNS[n % TURNS.length]
      page.append(layer)
    }
  }
  // the title page is sheet 0, so script page 1 is sheet 1
  function textureSheets(count) {
    let have = pageEl.querySelectorAll(':scope > .wrinkle').length
    while (have < count) { addSheet(pageEl, have, have + 1); have++ }
    pageEl.querySelectorAll(':scope > .sheet-tex').forEach((el, i) => { if (i >= count * 2) el.remove() })
    paintFades(count)
  }
  addSheet(titleEl, 0, 0)
  textureSheets(1)
  let pagesNow = 1, catRepaint = null
  const numLayer = h('div', { class: 'pnums' })
  const paperCol = h('div', { class: 'paper-col' }, titleEl, pageEl)
  const scrollEl = h('div', { class: 'script-main' }, paperCol)
  const sidebar = createSidebar()
  // clicking the blank paper beside a line goes to that end of the line, and blank space never drops the cursor
  scrollEl.addEventListener('mousedown', (e) => {
    const view = editor?.view
    if (!view || e.button !== 0 || ![scrollEl, paperCol, pageEl, view.dom].includes(e.target)) return
    if (e.target === scrollEl && e.offsetX >= scrollEl.clientWidth) return // the scrollbar
    e.preventDefault()
    const line = [...view.dom.querySelectorAll('p.sl')].find((p) => { const r = p.getBoundingClientRect(); return e.clientY >= r.top && e.clientY <= r.bottom })
    if (!line || !editor.isEditable) return
    const r = line.getBoundingClientRect(), css = getComputedStyle(line)
    const right = e.clientX > r.left + r.width / 2
    const x = right ? r.right - parseFloat(css.paddingRight) - 1 : r.left + parseFloat(css.paddingLeft) + 1
    const y = Math.max(e.clientY, r.top + parseFloat(css.paddingTop) + 2)
    const pos = view.posAtCoords({ left: x, top: y })?.pos ?? view.posAtDOM(line, 0)
    editor.commands.setTextSelection(e.shiftKey ? { from: editor.state.selection.anchor, to: pos } : pos)
    editor.commands.focus(null, { scrollIntoView: false })
  })
  const catPanel = h('div', { class: 'catbar' })
  const catBtn = h('button', { class: 'fab catbtn', 'aria-label': 'Save The Cat' })
  catBtn.innerHTML = catSvg
  tooltip(catBtn, 'Save The Cat')
  sidebar.add('cat', catPanel, catBtn)
  // page markers: an orange line off the top-right corner of the page each beat starts on, with the beat's name under it
  const catKey = `scripe_cat_${id}`
  let catPrefs = { mark: false, scale: false, toPage: false, page: '' }
  try { catPrefs = { ...catPrefs, ...JSON.parse(localStorage.getItem(catKey)) } } catch {}
  const markBox = h('input', { type: 'checkbox', checked: catPrefs.mark })
  const scaleBox = h('input', { type: 'checkbox', checked: catPrefs.scale })
  const pageBox = h('input', { type: 'checkbox', checked: catPrefs.toPage })
  const pageNum = h('input', { type: 'number', class: 'cat-num', min: 2, max: 999, value: catPrefs.page, 'aria-label': 'Page to scale beats to' })
  const catList = h('div')
  const catMarks = h('div', { class: 'catmarks' })
  const span = (str) => (str.match(/\d+/g) || []).map(Number)
  // the beat sheet runs to page 110: stretch it to the typed page, or to the script's own length
  const scaled = (p) => {
    const end = catPrefs.toPage && +catPrefs.page >= 2 ? Math.round(+catPrefs.page) : catPrefs.scale ? pagesNow : 110
    return end <= 1 ? 1 : 1 + Math.round(((p - 1) / 109) * (end - 1))
  }
  // sheet n of the script starts n * 1084px below the top of the paper column (sheet 0 is the title page)
  function goToPage(pg) {
    const n = Math.max(1, Math.min(pg, pagesNow))
    const top = scrollEl.scrollTop + paperCol.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + (n * 1084 - 20) * (+paperCol.style.zoom || 1)
    scrollEl.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }
  // Alt+Up / Alt+Down: one whole sheet at a time, with that sheet centred in the editor. Sheet 0 is the title page.
  let aimed = 0, aimedTop = -1
  function stepPage(dir) {
    const zoom = +paperCol.style.zoom || 1
    const view = scrollEl.getBoundingClientRect()
    const paperTop = scrollEl.scrollTop + paperCol.getBoundingClientRect().top - view.top
    // if nothing has scrolled since the last press, count on from the sheet it chose (the ends can't always be centred)
    const here = scrollEl.scrollTop === aimedTop ? aimed
      : Math.round((scrollEl.scrollTop + scrollEl.clientHeight / 2 - paperTop) / zoom / 1084 - 528 / 1084)
    aimed = Math.max(0, Math.min(here + dir, pagesNow))
    scrollEl.scrollTo({ top: Math.max(0, paperTop + (aimed * 1084 + 528) * zoom - scrollEl.clientHeight / 2), behavior: 'instant' })
    aimedTop = scrollEl.scrollTop
  }
  // Shift+Alt+Up / Down: the previous or next scene heading, brought to just below the top of the editor.
  // Scenes near the end have nothing under them to scroll into, so an empty block makes the room while it is needed.
  const room = h('div', { class: 'scene-room', 'aria-hidden': 'true' })
  scrollEl.append(room)
  const roomFor = (top) => Math.max(0, top + scrollEl.clientHeight - (scrollEl.scrollHeight - room.offsetHeight))
  let scrolledTo = 0
  scrollEl.addEventListener('scroll', () => { // scrolling back up takes the extra room away again
    const top = scrollEl.scrollTop
    if (top < scrolledTo && room.offsetHeight) room.style.height = Math.min(room.offsetHeight, roomFor(top)) + 'px'
    scrolledTo = top
  }, { passive: true })
  function stepScene(dir) {
    const zoom = +paperCol.style.zoom || 1
    const viewTop = scrollEl.getBoundingClientRect().top
    const stops = []
    editor.state.doc.forEach((node, pos) => {
      if (node.attrs.kind !== 'scene') return
      const el = editor.view.nodeDOM(pos)
      // the space above the heading's text is part of its element, so it is not counted
      const text = el.getBoundingClientRect().top + (parseFloat(getComputedStyle(el).paddingTop) || 0) * zoom
      stops.push(Math.max(0, Math.round(scrollEl.scrollTop + text - viewTop - 12)))
    })
    const here = scrollEl.scrollTop
    const to = dir > 0 ? stops.find((t) => t > here + 2) : stops.findLast((t) => t < here - 2)
    if (to === undefined) return
    room.style.height = Math.max(roomFor(to), roomFor(scrollEl.scrollTop)) + 'px'
    scrollEl.scrollTo({ top: to, behavior: 'instant' })
  }
  function pageKeys(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
    if (panels.script.style.display === 'none' || document.querySelector('.modal-bg, .select-menu')) return
    if (e.target.matches?.('input, textarea, select') && !scrollEl.contains(e.target)) return
    e.preventDefault()
    e.stopPropagation()
    const dir = e.key === 'ArrowDown' ? 1 : -1
    if (e.shiftKey) return stepScene(dir)
    stepPage(dir)
  }
  window.addEventListener('keydown', pageKeys, true)
  const beforePageKeys = cleanup
  cleanup = () => { window.removeEventListener('keydown', pageKeys, true); beforePageKeys() }
  function paintCat() {
    catPrefs = { mark: markBox.checked, scale: scaleBox.checked, toPage: pageBox.checked, page: pageNum.value }
    try { localStorage.setItem(catKey, JSON.stringify(catPrefs)) } catch {}
    scaleBox.disabled = !markBox.checked && false
    const rows = BEAT_GUIDE.map(([name, pages, text, subs], i) => {
      const [a, b] = span(pages)
      const sa = scaled(a), sb = b ? scaled(b) : null
      return { name, text, subs, i, start: sa, label: sb && sb !== sa ? `Pages ${sa}-${sb}` : `Page ${sa}` }
    })
    catList.replaceChildren(...rows.map((r) => h('div', { class: 'cat-beat', title: 'Scroll the script to this page', onclick: () => goToPage(r.start) },
      h('div', { class: 'cat-h' }, h('strong', {}, `${r.i + 1}. ${r.name}`), ' ', h('span', { class: 'cat-pg' }, `(${r.label})`)),
      h('p', { class: 'cat-text' }, r.text),
      r.subs.length ? h('ul', { class: 'cat-subs' }, ...r.subs.map((x) => h('li', {}, x))) : null)))
    catMarks.replaceChildren()
    if (catPrefs.mark) {
      const byPage = new Map()
      rows.forEach((r) => { if (r.start <= pagesNow) byPage.set(r.start, [...(byPage.get(r.start) || []), r.name]) })
      byPage.forEach((names, pg) => catMarks.append(h('div', { class: 'catmark', style: { top: pg * 1084 + 'px' } }, h('div', { class: 'catline' }), ...names.map((n) => h('div', { class: 'catlabel' }, n)))))
    }
  }
  markBox.addEventListener('change', paintCat)
  // only one kind of scaling at a time
  scaleBox.addEventListener('change', () => { if (scaleBox.checked) pageBox.checked = false; paintCat() })
  pageBox.addEventListener('change', () => { if (pageBox.checked) { scaleBox.checked = false; pageNum.focus() } paintCat() })
  pageNum.addEventListener('input', () => { pageBox.checked = !!pageNum.value; if (pageBox.checked) scaleBox.checked = false; paintCat() })
  catRepaint = paintCat
  catPanel.append(
    h('div', { class: 'cbar-head' }, h('strong', {}, 'Save the Cat beats'), h('span', { class: 'spacer' }), h('button', { class: 'ghost', onclick: () => sidebar.close() }, '✕')),
    h('label', { class: 'check cat-opt' }, markBox, 'Mark beat pages on the script'),
    h('label', { class: 'check cat-opt' }, scaleBox, 'Scale beats to this script\'s length'),
    h('div', { class: 'check cat-opt' }, h('label', { class: 'check' }, pageBox, 'Scale beats to page'), pageNum),
    catList)
  paintCat()
  paperCol.append(numLayer, catMarks)
  const commentStore = { comments: [], pending: null, showResolved: true }
  const bar = makeCommentBar({ sidebar, name: 'comments', button: commentsBtn, getEditor: () => editor, getApi: () => commentsApi, projectId: id, me, role })
  const paintBar = bar.paint
  const wordsEl = h('div', { class: 'wordcount' })
  const countWords = (s) => (s.match(/\S+/g) || []).length
  let pageCount = 1
  function paintWords(ed) {
    if (!ed?.state) return
    const total = countWords(scriptLines(ed).map((l) => l.text).join(' '))
    const { from, to, empty } = ed.state.selection
    const sel = empty ? 0 : countWords(ed.state.doc.textBetween(from, to, ' '))
    const chars = scriptLines(ed).reduce((n, l) => n + l.text.length, 0)
    const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
    const dot = () => h('span', { class: 'wc-more' }, '.') // periods only with additional info
    graphBar.setCounts(sel ? `${sel} / ${total}` : total, chars)
    // words show, and pages once there is more than one, on two lines; "additional info" in Settings puts them in a row and adds the rest
    wordsEl.replaceChildren(h('span', { class: 'wc-words' }, s(total, 'word'), dot()),
      pageCount > 1 ? h('span', { class: 'wc-pages' }, ` ${s(pageCount, 'page')}`, dot()) : '',
      h('span', { class: 'wc-more' }, ` ${s(chars, 'char')}.`))
  }
  const graphBar = createGraphBar({ onScene: (i) => scrollToScene(i), getScenePages: () => scenePages(), getProgress: () => [...ydoc.getMap('progress')], getLines: () => scriptLines(editor), getGenders: () => charsApi?.getGenders() || new Map(), getResolver: () => charsApi?.getResolver() || ((n) => n), onClose: () => sidebar.close() })
  const graphBtn = h('button', { class: 'fab graphbtn', 'aria-label': 'Analytics' })
  tooltip(graphBtn, 'Analytics')
  graphBtn.innerHTML = '<svg viewBox="215 215 540 540" fill="currentColor" width="1.625rem" height="1.625rem"><rect x="243" y="487" width="135" height="201" rx="5"/><rect x="417" y="362" width="135" height="326" rx="5"/><rect x="592" y="215" width="135" height="473" rx="5"/><rect x="243" y="712" width="484" height="43" rx="3"/></svg>'
  // the first and last page of every scene, read off the sheets as they are laid out
  function scenePages() {
    const zoom = +paperCol.style.zoom || 1
    const top = paperCol.getBoundingClientRect().top
    const sheet = (y) => Math.max(1, Math.floor((y - top) / zoom / 1084))
    const pages = []
    editor.state.doc.forEach((node, pos) => {
      const el = editor.view.nodeDOM(pos), r = el.getBoundingClientRect()
      if (node.attrs.kind === 'scene') {
        const first = sheet(r.top + (parseFloat(getComputedStyle(el).paddingTop) || 0) * zoom + 1)
        pages.push([first, first])
      }
      if (pages.length && node.textContent.trim()) pages.at(-1)[1] = sheet(r.bottom - 1)
    })
    return pages
  }
  // a click on a scene's column in the graphs brings its heading into view
  function scrollToScene(index) {
    let n = -1
    editor.state.doc.forEach((node, pos) => {
      if (node.attrs.kind === 'scene' && ++n === index) editor.view.nodeDOM(pos)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    })
  }
  sidebar.add('graph', graphBar.el, graphBtn, () => graphBar.paintNow(), { resizable: true })
  let lastDay = ''
  const markWritten = () => {      // one request per day: today counts toward the writing streak
    const d = localDay()
    if (d === lastDay) return
    lastDay = d
    api('/activity', 'POST', { day: d }).catch(() => { lastDay = '' })
  }
  const full = mountFullscreen()
  const stop = cleanup
  cleanup = () => { full.dispose(); stop() }
  panels.script.append(toolbar, scrollEl, wordsEl, full.button, graphBtn, catBtn, mountTips(sidebar))
  const pos = h('div', { class: 'scroll-pos', 'aria-hidden': 'true' })
  let posTimer
  panels.script.append(pos)
  mountMobile(panels.script.closest('.proj-root'), panels.script, scrollEl, paperCol)
  let dragging = false
  const hideSoon = () => { clearTimeout(posTimer); if (!dragging) posTimer = setTimeout(() => pos.classList.remove('show'), 1000) }
  scrollEl.addEventListener('mousedown', (e) => {
    if (e.target !== scrollEl || e.offsetX < scrollEl.clientWidth) return
    dragging = true
    window.addEventListener('mouseup', () => { dragging = false; hideSoon() }, { once: true })
  })
  scrollEl.addEventListener('scroll', () => {
    const total = numLayer.childElementCount + 1 // script pages, as numbered on the paper (title page not counted)
    const y = scrollEl.getBoundingClientRect().top + scrollEl.clientHeight / 2 - paperCol.getBoundingClientRect().top
    pos.textContent = `page ${Math.min(total, Math.max(1, Math.floor(y / (1084 * (+paperCol.style.zoom || 1)))))} / ${total}`
    const bar = scrollEl.offsetWidth - scrollEl.clientWidth
    pos.style.right = Math.max(bar, 15) + 14 + 'px'
    // level with the middle of the scrollbar thumb
    const h0 = scrollEl.clientHeight, thumb = Math.max(20, h0 * h0 / scrollEl.scrollHeight)
    const at = scrollEl.offsetTop + thumb / 2 + (h0 - thumb) * scrollEl.scrollTop / Math.max(1, scrollEl.scrollHeight - h0)
    const half = pos.offsetHeight / 2 + 4
    const low = window.innerHeight - panels.script.getBoundingClientRect().top - half
    pos.style.top = Math.max(half, Math.min(at, low)) + 'px'
    pos.classList.add('show')
    hideSoon()
  }, { passive: true })
  editor = createScriptEditor({
    element: pageEl, ydoc, provider, editable: editable || reviewer,
    user: { name: me.name, color: me.color, email: me.email },
    suggestCtx, commentStore,
    onLocalEdit: markWritten,
    onPages: (n) => {
      pageCount = n; paintWords(editor)
      pageInfo.textContent = `${n} ${n === 1 ? 'page' : 'pages'}`
      textureSheets(n)
      // every sheet is a full 8.5 x 11 in: the paper always ends on a whole sheet, however short the last page is
      pageEl.style.minHeight = `calc(${n} * 11in + ${n - 1} * 28px)`
      // page numbers live at the foot of each sheet at a fixed place: sheet i starts i * 1084px below the top of the title page
      if (numLayer.childElementCount !== n - 1) numLayer.replaceChildren(...Array.from({ length: n - 1 }, (_, i) => h('span', { class: 'pnum', style: { top: (i + 2) * 1084 + 48 + 'px' } }, `${i + 2}.`)))
      const changed = pagesNow !== n
      pagesNow = n
      if (changed && catRepaint) catRepaint()
    },
    onSelection: (ed) => {
      paintWords(ed); graphBar.refresh()
      const k = currentKind(ed)
      const nk = editable ? nextKind(ed) : null     // what Tab would change this line to: labelled in the menu
      kindSel.show(k, nk)
    },
  })

  if (editable) {
    const stopProgress = trackProgress(editor, ydoc), earlier = cleanup
    cleanup = () => { stopProgress(); earlier?.() }
  }
  const stopTimers = mountTimers(panels.script, editor, id, project.created)
  const beforeTimers = cleanup
  cleanup = () => { stopTimers(); beforeTimers?.() }

  titlePage = mountTitlePage(titleEl, ydoc, editable, titleFromPage)
  const stopHeader = mountHeader(paperCol, numLayer, ydoc, editable)
  const beforeHeader = cleanup
  cleanup = () => { stopHeader(); beforeHeader?.() }
  const shotsUi = mountShots({
    editor, ydoc, paperCol, root: panels.script.closest('.proj-root'), editable, types: SHOT_TYPES,
    openShot: (sid) => { showTab('shots'); shotsApi.reveal(sid) },
    showScript: () => showTab('script'),
    comment: (from, to) => commentsApi?.commentOn(from, to),
  })
  const arrow = '<svg viewBox="0 0 24 24" width="1rem" height="1rem" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7"/></svg>'
  let placed = false
  const [above, below] = ['up', 'down'].map((dir) => {
    const b = h('button', { class: 'cursor-jump ' + dir, onclick: () => scrollToCursor({ cursor: null, at: null, own: true }) })
    b.innerHTML = 'Jump to cursor ' + arrow
    panels.script.append(b)
    return b
  })
  const paintJump = () => {
    let up = false, down = false
    if (placed) {
      const c = editor.view.coordsAtPos(editor.state.selection.head), r = scrollEl.getBoundingClientRect()
      up = c.bottom < r.top
      down = c.top > r.bottom
    }
    for (const b of [above, below]) b.style.left = scrollEl.offsetLeft + scrollEl.clientWidth / 2 + 'px'
    above.style.top = scrollEl.offsetTop + 12 + 'px'
    below.style.top = scrollEl.offsetTop + scrollEl.clientHeight - below.offsetHeight - 12 + 'px'
    above.classList.toggle('show', up)
    below.classList.toggle('show', down)
  }
  scrollEl.addEventListener('scroll', paintJump)
  editor.on('focus', () => { placed = true })
  editor.on('transaction', () => requestAnimationFrame(paintJump))
  new ResizeObserver(paintJump).observe(scrollEl)

  commentsApi = mountComments({
    editor, scrollEl, paperCol, scriptPage: pageEl, store: commentStore,
    projectId: id, me, role, editable, onComments: paintBar,
    onSuggestCount: (n) => {
      acceptAll.disabled = rejectAll.disabled = !editable || n === 0
      acceptAll.textContent = n ? `Accept all (${n})` : 'Accept all'
      rejectAll.textContent = n ? `Reject all (${n})` : 'Reject all'
    },
  })
  poll = setInterval(async () => {
    if (document.hidden) return
    try { const { comments } = await api(`/projects/${id}/comments`); commentsApi.setComments(comments); scratchApi?.setComments(comments) } catch {}
  }, 5000)

  function afterSync() {
    titlePage.bindAll()
    if (editable) mergeExtensions(editor)
    if (isNew && editable) { isNew = false; showTab('script'); titlePage.focusTitle() }
  }
  provider.on('synced', afterSync)
  if (provider.isSynced) afterSync()

  function exportFountain() {
    const tp = titlePage.values()
    const blob = new Blob([toFountain(withContd(scriptLines(editor)), tp)], { type: 'text/plain' })
    const a = h('a', { href: URL.createObjectURL(blob), download: (tp.title?.trim() || titleInput.value || 'script') + '.fountain' })
    a.click()
  }

  function exportFile(ext, make, type) {
    const tp = titlePage.values()
    const url = URL.createObjectURL(new Blob([make(withContd(scriptLines(editor)), tp)], { type }))
    h('a', { href: url, download: (tp.title?.trim() || titleInput.value || 'script') + '.' + ext }).click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }

  // ----- the Export menu, beside Share -----
  // printing always prints the script, so switch to it first and give the pages a moment to lay out
  function printScript() {
    if (panels.script.style.display !== 'none') return window.print()
    showTab('script')
    setTimeout(() => window.print(), 250)
  }
  function openExport() {
    let close = () => {}
    const item = (label, fn) => h('div', { class: 'menu-item', onclick: () => { close(); fn() } }, label)
    close = popup(exportBtn, h('div', { class: 'menu' }, item('Print / PDF', printScript), item('Export Shot PNGs (.zip)', () => window.scripeShotZip(project.title)), item('Export .fountain', exportFountain),
      item('Export Final Draft .fdx', () => exportFile('fdx', toFdx, 'application/xml')),
      item('Export Word .docx', () => exportFile('docx', toDocx, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')),
      item('Export Rich Text .rtf', () => exportFile('rtf', toRtf, 'application/rtf')),
      item('Export plain text .txt', () => exportFile('txt', toTxt, 'text/plain;charset=utf-8'))))
  }

  // ----- the ... menu: import, auto-format -----
  function openMore() {
    let close = () => {}
    const item = (label, fn, disabled = false) => h('div', { class: 'menu-item' + (disabled ? ' disabled' : ''), onclick: () => { if (disabled) return; close(); fn() } }, label)
    close = popup(moreBtn, h('div', { class: 'menu more-menu' },
      h('div', { class: 'menu-label' }, 'Script tools'),
      item('Import script…', pickImport, !editable),
      item('Auto-format script', openFormat, !editable),
      canManage(role) ? h('div', { class: 'menu-label' }, 'Oh no!!!11!') : null,
      canManage(role) ? h('div', { class: 'menu-item danger-item', onclick: () => { close(); deleteProjectFlow() } }, 'Delete project…') : null))
  }

  // deleting a project asks twice more before it goes to the trash
  function deleteProjectFlow() {
    const shared = members.length > 1
    const step = (n) => {
      const text = n === 1
        ? `Delete \"${project.title}\"? ${shared ? 'This project is shared, so it will disappear for everyone on it.' : ''} It goes to the trash on the projects page.`
        : `Are you absolutely sure? \"${project.title}\" will be moved to the trash now.`
      const m = modal([
        h('h2', {}, n === 1 ? 'Delete this project?' : 'Really delete this project?'),
        h('p', {}, text),
        h('p', { class: 'muted' }, `Confirmation ${n} of 2`),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Cancel'),
          h('button', { class: 'danger-solid', onclick: async (e) => {
            if (n === 1) { m.close(); return step(2) }
            e.currentTarget.disabled = true
            try { await api('/projects/' + id, 'DELETE'); m.close(); location.hash = '#/' } catch (err) { m.close(); alert(err.message) }
          } }, n === 1 ? 'Yes, delete' : 'Delete project')),
      ])
    }
    step(1)
  }

  async function backup(label, kind) {
    await api(`/projects/${id}/versions`, 'POST', { label, kind })
  }
  // fills the title page boxes from what an import found (only empty ones, unless overwrite is set)
  function applyTitlePage(tp, overwrite) {
    const cur = titlePage.values()
    for (const key of ['title', 'author', 'contact', 'date']) {
      if (tp?.[key] && (overwrite || !String(cur[key] || '').trim())) titlePage.setValue(key, tp[key])
    }
  }
  const lineNodes = (lines) => { const { schema } = editor.state; return lines.map((l) => schema.nodes.scriptLine.create({ kind: l.kind }, l.text ? schema.text(l.text) : null)) }
  // Turns `count` lines of the script, from `first` on, into `lines`. Only the ones that differ are touched, each stretch
  // as an edit of its own, so comments, shots and other people's cursors on the rest stay where they are.
  function applyLines(lines, first, count) {
    const { view } = editor, key = (l) => `${l.kind}\n${l.text}`
    const old = Array.from({ length: count }, (_, i) => { const n = view.state.doc.child(first + i); return { kind: n.attrs.kind, text: n.textContent } })
    let changes = lineDiff(old.map(key), lines.map(key))
    if (changes.length > 150) changes = [{ a: 0, aEnd: count, b: 0, bEnd: lines.length }] // that many would take too long
    for (const c of changes.reverse()) { // last first, so the places of the earlier ones hold
      const { doc, tr } = view.state
      const was = old.slice(c.a, c.aEnd), now = lines.slice(c.b, c.bEnd)
      const retype = was.length === now.length && was.every((l, i) => l.text === now[i].text)
      let start = 0
      for (let i = 0; i < first + c.a; i++) start += doc.child(i).nodeSize
      let end = start
      was.forEach((l, i) => {
        if (retype && l.kind !== now[i].kind) tr.setNodeMarkup(end, undefined, { kind: now[i].kind })
        end += doc.child(first + c.a + i).nodeSize
      })
      if (!retype) tr.replaceWith(start, end, lineNodes(now))
      view.dispatch(tr.setMeta('direct', true))
    }
  }

  function replaceScript(lines, mode) {
    const { state, view } = editor
    if (!lines.length) return
    let tr = state.tr.setMeta('direct', true)
    const nodes = lineNodes(lines)
    if (mode === 'replace') tr = tr.replaceWith(0, state.doc.content.size, nodes)
    else {
      const last = state.doc.lastChild, end = state.doc.content.size
      if (last && last.content.size === 0) tr = tr.replaceWith(end - last.nodeSize, end, nodes)
      else tr = tr.insert(end, nodes)
    }
    view.dispatch(tr.scrollIntoView())
  }
  const describe = (lines) => {
    const n = summarize(lines)
    const bits = [[n.scene, 'scene heading'], [n.character, 'character'], [n.dialogue, 'dialogue line'], [n.action, 'action line'], [n.transition, 'transition']]
    return `${lines.length} lines: ` + bits.filter(([c]) => c).map(([c, w]) => `${c} ${w}${c === 1 ? '' : 's'}`).join(', ')
  }

  function openFormat() {
    const picked = !editor.state.selection.empty // highlighted text limits formatting to those lines
    const again = h('input', { type: 'checkbox', checked: picked })
    const msg = h('div', { class: 'muted' })
    const go = h('button', { class: 'primary' }, 'Format script')
    const m = modal([
      h('h2', {}, 'Auto-format script'),
      h('p', {}, picked ? 'Only the lines you highlighted will be formatted.' : 'Paste your script into the editor first. This reads the whole script and sets every line to the right type: scene headings, action, characters, parentheticals, dialogue and transitions. It also joins lines that were broken in the middle of a sentence.'),
      h('p', {}, 'If highlighting regions, for best results, highlight whole scenes.'),
      h('label', { class: 'check' }, again, 'Also re-check lines that already have a type'),
      h('p', { class: 'muted' }, 'Your current script is saved in History first. Detection is a best guess, so give the result a quick read.'),
      msg,
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => { m.close(); editor.commands.focus(null, { scrollIntoView: false }) } }, 'Close'), go), // focus, so Ctrl+Z reaches the script
    ])
    go.onclick = async () => {
      go.disabled = true
      msg.textContent = 'Working…'
      try {
        const target = () => {
          const { doc, selection: { from, to, empty } } = editor.state
          const first = empty ? 0 : doc.resolve(from).index(0)
          const last = empty ? doc.childCount - 1 : doc.resolve(Math.max(from, to - 1)).index(0)
          const src = scriptLines(editor).slice(first, last + 1)
          if (!src.some((l) => l.text.trim())) throw new Error('The script is empty. Paste your script into the editor first.')
          // formatting works on plain text, which would settle suggestions without anyone deciding
          if (listSuggestions(doc).some((s) => [...s.ins, ...s.del].some(([a]) => { const i = doc.resolve(a).index(0); return i >= first && i <= last }))) {
            throw new Error('There are suggestions waiting in these lines. Accept or reject them first, then format.')
          }
          return { first, src, empty }
        }
        target() // refuse before saving a backup
        await backup('Before auto-format', 'backup')
        const { first, src, empty } = target() // again: someone may have typed meanwhile
        const tpEmpty = !Object.values(titlePage.values()).some((v) => String(v).trim())
        const res = parseScript(src, { keepKinds: !again.checked, titleBlock: tpEmpty && empty })
        if (!res.lines.length) throw new Error('Nothing to format.')
        if (empty) applyTitlePage(res.titlePage, false)
        // its own undo step, never merged with typing just before or after
        const history = yUndoPluginKey.getState(editor.state)?.undoManager
        history?.stopCapturing()
        applyLines(res.lines, first, src.length)
        history?.stopCapturing()
        msg.textContent = 'Done. ' + describe(res.lines)
        go.textContent = 'Format again'
      } catch (e) { msg.textContent = e.message }
      go.disabled = false
    }
  }

  const CANT_READ = ['doc', 'rtf', 'pages', 'wdz', 'wd', 'trelby', 'zip']
  function pickImport() {
    const inp = h('input', { type: 'file', accept: '.fountain,.spmd,.fdx,.txt,.text,.pdf,text/plain,application/pdf,' + PROJECT_FILES.map((e) => '.' + e).join(',') })
    inp.onchange = () => inp.files[0] && runImport(inp.files[0])
    inp.click()
  }
  async function runImport(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase()
    const body = h('div', {}, 'Reading ' + file.name + '…')
    const m = modal([h('h2', {}, 'Import script'), body])
    const fail = (text) => { body.replaceChildren(h('p', {}, text), h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Close'))) }
    try {
      if (CANT_READ.includes(ext)) return fail(`Scripe can't read .${ext} files. In your writing software, export the script as Fountain (.fountain), Final Draft (.fdx) or PDF, then import that.`)
      let res
      if (ext === 'fdx') res = parseFdx(await file.text())
      else if (PROJECT_FILES.includes(ext)) res = await parseProjectFile(ext, await file.arrayBuffer())
      else if (ext === 'pdf' || file.type === 'application/pdf') {
        const text = await pdfToText(file, (p, n) => { body.textContent = `Reading page ${p} of ${n}…` })
        res = parseScript(text, { titleBlock: true })
      } else res = parseScript(await file.text(), { fountain: true, titleBlock: true, numbers: ['fountain', 'spmd'].includes(ext) })
      if (!res.lines.length) return fail('No script text was found in that file.')
      const existing = scriptLines(editor)
      const hasScript = existing.some((l) => l.text.trim())
      const finish = async (mode) => {
        try {
          if (mode === 'replace' && hasScript) await backup('Before import: ' + file.name)
          if (mode === 'replace') applyTitlePage(res.titlePage, true)
          replaceScript(res.lines, mode)
          m.close()
        } catch (e) { fail(e.message) }
      }
      if (!hasScript) return finish('replace')
      body.replaceChildren(
        h('p', {}, `Found ${describe(res.lines)}.`),
        h('p', {}, 'Replace the script in this project, or add the imported pages to the end? Replacing saves your current script in History first.'),
        h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Cancel'),
          h('button', { onclick: () => finish('append') }, 'Add to end'), h('button', { class: 'primary', onclick: () => finish('replace') }, 'Replace script')))
    } catch (e) { fail(e.message || 'That file could not be read.') }
  }

  // ----- storyboard + beats -----
  boardApi = mountBoard(panels.board, ydoc, editable, { projectId: id, getBeats: () => beatsApi.collect(), getSceneHeadings: () => scriptLines(editor).filter((l) => l.kind === 'scene').map((l) => l.text.toUpperCase()) })
  shotsApi = mountStoryboard(panels.shots, ydoc, editable, {
    projectId: id,
    getSceneHeadings: () => scriptLines(editor).filter((l) => l.kind === 'scene' && l.text.trim()).map((l) => l.text.toUpperCase()),
    getBeats: () => beatsApi.collect(),
    script: shotsUi,
  })
  const root = panels.script.closest('.proj-root')
  const stopSettings = mountTabSettings(root, sidebar, ydoc, editable, () => location.hash.split('/')[3]?.split('?')[0] || 'script', { labels, scriptEditor: editor })
  const earlier = cleanup
  cleanup = () => { stopSettings(); document.querySelector('.toast')?.remove(); earlier?.() }
  charsApi = mountCharacters(panels.chars, ydoc, editable, { projectId: id, getScriptNames: () => [...new Set(scriptLines(editor).filter((l) => l.kind === 'character').map((l) => normName(l.text)).filter(Boolean))] })
  charsApi.observe(() => graphBar.refresh())
  scratchApi = mountScratchpad(panels.scratch, ydoc, editable, { sidebar, provider, projectId: id, me, role })
  const beatsApi = mountBeats(panels.beats, ydoc, editable, { projectId: id, onImport: (b) => { if (boardApi.importBeatSheet(b)) showTab('board') } })
  provider.on('synced', () => beatsApi.bindAll())
  if (provider.isSynced) beatsApi.bindAll()

  // reload when someone changes this person's permission, so the page matches it
  const watch = setInterval(async () => {
    if (!status.isConnected) return clearInterval(watch)
    try {
      const r = await api('/projects/' + id + '?poll=1')
      if (r.role !== role) { clearInterval(watch); location.reload() }
    } catch (e) {
      if (e.message === 'Project not found.') { clearInterval(watch); alert('You no longer have access to this project.'); location.hash = '#/' }
    }
  }, 3000)

  // ----- sharing -----
  async function openShare() {
    const fresh = await api('/projects/' + id)
    members = fresh.members
    const list = h('div')
    const email = h('input', { type: 'email', placeholder: 'Email address to invite' })
    const roleSel = h('select', {}, ...['editor', 'reviewer', 'coowner'].map((r) => h('option', { value: r }, ROLE_LABELS[r])))
    const msg = h('div', { class: 'muted' })
    const m = modal([
      h('h2', {}, 'Share "' + project.title + '"'),
      canManage(role) ? h('div', { class: 'row' }, email, roleSel, h('button', { class: 'primary', onclick: async () => {
        try {
          const r = await api(`/projects/${id}/members`, 'POST', { email: email.value, role: roleSel.value })
          window.scripeShared(msg, r)
          email.value = ''
          openShareRefresh()
        } catch (e) { msg.textContent = e.message }
      } }, 'Invite')) : null,
      msg,
      (canManage(role) && window.scripeInvites?.(id, openShareRefresh)) || null,
      list,
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Done')),
    ])
    async function openShareRefresh() {
      const f = await api('/projects/' + id)
      list.replaceChildren(...f.members.map((mem) => h('div', { class: 'vrow' },
        h('div', {}, h('div', {}, mem.name || mem.email), h('div', { class: 'muted' }, mem.pending ? mem.email + ' (invite not accepted yet)' : mem.email.endsWith('@scripe.guest') ? 'Guest' : mem.email)),
        h('span', { class: 'spacer' }),
        (canManage(role) && mem.role !== 'owner')
          ? h('select', { onchange: async (e) => { try { await api(`/projects/${id}/members`, 'PATCH', { email: mem.email, role: e.target.value }) } catch (x) { msg.textContent = x.message } openShareRefresh() } },
              ...(mem.email.endsWith('@scripe.guest') ? ['editor', 'reviewer'] : ['editor', 'reviewer', 'coowner']).map((r) => h('option', { value: r, selected: r === mem.role }, ROLE_LABELS[r])))
          : h('span', { class: 'badge' }, ROLE_LABELS[mem.role]),
        (f.members.some((x) => x.role === 'owner' && x.email === me.email) && mem.role === 'coowner' && mem.name && !mem.pending) ? h('button', { onclick: async () => {
          if (!confirm(`Make ${mem.name} the owner? You will become a co-owner.`)) return
          try { await api(`/projects/${id}/transfer`, 'POST', { email: mem.email }); m.close(); location.reload() } catch (x) { msg.textContent = x.message }
        } }, 'Transfer Ownership') : null,
        (canManage(role) && mem.role !== 'owner') ? h('button', { class: 'rm-x', title: 'Remove', 'aria-label': 'Remove', innerHTML: '<svg viewBox="0 0 24 24" width="1.125rem" height="1.125rem" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>', onclick: async () => { await api(`/projects/${id}/members`, 'DELETE', { email: mem.email }); openShareRefresh() } }) : null)))
    }
    openShareRefresh()
  }

  // ----- versions / history -----
  async function saveVersion() {
    let next = 1
    try {
      const { versions } = await api(`/projects/${id}/versions?kind=manual`)
      for (const v of versions) { const m = /^Rev (\d+)$/i.exec(v.label); if (m) next = Math.max(next, Number(m[1]) + 1) }
    } catch (e) { return alert(e.message) }
    if (revbar.querySelector('.rev-new')) return revbar.querySelector('.rev-new').focus()
    const fallback = 'Rev ' + next
    const input = revInput(fallback, async (label, el) => {
      el.remove()
      if (label === null) return
      try { await api(`/projects/${id}/versions`, 'POST', { label: label || fallback }); saveBtn.innerHTML = iCheck; loadRevs(); setTimeout(() => (saveBtn.innerHTML = iPlus), 1500) } catch (e) { alert(e.message) }
    })
    input.classList.add('rev-new')
    saveBtn.after(input)
    input.focus()
    input.select()
  }

  async function openHistory() {
    const { versions } = await api(`/projects/${id}/versions`)
    const list = h('div')
    const m = modal([
      h('h2', {}, 'Revision history'),
      list, h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Close')),
    ], { wide: true })
    versions.forEach((v) => list.append(h('div', { class: 'vrow' },
      h('div', {}, h('strong', {}, v.label), ' ', v.kind === 'manual' ? null : h('span', { class: 'badge' }, v.kind === 'auto' ? 'autosave' : 'backup'),
        h('div', { class: 'muted' }, fmtTime(v.created) + (v.author_name ? ' · ' + v.author_name : ''))),
      h('span', { class: 'spacer' }),
      h('button', { onclick: () => previewVersion(v) }, 'Preview'),
      editable ? h('button', { class: 'restorebtn', onclick: async (e) => {
        const btn = e.currentTarget
        btn.disabled = true
        btn.textContent = 'Restoring…'
        try {
          await api(`/projects/${id}/versions/${v.id}/restore`, 'POST')
          m.close()
          // every panel (title page, beat sheet, stickies, storyboard) was bound to the data that just got replaced: reload so they all pick up the restored version
          setTimeout(() => location.reload(), 400)
        } catch (err) {
          btn.disabled = false
          btn.textContent = 'Restore'
          alert('Could not restore this version: ' + err.message)
        }
      } }, 'Restore') : null,
      canManage(role) ? h('button', { class: 'danger', onclick: async () => { await api(`/projects/${id}/versions/${v.id}`, 'DELETE'); m.close(); openHistory() } }, 'Delete') : null)))
  }

  async function previewVersion(v) {
    const data = await api(`/projects/${id}/versions/${v.id}`)
    const page = h('div', { class: 'page' }, ...data.script.map((l) => h('p', { class: `sl sl-${l.kind}` }, l.text || '\u00a0')))
    const m = modal([
      h('h2', {}, data.version.label),
      h('div', { class: 'preview' }, page),
      h('div', { class: 'row' }, h('span', { class: 'spacer' }), h('button', { onclick: () => m.close() }, 'Close')),
    ], { wide: true })
  }

  showTab(tab)
}

// a click anywhere on a still-blank page puts the cursor in its first spot
document.addEventListener('mousedown', (e) => {
  if (e.button || e.target.closest?.('button, input, textarea, select, a, .titlepage')) return
  const pm = e.target.closest?.('.paper-col')?.querySelector('.ProseMirror')
  if (!pm?.editor || !pm.editor.isEditable || pm.textContent.trim() || pm.children.length > 1) return
  e.preventDefault()
  pm.editor.commands.focus('start')
})
