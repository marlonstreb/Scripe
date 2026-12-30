// Hosting and guests (desktop). A guest gets in with a invite link (good for 1 to 4 people) and is then known by a
// random key kept on their own computer. No email address is used to find or identify anyone.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import crypto from 'node:crypto'
import { db, hosted, reach, isGuest, GUEST_DOMAIN, createSession, randomColour } from './db.js'
import { PORT as LAN_PORT } from './config.js'
import { hocuspocus } from './collab.js'
import { newCode, showCode, readCode, codeKeys } from './code.js'

const PORT = 3518
// In the app, requests go through Chromium, which knows how to reach a new tunnel before its DNS name exists (desktop/main.js)
const web = process.versions.electron ? (await import('electron')).net.fetch : fetch
const TUNNEL = /^https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com$/
const PRIVATE = /^http:\/\/(10\.\d{1,3}|192\.168|169\.254|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|172\.(1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}:\d{2,5}$/
const BLOCKED = /\/(offline|register|login|google|forgot|reset|lan-ticket|invites|knock|accept)/i // never over the internet
const INVITE_DAYS = 7

// new every time the app starts: a guest's home page card lasts only while this matches
const RUN = crypto.randomBytes(16).toString('hex')
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex')
const hmac = (key, s) => crypto.createHmac('sha256', key).update(s).digest('hex')
const random = (n = 32) => crypto.randomBytes(n).toString('hex')
export { hosted, PRIVATE, TUNNEL }

const column = (table, name) => { if (!db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT`) }
column('users', 'lan_key')
column('users', 'notify') // lets this host tell a returning guest, privately, where it is now
db.exec('CREATE TABLE IF NOT EXISTS join_invites (hash TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE, role TEXT NOT NULL, expires INTEGER NOT NULL)')
db.exec('CREATE TABLE IF NOT EXISTS hosts (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, joined TEXT NOT NULL, url TEXT NOT NULL, project TEXT NOT NULL, title TEXT, sender TEXT)')
column('hosts', 'run') // which run of the host's app this was joined in
column('hosts', 'invite') // the link used, so pasting it again works for the same person

// Versions up to 1.35 let people in by email address. Sign all of them out, once.
if (process.env.DESKTOP && !db.prepare("SELECT 1 FROM pragma_table_info('join_invites') WHERE name = 'v2'").get()) {
  db.exec("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE pass_hash = '!' AND google_sub IS NULL); UPDATE users SET lan_key = NULL; ALTER TABLE join_invites ADD COLUMN v2 INTEGER")
}
// how many more people each link can let in (links made before 1.38 work once)
if (!db.prepare("SELECT 1 FROM pragma_table_info('join_invites') WHERE name = 'uses'").get()) db.exec('ALTER TABLE join_invites ADD COLUMN uses INTEGER NOT NULL DEFAULT 1')

column('join_invites', 'code') // what the host gives out
column('join_invites', 'token')

// ---------- the tunnel ----------
const PID = process.env.DESKTOP ? path.join(process.env.DATA_DIR, 'tunnel.pid') : ''
if (PID) {
  db.exec('DELETE FROM join_invites')
  try {
    const old = fs.readFileSync(PID, 'utf8').trim()
    // both filters must match, so an unrelated program that now has this number is left alone
    if (process.platform === 'win32' && /^\d+$/.test(old)) spawn('taskkill', ['/F', '/FI', `PID eq ${old}`, '/FI', 'IMAGENAME eq cloudflared.exe'], { windowsHide: true }).on('error', () => {})
  } catch {}
}
const sent = new Map()
let make, child, starting, listening, url = ''

let pending = '', since = 0 // an address Cloudflare has printed but that does not answer yet
// Cloudflare prints an address before it works, sometimes many minutes before. No code is made until it answers.
async function ready() {
  if (child && pending && Date.now() - since > 14 * 60000) { const old = child; child = null; old.kill(); pending = '' } // stuck: replace it
  if (!child || !pending) { pending = await tunnel(); since = Date.now() }
  const address = pending, host = new URL(address).hostname, until = Date.now() + 270000 // a window gives up at 300 s
  let last = 'no answer'
  while (child && Date.now() < until) {
    try {
      const r = await web(address + '/api/auth-config', { redirect: 'error', signal: AbortSignal.timeout(8000) })
      if (r.ok) return address
      last = r.status
    } catch (e) { last = e.cause?.code || e.message }
    const dns = await web(`https://cloudflare-dns.com/dns-query?name=${host}&type=A`, { headers: { accept: 'application/dns-json' }, signal: AbortSignal.timeout(8000) }).then((r) => r.json()).then((j) => (j.Answer ? 'listed' : 'not listed'), () => 'unknown')
    note(`waiting for ${host}: answered ${last}, public DNS ${dns}`)
    await new Promise((ok) => setTimeout(ok, 5000))
  }
  throw new Error(child ? `Cloudflare has not made the address work yet (${last}). Press Start again to keep waiting.` : 'The server stopped. Press Start again.')
}

export function initHost(factory) { make = factory; setInterval(announce, 30000); process.on('exit', () => child?.kill()) }

// cloudflared is only run if its checksum matches the one GitHub publishes for the release
async function binary() {
  const exe = path.join(process.env.DATA_DIR, process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared')
  if (fs.existsSync(exe)) return exe
  if (process.platform !== 'win32') return 'cloudflared'
  const release = await (await fetch('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', { headers: { 'user-agent': 'Scripe' } })).json()
  const asset = release.assets?.find((a) => a.name === 'cloudflared-windows-amd64.exe')
  if (!asset?.digest?.startsWith('sha256:')) throw new Error('Could not check the tunnel program. Try again later.')
  const res = await fetch(asset.browser_download_url)
  if (!res.ok) throw new Error('Could not download the tunnel program.')
  const data = Buffer.from(await res.arrayBuffer())
  if (sha(data) !== asset.digest.slice(7)) throw new Error('The tunnel program download was damaged. Try again.')
  fs.writeFileSync(exe + '.part', data)
  fs.renameSync(exe + '.part', exe)
  return exe
}

// what cloudflared said while hosting, for tracking down problems
const LOG = path.join(os.homedir(), 'Scripe', 'tunnel.log')
const note = (text) => { try { fs.appendFileSync(LOG, `${new Date().toISOString()} ${text}\n`) } catch {} }

async function tunnel() {
  if (!listening) {
    const { server } = make()
    server.on('connection', (s) => { s.tunnel = true })
    const handlers = server.listeners('request')
    server.removeAllListeners('request')
    server.on('request', (req, res) => {
      delete req.headers['x-forwarded-host']
      if (BLOCKED.test(req.url.split('?')[0])) return res.writeHead(403).end()
      handlers.forEach((h) => h(req, res))
    })
    await new Promise((ok, no) => server.once('error', no).listen(PORT, '127.0.0.1', ok))
    listening = server
  }
  try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); fs.writeFileSync(LOG, '') } catch {}
  const exe = await binary()
  return new Promise((ok, no) => {
    const p = (child = spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true }))
    if (PID && p.pid) try { fs.writeFileSync(PID, String(p.pid)) } catch {}
    const fail = () => { p.kill(); no(new Error('Could not start the server. Check your internet connection.')) }
    const timer = setTimeout(fail, 60000)
    let found = '', connected = false
    const read = (d) => {
      note(String(d).trim())
      const m = String(d).match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)
      if (m) found = m[0]
      if (String(d).includes('Registered tunnel connection')) connected = true
      if (found && connected) { clearTimeout(timer); ok(found) }
      if (/status 429|429 Too Many/.test(String(d))) { clearTimeout(timer); p.kill(); no(new Error('Cloudflare is limiting new servers from your connection. Wait a few minutes, then press Start again.')) }
    }
    p.stdout.on('data', read)
    p.stderr.on('data', read)
    p.on('error', () => { clearTimeout(timer); fail() })
    p.on('exit', () => { clearTimeout(timer); if (child === p) { child = null; url = ''; pending = ''; hosted.clear(); sent.clear() } fail() })
  })
}

// close live connections of guests who may no longer be in a project
export function dropGuests(id, email) {
  for (const c of hocuspocus.documents.get(id)?.getConnections() || []) {
    const who = c.context?.user
    if (who && isGuest(who.email) && (email ? who.email === email : !reach(who.email, id, who.via))) c.close()
  }
}

export const hostState = (id) => ({ on: hosted.has(id), url: hosted.has(id) ? url : '' })
// kept for the Host window, which still calls it. The tunnel is now only started by Start
export function warm() {}
function stop() { child?.kill(); child = null; url = ''; pending = ''; sent.clear() }
export async function setHost(id, on) {
  if (on) {
    if (!url) url = await (starting ||= ready().finally(() => { starting = null }))
    // starting takes a while, and the project may have been deleted meanwhile
    if (!db.prepare('SELECT 1 FROM projects WHERE id = ? AND deleted IS NULL').get(id)) {
      if (!hosted.size) stop()
      throw new Error('That project has been deleted.')
    }
    hosted.add(id)
    announce()
  } else {
    hosted.delete(id)
    dropGuests(id)
    if (!hosted.size) stop()
  }
  return hostState(id)
}

// the app is closing: stop the tunnel, cancel every code, and tell ntfy.sh those codes are finished
export function shutDown() {
  const codes = url ? db.prepare('SELECT code FROM join_invites WHERE code IS NOT NULL').all() : []
  db.exec('DELETE FROM join_invites')
  hosted.clear(); sent.clear(); url = ''; pending = ''
  child?.kill(); child = null
  return Promise.allSettled(codes.map(async ({ code }) => {
    const k = await codeKeys(code)
    await web(k.topic, { method: 'POST', body: seal(k.key, { closed: true }), signal: AbortSignal.timeout(2000) })
  }))
}

// ---------- private "here is my new address" messages ----------
// Only the host and that one guest can work out the topic or read the message.
const topic = (notify) => 'https://ntfy.sh/scripe-' + sha(notify + 'topic').slice(0, 40)
const secretKey = (notify) => crypto.createHash('sha256').update(notify + 'enc').digest()
export function seal(notify, value) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', secretKey(notify), iv)
  const body = Buffer.concat([c.update(JSON.stringify(value)), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}
export function open(notify, text) {
  const b = Buffer.from(text, 'base64'), d = crypto.createDecipheriv('aes-256-gcm', secretKey(notify), b.subarray(0, 12), { authTagLength: 16 })
  d.setAuthTag(b.subarray(12, 28))
  return JSON.parse(Buffer.concat([d.update(b.subarray(28)), d.final()]))
}
function announce() {
  if (!url) return
  for (const id of hosted) {
    // keep live codes findable; also tells them the new address after hosting is restarted
    for (const i of db.prepare('SELECT code, token FROM join_invites WHERE project_id = ? AND expires > ? AND code IS NOT NULL').all(id, Date.now())) publish(i).catch(() => {})
    const p = db.prepare('SELECT title FROM projects WHERE id = ? AND deleted IS NULL').get(id)
    if (!p) continue
    const from = db.prepare("SELECT u.name FROM users u JOIN members m ON m.email = u.email WHERE m.project_id = ? AND m.role = 'owner'").get(id)?.name || 'Someone'
    for (const g of db.prepare('SELECT u.email, u.notify FROM users u JOIN members m ON m.email = u.email WHERE m.project_id = ? AND u.email LIKE ? AND u.notify IS NOT NULL').all(id, '%' + GUEST_DOMAIN)) {
      const key = `${url} ${id} ${g.email}`
      if (Date.now() - (sent.get(key) || 0) < 3600000) continue
      sent.set(key, Date.now())
      web(topic(g.notify), { method: 'POST', body: seal(g.notify, { url, project: id, title: p.title, from }) })
        .then((r) => { if (!r.ok) sent.delete(key) }, () => sent.delete(key))
    }
  }
}

// ---------- invite links and the people who used them (host side) ----------
// whoever joins by link starts as a reviewer; the owner changes that in Share
// ntfy.sh keeps a message for 12 hours, so it is sent again every few hours
async function publish({ code, token }) {
  const key = `code ${code} ${url}`
  if (!url || Date.now() - (sent.get(key) || 0) < 3 * 3600000) return
  sent.set(key, Date.now())
  try {
    const k = await codeKeys(code)
    const r = await web(k.topic, { method: 'POST', body: seal(k.key, { url, token }), signal: AbortSignal.timeout(10000) })
    if (!r.ok) throw new Error(r.status)
  } catch (e) {
    sent.delete(key)
    throw new Error(e.message === '429' ? 'ntfy.sh has had too many messages from your connection today. Try again later.' : 'Could not reach ntfy.sh to set up the code. Check your internet connection.')
  }
}
export async function createInvite(id, uses) {
  // codes are for Host to server only; people on the same network join without one
  if (!hosted.has(id)) return null
  const token = crypto.randomBytes(24).toString('base64url'), code = newCode()
  await publish({ code, token })
  // one active code per project: a new one replaces the last
  db.prepare('DELETE FROM join_invites WHERE project_id = ? OR expires < ?').run(id, Date.now())
  db.prepare("INSERT INTO join_invites (hash, project_id, role, expires, uses, code, token) VALUES (?, ?, 'reviewer', ?, ?, ?, ?)").run(sha(token), id, Date.now() + INVITE_DAYS * 864e5, uses, code, token)
  return showCode(code)
}
// the invite link behind a code
async function lookUp(code) {
  const k = await codeKeys(code)
  const res = await web(k.topic + '/json?poll=1&since=all', { signal: AbortSignal.timeout(10000) }).catch(() => null)
  if (!res?.ok) throw new Error('Could not reach ntfy.sh to look up that code. Try again in a minute.')
  let link = ''
  for (const line of (await res.text()).split('\n')) {
    try { const m = open(k.key, JSON.parse(line).message); if (m.closed) link = ''; else if (TUNNEL.test(m.url)) link = `${m.url}/#join=${m.token}` } catch {}
  }
  if (!link) throw new Error('No one is hosting with that code. Check it, and that the host is still hosting.')
  return link
}
export const guestList = (id) => ({
  code: showCode(db.prepare('SELECT code FROM join_invites WHERE project_id = ? AND expires > ? AND code IS NOT NULL').get(id, Date.now())?.code || '').replace(/^-$/, ''),
  guests: db.prepare('SELECT u.email, u.name, m.role FROM users u JOIN members m ON m.email = u.email WHERE m.project_id = ? AND u.email LIKE ?').all(id, '%' + GUEST_DOMAIN),
  unused: db.prepare('SELECT COALESCE(SUM(uses), 0) AS n FROM join_invites WHERE project_id = ? AND expires > ?').get(id, Date.now()).n,
})
export const cancelInvites = (id) => db.prepare('DELETE FROM join_invites WHERE project_id = ?').run(id)
export function forgetGuest(email) {
  if (isGuest(email) && !db.prepare('SELECT 1 FROM members WHERE email = ?').get(email)) db.prepare('DELETE FROM users WHERE email = ?').run(email)
}

// a guest presents an invite (first time) or only their key (returning). via is 'tunnel' or 'lan'
export function admit(via, body) {
  const key = String(body.key || ''), name = String(body.name || '').trim().slice(0, 60)
  if (!/^[0-9a-f]{64}$/.test(key) || !name) return { status: 400, error: 'Could not join.' }
  const color = /^#[0-9a-f]{6}$/i.test(body.color) ? body.color : randomColour()
  let u = db.prepare('SELECT id, email FROM users WHERE lan_key = ? AND email LIKE ?').get(sha(key), '%' + GUEST_DOMAIN)
  let invite = null
  if (body.invite) {
    invite = db.prepare('SELECT i.* FROM join_invites i JOIN projects p ON p.id = i.project_id WHERE i.hash = ? AND i.expires > ? AND p.deleted IS NULL').get(sha(String(body.invite)), Date.now())
    const open = invite && (via === 'tunnel' ? hosted.has(invite.project_id) : !!db.prepare('SELECT lan FROM projects WHERE id = ?').get(invite.project_id).lan)
    if (!open) return { status: 403, error: 'That invite code has been used, has expired, or the host has stopped sharing.' }
  }
  const openLan = via === 'lan' && !!db.prepare("SELECT 1 FROM projects WHERE lan IN ('editor', 'reviewer') AND deleted IS NULL").get()
  const allowed = invite || openLan || (u && db.prepare('SELECT project_id FROM members WHERE email = ?').all(u.email).some((m) => reach(u.email, m.project_id, via)))
  if (!allowed) return { status: 403, error: 'Ask the host for a new invite code.' }
  if (!u) {
    const email = `guest-${random(8)}${GUEST_DOMAIN}`
    db.prepare("INSERT INTO users (email, name, pass_hash, created, color, lan_key) VALUES (?, ?, '!', ?, ?, ?)").run(email, name, Date.now(), color, sha(key))
    u = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email)
  }
  db.prepare('UPDATE users SET name = ?, color = ?, notify = ? WHERE id = ?').run(name, color, hmac(key, 'notify'), u.id)
  let project = ''
  if (invite) {
    project = invite.project_id
    // someone already in the project keeps their permission and does not use up a place
    const added = db.prepare('INSERT OR IGNORE INTO members (project_id, email, role, created) VALUES (?, ?, ?, ?)').run(project, u.email, invite.role, Date.now()).changes
    if (added) db.prepare(invite.uses > 1 ? 'UPDATE join_invites SET uses = uses - 1 WHERE hash = ?' : 'DELETE FROM join_invites WHERE hash = ?').run(invite.hash)
  }
  return {
    token: createSession(u.id, true), user: { email: u.email, name }, project,
    title: project ? db.prepare('SELECT title FROM projects WHERE id = ?').get(project).title : '',
    host: os.hostname().slice(0, 60), run: RUN,
  }
}

// is a project a returning guest was let into open to them right now? Changes nothing
export function presence(via, body) {
  const key = String(body.key || ''), id = String(body.project || '')
  if (!/^[0-9a-f]{64}$/.test(key)) return null
  const u = db.prepare('SELECT email FROM users WHERE lan_key = ? AND email LIKE ?').get(sha(key), '%' + GUEST_DOMAIN)
  if (!u || !reach(u.email, id, via)) return null
  const p = db.prepare(`SELECT p.title, p.type, p.color, p.pages, p.updated, m.role,
      COALESCE((SELECT name FROM users WHERE email = p.owner_email), '') AS owner,
      (SELECT COUNT(*) FROM members WHERE project_id = p.id) AS people
    FROM projects p JOIN members m ON m.project_id = p.id WHERE p.id = ? AND m.email = ? AND p.deleted IS NULL`).get(id, u.email)
  return p ? { ...p, run: RUN } : null
}

// ---------- joining someone else (guest side) ----------
function lanSecret(userId) {
  let s = db.prepare('SELECT lan_secret FROM users WHERE id = ?').get(userId).lan_secret
  if (!s) db.prepare('UPDATE users SET lan_secret = ? WHERE id = ?').run((s = random()), userId)
  return s
}
// discovered LAN projects: one key per network address. Never used for internet hosts
export function lanTicket(user, origin) {
  if (!PRIVATE.test(origin)) return null
  return { email: '', name: user.name, color: user.color, key: hmac(lanSecret(user.id), 'lan ' + origin) }
}
export function parseInvite(link) {
  try {
    const u = new URL(String(link).trim())
    const token = u.hash.match(/^#join=([\w-]{20,64})$/)?.[1]
    return token && (TUNNEL.test(u.origin) || PRIVATE.test(u.origin)) ? { origin: u.origin, token } : null
  } catch { return null }
}
async function ask(origin, body) {
  // a tunnel that has only just started can take a little while to answer, so try for a while
  const until = Date.now() + 45000
  for (;;) {
    let res, failed
    try { res = await web(origin + '/api/lan-join', { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) }) }
    catch (e) { failed = e.cause?.code || e.code || e.message || e.name }
    if ((failed || res.status >= 500) && Date.now() < until) { await new Promise((ok) => setTimeout(ok, 3000)); continue }
    if (failed) throw new Error(`Could not reach the host (${failed}). Check that they are still hosting and that this is their newest code.`)
    const out = await res.json().catch(() => ({}))
    if (!res.ok || !out.user) if (res.status === 530) throw new Error('Cloudflare cannot find the host’s server (530). The host may have stopped, or Cloudflare has not made the address live yet. Try again in a few minutes.')
    if (!res.ok || !out.user) throw new Error(out.error || `Could not join: the address answered ${res.status}, but not as Scripe. Ask the host to click Stop, then Start, and give you a new code.`)
    return out
  }
}
async function rejoin(user, row) {
  const out = await ask(row.url, { key: row.key, name: user.name, color: user.color })
  db.prepare('UPDATE hosts SET run = ? WHERE id = ?').run(out.run ?? null, row.id)
  return { url: row.url, project: row.project, ticket: { email: String(out.user.email), name: user.name, color: user.color, key: row.key } }
}
export async function knock(user, { link, host }) {
  if (link) {
    const code = readCode(link)
    const invite = parseInvite(code ? await lookUp(code) : link)
    if (!invite) throw new Error('That is not a Scripe invite code.')
    const { origin, token } = invite
    // this person has used this link before: come back with their key, without spending another place
    const used = db.prepare('SELECT * FROM hosts WHERE user_id = ? AND invite = ? ORDER BY id DESC').get(user.id, sha(token))
    if (used) {
      db.prepare('UPDATE hosts SET url = ? WHERE id = ?').run(origin, used.id)
      return rejoin(user, { ...used, url: origin })
    }
    // the same key again for the same address, so opening a link twice is not counted as two people
    const key = PRIVATE.test(origin) ? lanTicket(user, origin).key : db.prepare('SELECT key FROM hosts WHERE user_id = ? AND url = ? ORDER BY id DESC').get(user.id, origin)?.key || random()
    const out = await ask(origin, { invite: token, key, name: user.name, color: user.color })
    db.prepare('INSERT INTO hosts (user_id, key, joined, url, project, title, sender, run, invite) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(user.id, key, origin, origin, String(out.project), String(out.title).slice(0, 128), String(out.host).slice(0, 60), out.run ?? null, sha(token))
    return { url: origin, project: String(out.project), ticket: { email: String(out.user.email), name: user.name, color: user.color, key } }
  }
  const row = db.prepare('SELECT * FROM hosts WHERE id = ? AND user_id = ?').get(Number(host), user.id)
  if (!row) throw new Error('That invitation is no longer saved.')
  return rejoin(user, row)
}

// joined projects whose host has not closed their app since, and is sharing right now
export async function joined(userId) {
  const latest = new Map()
  for (const row of db.prepare('SELECT * FROM hosts WHERE user_id = ? AND run IS NOT NULL ORDER BY id DESC').all(userId)) if (!latest.has(row.project)) latest.set(row.project, row)
  const found = await Promise.all([...latest.values()].slice(0, 20).map(async (row) => {
    try {
      const res = await web(row.url + '/api/lan-here', { method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: row.key, project: row.project }), signal: AbortSignal.timeout(6000) })
      const p = await res.json()
      if (!res.ok || p.run !== row.run) return null
      return { hid: row.id, id: row.project, title: String(p.title).slice(0, 128), type: String(p.type || 'Feature').slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '', owner: String(p.owner).slice(0, 80), role: String(p.role), people: Number(p.people) || 1, pages: Number(p.pages) || 1, updated: Number(p.updated) || 0 }
    } catch { return null }
  }))
  return found.filter(Boolean)
}
// hosts joined before that are online at a new address
export async function invites(userId) {
  const rows = db.prepare('SELECT * FROM hosts WHERE user_id = ? ORDER BY id DESC LIMIT 20').all(userId)
  const found = await Promise.all(rows.map(async (row) => {
    const notify = hmac(row.key, 'notify')
    try {
      const res = await web(topic(notify) + '/json?poll=1&since=12h', { signal: AbortSignal.timeout(8000) })
      let latest = null
      for (const line of (await res.text()).split('\n')) {
        try { const m = open(notify, JSON.parse(line).message); if (TUNNEL.test(m.url) && m.project === row.project) latest = m } catch {}
      }
      if (!latest || latest.url === row.joined) return null
      if (!(await web(latest.url + '/api/auth-config', { redirect: 'error', signal: AbortSignal.timeout(6000) })).ok) return null
      db.prepare('UPDATE hosts SET url = ? WHERE id = ?').run(latest.url, row.id)
      return { hid: row.id, url: latest.url, project: row.project, title: String(latest.title).slice(0, 128), from: String(latest.from).slice(0, 60), n: 0 }
    } catch { return null }
  }))
  return found.filter(Boolean)
}
