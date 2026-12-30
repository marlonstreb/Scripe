// Version history and comments.

import { randomUUID } from 'node:crypto'
import { db, canManage } from '../db.js'
import { docToPreview, stateToDoc, liveState, restoreSnapshot } from '../collab.js'
import { app, clean, auth, projectAccess, needEdit, needManage } from '../http.js'

// ----- versions / revision history -----
app.get('/api/projects/:id/versions', auth, projectAccess, (req, res) => {
  const only = req.query.kind === 'manual' ? "AND kind = 'manual'" : ''
  const versions = db.prepare(
    `SELECT id, label, kind, notes, author_name, author_email, created FROM versions WHERE project_id = ? ${only} ORDER BY id DESC LIMIT 500`,
  ).all(req.params.id)
  res.json({ versions })
})

app.post('/api/projects/:id/versions', auth, projectAccess, needEdit, async (req, res) => {
  const label = clean(req.body.label, 120) || 'Saved version'
  const state = await liveState(req.params.id)
  const info = db.prepare(
    "INSERT INTO versions (project_id, label, kind, author_email, author_name, created, data) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(req.params.id, label, req.body.kind === 'backup' ? 'backup' : 'manual', req.user.email, req.user.name, Date.now(), state)
  res.json({ id: info.lastInsertRowid })
})

function getVersion(req) {
  return db.prepare('SELECT * FROM versions WHERE id = ? AND project_id = ?').get(req.params.vid, req.params.id)
}

app.get('/api/projects/:id/versions/:vid', auth, projectAccess, (req, res) => {
  const v = getVersion(req)
  if (!v) return res.status(404).json({ error: 'Version not found.' })
  res.json({ version: { id: v.id, label: v.label, created: v.created, author_name: v.author_name }, ...docToPreview(stateToDoc(v.data)) })
})

app.post('/api/projects/:id/versions/:vid/restore', auth, projectAccess, needEdit, async (req, res) => {
  const v = getVersion(req)
  if (!v) return res.status(404).json({ error: 'Version not found.' })
  const backup = await liveState(req.params.id)
  db.prepare(
    "INSERT INTO versions (project_id, label, kind, author_email, author_name, created, data) VALUES (?, ?, 'backup', ?, ?, ?, ?)",
  ).run(req.params.id, `Before restoring "${v.label}"`, req.user.email, req.user.name, Date.now(), backup)
  await restoreSnapshot(req.params.id, v.data)
  res.json({ ok: true })
})

app.patch('/api/projects/:id/versions/:vid', auth, projectAccess, needEdit, (req, res) => {
  const { label, notes } = req.body
  if (label !== undefined) db.prepare('UPDATE versions SET label = ? WHERE id = ? AND project_id = ?').run(clean(label, 120) || 'Saved version', req.params.vid, req.params.id)
  if (notes !== undefined) db.prepare('UPDATE versions SET notes = ? WHERE id = ? AND project_id = ?').run(clean(notes, 2000), req.params.vid, req.params.id)
  res.json({ ok: true })
})

app.delete('/api/projects/:id/versions/:vid', auth, projectAccess, needManage, (req, res) => {
  db.prepare('DELETE FROM versions WHERE id = ? AND project_id = ?').run(req.params.vid, req.params.id)
  res.json({ ok: true })
})

// ----- comments (everyone with access, including commenters) -----
app.get('/api/projects/:id/comments', auth, projectAccess, (req, res) => {
  res.json({ comments: db.prepare('SELECT * FROM comments WHERE project_id = ? ORDER BY created').all(req.params.id) })
})

const cleanAnchor = (a) => {
  if (!a || typeof a !== 'object') return null
  const s = JSON.stringify(a)
  return s.length <= 4000 ? s : null
}

app.post('/api/projects/:id/comments', auth, projectAccess, (req, res) => {
  const body = clean(req.body.body, 2000)
  if (!body) return res.status(400).json({ error: 'Write a comment first.' })
  const info = db.prepare(
    'INSERT INTO comments (project_id, author_email, author_name, quote, body, anchor, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(req.params.id, req.user.email, req.user.name, clean(req.body.quote, 300), body, cleanAnchor(req.body.anchor), Date.now())
  res.json({ ok: true, id: Number(info.lastInsertRowid) })
})

const repliesOf = (c) => { try { const r = JSON.parse(c.replies || '[]'); return Array.isArray(r) ? r : [] } catch { return [] } }
const findReplies = (req) => db.prepare('SELECT replies FROM comments WHERE id = ? AND project_id = ?').get(req.params.cid, req.params.id)
const saveReplies = (req, list) => db.prepare('UPDATE comments SET replies = ? WHERE id = ? AND project_id = ?').run(JSON.stringify(list), req.params.cid, req.params.id)

app.post('/api/projects/:id/comments/:cid/replies', auth, projectAccess, (req, res) => {
  const c = findReplies(req)
  if (!c) return res.status(404).json({ error: 'Not found.' })
  const body = clean(req.body.body, 2000)
  if (!body) return res.status(400).json({ error: 'Write a reply first.' })
  const list = repliesOf(c)
  if (list.length >= 200) return res.status(400).json({ error: 'This thread is full.' })
  const reply = { id: randomUUID(), author_email: req.user.email, author_name: req.user.name, body, created: Date.now() }
  saveReplies(req, [...list, reply])
  res.json({ ok: true, reply })
})

app.delete('/api/projects/:id/comments/:cid/replies/:rid', auth, projectAccess, (req, res) => {
  const c = findReplies(req)
  const list = c ? repliesOf(c) : []
  const reply = list.find((r) => r.id === req.params.rid)
  if (!reply) return res.status(404).json({ error: 'Not found.' })
  if (reply.author_email !== req.user.email && !canManage(req.role)) return res.status(403).json({ error: 'Not allowed.' })
  saveReplies(req, list.filter((r) => r !== reply))
  res.json({ ok: true })
})

app.patch('/api/projects/:id/comments/:cid', auth, projectAccess, (req, res) => {
  const mine = db.prepare('SELECT author_email FROM comments WHERE id = ? AND project_id = ?').get(req.params.cid, req.params.id)
  if (!mine) return res.status(404).json({ error: 'Not found.' })
  if (req.role === 'reviewer' && mine.author_email !== req.user.email) return res.status(403).json({ error: 'Reviewers can only resolve their own comments.' })
  if (req.body.resolved !== undefined) {
    db.prepare('UPDATE comments SET resolved = ? WHERE id = ? AND project_id = ?').run(req.body.resolved ? 1 : 0, req.params.cid, req.params.id)
  }
  // clients re-attach a comment if its text moved, so any member may refresh the anchor
  const anchor = cleanAnchor(req.body.anchor)
  if (anchor) db.prepare('UPDATE comments SET anchor = ? WHERE id = ? AND project_id = ?').run(anchor, req.params.cid, req.params.id)
  res.json({ ok: true })
})

app.delete('/api/projects/:id/comments/:cid', auth, projectAccess, (req, res) => {
  const c = db.prepare('SELECT author_email FROM comments WHERE id = ? AND project_id = ?').get(req.params.cid, req.params.id)
  if (!c) return res.status(404).json({ error: 'Not found.' })
  if (c.author_email !== req.user.email && !canManage(req.role)) return res.status(403).json({ error: 'Not allowed.' })
  db.prepare('DELETE FROM comments WHERE id = ?').run(req.params.cid)
  res.json({ ok: true })
})
