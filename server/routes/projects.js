// Writing streaks, the project list, time tracking, stars and colors.

import crypto from 'node:crypto'
import * as Y from 'yjs'
import { db, PROJECT_TYPES, reach } from '../db.js'
import { randomColor } from '../../shared/palette.js'
import { pagesOf, stateToDoc, hocuspocus } from '../collab.js'
import { app, clean, auth, projectAccess, needEdit } from '../http.js'

// ----- writing streaks: a day counts once the person has typed in a script that day (days are the person's own local dates) -----
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const dayNum = (s) => { const [y, m, d] = s.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000) }
app.post('/api/activity', auth, (req, res) => {
  const day = String(req.body?.day || '')
  if (!DAY_RE.test(day) || Math.abs(dayNum(day) - Math.floor(Date.now() / 86400000)) > 2) return res.status(400).json({ error: 'Bad day.' })
  db.prepare('INSERT OR IGNORE INTO activity (email, day) VALUES (?, ?)').run(req.user.email, day)
  res.json({ ok: true })
})
app.get('/api/streak', auth, (req, res) => {
  const today = String(req.query.today || '')
  if (!DAY_RE.test(today)) return res.status(400).json({ error: 'Bad day.' })
  const have = new Set(db.prepare('SELECT day FROM activity WHERE email = ?').all(req.user.email).map((r) => dayNum(r.day)))
  let d = dayNum(today), streak = 0
  if (!have.has(d)) d -= 1            // today is not written yet: the streak is still alive if yesterday was written
  while (have.has(d)) { streak++; d-- }
  const seen = db.prepare('SELECT seen_day, prev_day FROM users WHERE id = ?').get(req.user.id)
  res.json({ streak, today: have.has(dayNum(today)), away: seen.prev_day ? seen.seen_day - seen.prev_day : 0 })
})

app.get('/api/projects', auth, (req, res) => {
  const rows = db.prepare(
    `SELECT p.id, p.title, p.type, p.pages, p.owner_email, p.created, p.updated, p.color, p.cover, m.opened, m.role, m.starred,
       COALESCE((SELECT name FROM users WHERE email = p.owner_email), p.owner_email) AS owner_name,
       COALESCE(m.opened, p.created) AS recent,
       (SELECT COUNT(*) FROM members WHERE project_id = p.id) AS people
     FROM projects p JOIN members m ON m.project_id = p.id
     WHERE m.email = ? AND m.pending IS NULL AND p.deleted IS NULL ORDER BY recent DESC`,
  ).all(req.user.email).filter((r) => reach(req.user.email, r.id, req.via))
  // older projects have no stored page count yet: work it out once from the saved script
  for (const r of rows) {
    if (r.pages != null) continue
    const d = db.prepare('SELECT data FROM docs WHERE project_id = ?').get(r.id)
    r.pages = d ? pagesOf(stateToDoc(d.data)) : 1
    db.prepare('UPDATE projects SET pages = ? WHERE id = ?').run(r.pages, r.id)
  }
  res.json({ projects: rows })
})

app.post('/api/projects', auth, async (req, res) => {
  const id = crypto.randomBytes(9).toString('base64url')
  const now = Date.now()
  const title = clean(req.body.title, 128) || 'Untitled project'
  const type = PROJECT_TYPES.includes(req.body.type) ? req.body.type : 'Feature'
  db.prepare('INSERT INTO projects (id, title, type, owner_email, created, updated, color) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, title, type, req.user.email, now, now, randomColor())
  db.prepare("INSERT INTO members (project_id, email, role, created) VALUES (?, ?, 'owner', ?)").run(id, req.user.email, now)
  // the script title starts as a copy of the project name, then the two are independent
  if (title !== 'Untitled project') {
    const conn = await hocuspocus.openDirectConnection(id)
    await conn.transact((doc) => doc.getMap('titlepage').set('title', new Y.Text(title)))
    await conn.disconnect()
  }
  res.json({ id })
})

app.get('/api/projects/:id', auth, projectAccess, (req, res) => {
  // background checks (?poll=1) are not the person opening the project
  if (!req.query.poll) db.prepare('UPDATE members SET opened = ? WHERE project_id = ? AND email = ?').run(Date.now(), req.params.id, req.user.email)
  const project = db.prepare('SELECT id, title, type, pages, owner_email, created, updated FROM projects WHERE id = ?').get(req.params.id)
  const members = db.prepare(
    'SELECT m.email, m.role, m.pending, u.name FROM members m LEFT JOIN users u ON u.email = m.email WHERE m.project_id = ? ORDER BY m.created',
  ).all(req.params.id)
  res.json({ project, role: req.role, members, me: req.user })
})

// ----- writing / thinking time (milliseconds), per person per project -----
app.get('/api/projects/:id/time', auth, projectAccess, (req, res) => {
  res.json(db.prepare('SELECT writing, thinking FROM worktime WHERE email = ? AND project_id = ?').get(req.user.email, req.params.id) || { writing: 0, thinking: 0 })
})
app.post('/api/projects/:id/time', auth, projectAccess, (req, res) => {
  const ms = (v) => Math.min(3600000, Math.max(0, Math.round(Number(v) || 0))) // the client adds what is new since its last save
  db.prepare('INSERT INTO worktime (email, project_id, writing, thinking) VALUES (?, ?, ?, ?) ON CONFLICT (email, project_id) DO UPDATE SET writing = writing + excluded.writing, thinking = thinking + excluded.thinking')
    .run(req.user.email, req.params.id, ms(req.body.writing), ms(req.body.thinking))
  res.json({ ok: true })
})

app.patch('/api/projects/:id/star', auth, projectAccess, (req, res) => {
  db.prepare('UPDATE members SET starred = ? WHERE project_id = ? AND email = ?').run(req.body.starred ? 1 : 0, req.params.id, req.user.email)
  res.json({ ok: true })
})

app.patch('/api/projects/:id/color', auth, projectAccess, needEdit, (req, res) => {
  const c = req.body.color
  const color = typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null
  if (!color) return res.status(400).json({ error: 'Pick a color.' })
  db.prepare('UPDATE projects SET color = ? WHERE id = ?').run(color, req.params.id)
  res.json({ ok: true })
})
