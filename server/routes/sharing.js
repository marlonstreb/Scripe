// Project settings, trash and members.

import crypto from 'node:crypto'
import { db, roleFor, trashRoleFor, canManage, canEdit, canSuggest, isGuest, PROJECT_TYPES } from '../db.js'
import { APP_URL } from '../config.js'
import { sendInviteEmail } from '../mail.js'
import { hocuspocus } from '../collab.js'
import { app, clean, normEmail, validEmail, auth, projectAccess, needManage, isLocal, limited, count } from '../http.js'
import { refresh, addresses } from '../lan.js'
import { hostState, setHost, warm, invites, knock, joined, createInvite, guestList, cancelInvites, forgetGuest, dropGuests } from '../host.js'

app.patch('/api/projects/:id', auth, projectAccess, needManage, (req, res) => {
  if (req.body.type !== undefined) {
    if (!PROJECT_TYPES.includes(req.body.type)) return res.status(400).json({ error: 'Unknown project type.' })
    db.prepare('UPDATE projects SET type = ? WHERE id = ?').run(req.body.type, req.params.id)
  }
  if (req.body.title !== undefined) {
    const title = clean(req.body.title, 128)
    if (!title) return res.status(400).json({ error: 'Title required.' })
    db.prepare('UPDATE projects SET title = ? WHERE id = ?').run(title, req.params.id)
  }
  res.json({ ok: true })
})

// Deleting moves the project to the trash of every owner and co-owner; nothing is erased until it is deleted from there.
app.delete('/api/projects/:id', auth, projectAccess, needManage, async (req, res) => {
  db.prepare('UPDATE projects SET deleted = ?, deleted_by = ? WHERE id = ?').run(Date.now(), req.user.email, req.params.id)
  // stop sharing it too: in the trash there is no Stop button, and restoring must not put it back online
  if (hostState(req.params.id).on) await setHost(req.params.id, false)
  cancelInvites(req.params.id)
  db.prepare('UPDATE projects SET lan = NULL WHERE id = ?').run(req.params.id)
  db.prepare("DELETE FROM members WHERE project_id = ? AND invited_by = 'lan'").run(req.params.id)
  refresh()
  await hocuspocus.closeConnections?.(req.params.id)
  res.json({ ok: true })
})

app.get('/api/trash', auth, (req, res) => {
  const rows = db.prepare(
    `SELECT p.id, p.title, p.type, p.pages, p.deleted, p.deleted_by, m.role,
       COALESCE((SELECT name FROM users WHERE email = p.owner_email), p.owner_email) AS owner_name,
       COALESCE((SELECT name FROM users WHERE email = p.deleted_by), p.deleted_by) AS deleted_by_name,
       (SELECT COUNT(*) FROM members WHERE project_id = p.id) AS people
     FROM projects p JOIN members m ON m.project_id = p.id
     WHERE m.email = ? AND m.pending IS NULL AND m.role IN ('owner', 'coowner') AND p.deleted IS NOT NULL ORDER BY p.deleted DESC`,
  ).all(req.user.email)
  res.json({ projects: rows })
})
function trashAccess(req, res, next) {
  const role = trashRoleFor(req.params.id, req.user.email)
  if (!role || !canManage(role)) return res.status(404).json({ error: 'Project not found in the trash.' })
  next()
}
app.post('/api/trash/:id/restore', auth, trashAccess, (req, res) => {
  db.prepare('UPDATE projects SET deleted = NULL, deleted_by = NULL WHERE id = ?').run(req.params.id)
  res.json({ ok: true })
})
app.delete('/api/trash/:id', auth, trashAccess, (req, res) => {
  db.prepare('DELETE FROM projects WHERE id = ? AND deleted IS NOT NULL').run(req.params.id)
  res.json({ ok: true })
})

// apply a permission change to connections that are already open
function applyAccess(id, email) {
  const role = roleFor(id, email)
  for (const c of hocuspocus.documents.get(id)?.getConnections() || []) {
    if (c.context?.user?.email !== email) continue
    if (role) { c.readOnly = !(canEdit(role) || canSuggest(role)); c.context.user.role = role }
    else c.close()
  }
}

// ----- sharing -----
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex')
// On the web, sharing makes a pending invitation that only the holder of its link can accept.
app.post('/api/projects/:id/members', auth, projectAccess, needManage, async (req, res) => {
  const email = normEmail(req.body.email)
  const role = String(req.body.role)
  if (!validEmail(email) || isGuest(email)) return res.status(400).json({ error: 'Enter a valid email.' })
  if (!['coowner', 'editor', 'reviewer'].includes(role)) return res.status(400).json({ error: 'Bad role.' })
  const existing = db.prepare('SELECT role, pending FROM members WHERE project_id = ? AND email = ?').get(req.params.id, email)
  if (existing?.role === 'owner') return res.status(400).json({ error: 'That person owns the project.' })
  if (limited(res, 'share ' + req.user.id, 60)) return
  count('share ' + req.user.id)
  // already in (or desktop, where accounts are local to this computer): only the role changes
  const token = !process.env.DESKTOP && (!existing || existing.pending) ? crypto.randomBytes(24).toString('base64url') : null
  db.prepare(
    'INSERT INTO members (project_id, email, role, invited_by, created, pending, invite) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(project_id, email) DO UPDATE SET role = excluded.role, invited_by = excluded.invited_by, created = excluded.created, pending = excluded.pending, invite = excluded.invite',
  ).run(req.params.id, email, role, req.user.email, Date.now(), token ? 1 : null, token && sha(token))
  applyAccess(req.params.id, email)
  const title = db.prepare('SELECT title FROM projects WHERE id = ?').get(req.params.id).title
  const link = token ? `${APP_URL}/#/invite/${token}` : null
  const emailed = link ? await sendInviteEmail(email, title, req.user.name, role, link) : false
  res.json({ ok: true, emailed, link, desktop: !!process.env.DESKTOP })
})
app.post('/api/accept', auth, (req, res) => {
  const row = db.prepare('SELECT m.project_id, m.email FROM members m JOIN projects p ON p.id = m.project_id WHERE m.invite = ? AND m.pending = 1 AND m.created > ? AND p.deleted IS NULL').get(sha(String(req.body.token || '')), Date.now() - 14 * 864e5)
  if (!row) return res.status(404).json({ error: 'That invite link has been used or has expired. Ask for a new one.' })
  if (row.email !== req.user.email) return res.status(403).json({ error: 'This invite is for a different email address. Sign in with the address it was sent to.' })
  db.prepare('UPDATE members SET pending = NULL, invite = NULL WHERE project_id = ? AND email = ?').run(row.project_id, row.email)
  res.json({ id: row.project_id })
})

app.patch('/api/projects/:id/members', auth, projectAccess, needManage, (req, res) => {
  const email = normEmail(req.body.email)
  const role = String(req.body.role)
  if (!['coowner', 'editor', 'reviewer'].includes(role)) return res.status(400).json({ error: 'Bad role.' })
  if (roleFor(req.params.id, email) === 'owner') return res.status(400).json({ error: "The owner's role can't change." })
  if (isGuest(email) && role === 'coowner') return res.status(400).json({ error: 'Guests can be editors or reviewers.' })
  db.prepare('UPDATE members SET role = ? WHERE project_id = ? AND email = ?').run(role, req.params.id, email)
  applyAccess(req.params.id, email)
  res.json({ ok: true })
})

app.delete('/api/projects/:id/members', auth, projectAccess, (req, res) => {
  const email = normEmail(req.body.email)
  const leavingSelf = email === req.user.email
  if (!leavingSelf && !canManage(req.role)) return res.status(403).json({ error: 'Not allowed.' })
  if (roleFor(req.params.id, email) === 'owner') return res.status(400).json({ error: "The owner can't be removed." })
  db.prepare('DELETE FROM members WHERE project_id = ? AND email = ?').run(req.params.id, email)
  applyAccess(req.params.id, email)
  forgetGuest(email)
  res.json({ ok: true })
})

// ----- LAN sharing (only from the desktop app on the host computer) -----
const hostOnly = (req, res, next) => (process.env.DESKTOP && isLocal(req) ? next() : res.status(403).json({ error: 'LAN sharing is managed on the host computer.' }))
const lanState = (id) => { const p = db.prepare('SELECT lan, lan_forget FROM projects WHERE id = ?').get(id); return { lan: p.lan, remember: !p.lan_forget, addresses: addresses() } }
app.get('/api/projects/:id/lan', auth, projectAccess, needManage, hostOnly, (req, res) => res.json(lanState(req.params.id)))
app.put('/api/projects/:id/lan', auth, projectAccess, needManage, hostOnly, async (req, res) => {
  if (req.body.remember !== undefined) db.prepare('UPDATE projects SET lan_forget = ? WHERE id = ?').run(req.body.remember ? 0 : 1, req.params.id)
  if (req.body.lan === undefined) return res.json(lanState(req.params.id))
  // on the network is simply on or off: anyone may join, as a reviewer until the owner says otherwise
  const lan = req.body.lan ? 'reviewer' : null
  db.prepare('UPDATE projects SET lan = ? WHERE id = ?').run(lan, req.params.id)
  const guests = db.prepare("SELECT email FROM members WHERE project_id = ? AND invited_by = 'lan'").all(req.params.id)
  db.prepare("DELETE FROM members WHERE project_id = ? AND invited_by = 'lan'").run(req.params.id)
  // open-to-anyone settings put guests straight back with the new role; otherwise they are disconnected
  if (lan) for (const g of guests) db.prepare("INSERT OR IGNORE INTO members (project_id, email, role, invited_by, created) VALUES (?, ?, ?, 'lan', ?)").run(req.params.id, g.email, lan, Date.now())
  for (const g of guests) applyAccess(req.params.id, g.email)
  refresh()
  dropGuests(req.params.id)
  res.json(lanState(req.params.id))
})

// ----- hosting to the internet -----
app.get('/api/projects/:id/host', auth, projectAccess, needManage, hostOnly, (req, res) => res.json(hostState(req.params.id)))
app.post('/api/projects/:id/host/warm', auth, projectAccess, needManage, hostOnly, (req, res) => { warm(); res.json({ ok: true }) })
app.put('/api/projects/:id/host', auth, projectAccess, needManage, hostOnly, async (req, res) => {
  try { res.json(await setHost(req.params.id, !!req.body.on)) } catch (e) { res.status(502).json({ error: e.message }) }
})
app.get('/api/projects/:id/guests', auth, projectAccess, needManage, hostOnly, (req, res) => res.json(guestList(req.params.id)))
app.post('/api/projects/:id/guests', auth, projectAccess, needManage, hostOnly, async (req, res) => {
  const uses = [1, 2, 3, 4].includes(req.body.uses) ? req.body.uses : 1
  try {
    const code = await createInvite(req.params.id, uses)
    if (!code) return res.status(400).json({ error: 'Turn on Host to server first.' })
    res.json({ code })
  } catch (e) { res.status(502).json({ error: e.message }) }
})
app.delete('/api/projects/:id/guests', auth, projectAccess, needManage, hostOnly, (req, res) => { cancelInvites(req.params.id); res.json(guestList(req.params.id)) })
// "Live" means other people can be in the project. Desktop: it is hosted or on the LAN. Web: it is shared.
app.get('/api/projects/:id/live', auth, projectAccess, (req, res) => res.json({ live: process.env.DESKTOP
  ? hostState(req.params.id).on || !!db.prepare('SELECT lan FROM projects WHERE id = ?').get(req.params.id).lan
  : db.prepare('SELECT COUNT(*) AS n FROM members WHERE project_id = ?').get(req.params.id).n > 1 }))
app.post('/api/knock', auth, async (req, res) => {
  if (!process.env.DESKTOP || !isLocal(req)) return res.status(403).end()
  try { res.json(await knock(req.user, req.body)) } catch (e) { res.status(502).json({ error: e.name === 'TypeError' || e.name === 'TimeoutError' ? 'Could not reach the host.' : e.message }) }
})
app.get('/api/joined', auth, async (req, res) => {
  if (!process.env.DESKTOP || !isLocal(req)) return res.json([])
  res.json(await joined(req.user.id).catch(() => []))
})
app.get('/api/invites', auth, async (req, res) => {
  if (!process.env.DESKTOP || !isLocal(req)) return res.json([])
  res.json(await invites(req.user.id).catch(() => []))
})

// ----- transfer ownership: the owner hands the project to a co-owner -----
app.post('/api/projects/:id/transfer', auth, projectAccess, (req, res) => {
  const email = normEmail(req.body.email)
  if (req.role !== 'owner') return res.status(403).json({ error: 'Only the owner can transfer ownership.' })
  if (roleFor(req.params.id, email) !== 'coowner') return res.status(400).json({ error: 'Make them a co-owner first.' })
  if (!db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(400).json({ error: 'They need to sign up first.' })
  const set = db.prepare('UPDATE members SET role = ?, invited_by = ? WHERE project_id = ? AND email = ?')
  db.exec('BEGIN')
  try {
    set.run('owner', req.user.email, req.params.id, email)
    set.run('coowner', email, req.params.id, req.user.email)
    db.prepare('UPDATE projects SET owner_email = ? WHERE id = ?').run(email, req.params.id)
    db.exec('COMMIT')
  } catch (e) { db.exec('ROLLBACK'); throw e }
  res.json({ ok: true })
})
