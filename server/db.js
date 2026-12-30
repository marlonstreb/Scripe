// SQLite storage, sessions, password helpers and permission lookups.

import { randomColor } from '../shared/palette.js'
import { DatabaseSync } from 'node:sqlite'
import crypto from 'node:crypto'
import bcrypt from 'bcryptjs'
import fs from 'node:fs'
import path from 'node:path'
import { canEdit, canManage, PROJECT_TYPES } from '../shared/roles.js'
export { canEdit, canManage, PROJECT_TYPES }

const dataDir = process.env.DATA_DIR || path.resolve('data')
fs.mkdirSync(dataDir, { recursive: true })
// Upgrading from the old name: carry the existing database over so no projects are lost.
// The -wal file can hold the newest changes, so it goes along, and the database itself goes last: if this is
// interrupted, it runs again.
if (!fs.existsSync(path.join(dataDir, 'scripe.db'))) {
  for (const ext of ['-wal', '-shm', '']) {
    const old = path.join(dataDir, 'scriptio.db' + ext)
    if (fs.existsSync(old)) fs.renameSync(old, path.join(dataDir, 'scripe.db' + ext))
  }
}
export const db = new DatabaseSync(path.join(dataDir, 'scripe.db'))
db.exec('PRAGMA journal_mode = WAL')
db.exec('PRAGMA foreign_keys = ON')

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  pass_hash TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  owner_email TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS members (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  invited_by TEXT,
  created INTEGER NOT NULL,
  PRIMARY KEY (project_id, email)
);
CREATE INDEX IF NOT EXISTS members_email ON members(email);
CREATE TABLE IF NOT EXISTS docs (
  project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
  data BLOB NOT NULL,
  updated INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS versions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  kind TEXT NOT NULL,
  author_email TEXT,
  author_name TEXT,
  created INTEGER NOT NULL,
  data BLOB NOT NULL
);
CREATE INDEX IF NOT EXISTS versions_project ON versions(project_id, created);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  author_email TEXT NOT NULL,
  author_name TEXT NOT NULL,
  quote TEXT,
  body TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS comments_project ON comments(project_id, created);
`)

// ---------- small migrations for databases created by earlier versions ----------
function addColumn(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all()
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`)
}
addColumn('users', 'seen_day', 'INTEGER') // last day this person used the app
addColumn('users', 'color', 'TEXT') // how this person appears to others in documents
addColumn('users', 'prev_day', 'INTEGER') // the day they used it before that
addColumn('comments', 'anchor', 'TEXT') // JSON: where in the script the comment is attached
addColumn('comments', 'replies', 'TEXT') // JSON list of replies; travels with its comment into .scripe files
addColumn('versions', 'notes', 'TEXT') // short notes people write about a saved revision
addColumn('members', 'opened', 'INTEGER') // last time this person opened the project (for the home page)
addColumn('projects', 'type', "TEXT NOT NULL DEFAULT 'Feature'") // Feature, Short film, ...
addColumn('members', 'starred', 'INTEGER')
addColumn('projects', 'lan', 'TEXT') // LAN sharing: NULL (off), 'invited', 'editor' or 'reviewer'
addColumn('members', 'color', 'TEXT') // this person's colour for the project card on the home page
addColumn('projects', 'pages', 'INTEGER') // script length for project cards
addColumn('projects', 'color', 'TEXT') // card colour, shared by everyone on the project
addColumn('projects', 'cover', 'TEXT') // card photo (a row in images), shared by everyone on the project
addColumn('projects', 'deleted', 'INTEGER') // when it was moved to the trash (null = not deleted)
addColumn('projects', 'deleted_by', 'TEXT')
addColumn('members', 'cover', 'TEXT')  // old per-person photo, only read once to carry it over
addColumn('users', 'accent', 'TEXT')
addColumn('users', 'lan_secret', 'TEXT') // this computer's proof of who is joining elsewhere
addColumn('users', 'lan_key', 'TEXT')
addColumn('users', 'avatar', 'BLOB')
addColumn('users', 'avatar_mime', 'TEXT')
addColumn('users', 'google_picture', 'TEXT') // unused until Google sign-in exists
addColumn('sessions', 'expires', 'INTEGER')
addColumn('users', 'google_sub', 'TEXT')
addColumn('users', 'egg', 'INTEGER') // entered the Konami code
db.exec('CREATE TABLE IF NOT EXISTS resets (hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL)')
// invitations not yet accepted (web). Invited addresses nobody had signed up with become pending
if (!db.prepare('PRAGMA table_info(members)').all().some((c) => c.name === 'pending')) {
  db.exec('ALTER TABLE members ADD COLUMN pending INTEGER; ALTER TABLE members ADD COLUMN invite TEXT')
  if (!process.env.DESKTOP) db.exec("UPDATE members SET pending = 1 WHERE role != 'owner' AND email NOT IN (SELECT email FROM users)")
}
db.exec(`UPDATE members SET role = 'reviewer' WHERE role = 'commenter'`)
db.exec(`UPDATE projects SET color = (SELECT m.color FROM members m WHERE m.project_id = projects.id AND m.role = 'owner') WHERE color IS NULL`)
db.exec(`UPDATE projects SET cover = (SELECT m.cover FROM members m WHERE m.project_id = projects.id AND m.role = 'owner') WHERE cover IS NULL`)
db.exec(`CREATE TABLE IF NOT EXISTS activity (
  email TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (email, day)
)`)
db.exec(`CREATE TABLE IF NOT EXISTS images (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  mime TEXT NOT NULL,
  data BLOB NOT NULL,
  created INTEGER NOT NULL
)`)
db.exec(`CREATE TABLE IF NOT EXISTS worktime (
  email TEXT NOT NULL,
  project_id TEXT NOT NULL,
  writing INTEGER NOT NULL DEFAULT 0,
  thinking INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (email, project_id)
)`)

// every project has a colour: give one to any made before that was so
for (const p of db.prepare('SELECT id FROM projects WHERE color IS NULL').all()) db.prepare('UPDATE projects SET color = ? WHERE id = ?').run(randomColor(), p.id)


// ---------- password + session helpers ----------
export const hashPassword = (password) => bcrypt.hashSync(password, 12)
// accounts made before bcrypt use "salt:hash" scrypt; they are upgraded at their next login
export function checkPassword(password, stored) {
  if (!stored.includes(':')) return bcrypt.compareSync(password, stored)
  const [saltHex, hashHex] = stored.split(':')
  return crypto.timingSafeEqual(crypto.scryptSync(password, Buffer.from(saltHex, 'hex'), 64), Buffer.from(hashHex, 'hex'))
}

export function createSession(userId, remember) {
  const token = crypto.randomBytes(32).toString('hex')
  // without "keep me logged in" the browser drops the cookie on close; the server also expires it after a day
  db.prepare('INSERT INTO sessions (token, user_id, created, expires) VALUES (?, ?, ?, ?)').run(token, userId, Date.now(), Date.now() + (remember === 'always' ? 90 : remember ? 8 : 1) * 86400000)
  return token
}

export function userForToken(token) {
  if (!token) return null
  const user = db
    .prepare('SELECT u.id, u.email, u.name, u.color FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires > ?')
    .get(token, Date.now())
  // accounts made before account colours keep the one worked out from their email
  return user ? { ...user, color: user.color || emailColour(user.email) } : null
}

// a random hue that white text reads on
export function randomColour(hue = Math.random() * 360) {
  return '#' + [5, 3, 1].map((n) => {
    const k = (n + hue / 60) % 6
    return Math.round(255 * 0.6 * (1 - 0.48 * Math.max(0, Math.min(k, 4 - k, 1)))).toString(16).padStart(2, '0')
  }).join('')
}

// ---------- roles ----------

export function roleFor(projectId, email) {
  const row = db.prepare('SELECT m.role FROM members m JOIN projects p ON p.id = m.project_id WHERE m.project_id = ? AND m.email = ? AND m.pending IS NULL AND p.deleted IS NULL').get(projectId, email)
  return row ? row.role : null
}
// role in a project that is in the trash (only owner-level people can see these)
export function trashRoleFor(projectId, email) {
  const row = db.prepare('SELECT m.role FROM members m JOIN projects p ON p.id = m.project_id WHERE m.project_id = ? AND m.email = ? AND m.pending IS NULL AND p.deleted IS NOT NULL').get(projectId, email)
  return row ? row.role : null
}
export const canSuggest = (role) => role === 'reviewer'

// ---------- guests (desktop hosting) ----------
export const GUEST_DOMAIN = '@scripe.guest'
export const isGuest = (email) => String(email).endsWith(GUEST_DOMAIN)
export const hosted = new Set() // projects open to the internet right now
// may this account use this project over this kind of connection ('local', 'lan' or 'tunnel')?
export function reach(email, projectId, via) {
  if (!process.env.DESKTOP) return !isGuest(email)
  if (via === 'local') return !isGuest(email)
  if (!isGuest(email)) return false
  if (via === 'tunnel') return hosted.has(projectId)
  return via === 'lan' && !!db.prepare('SELECT lan FROM projects WHERE id = ?').get(projectId)?.lan
}

function emailColour(email) {
  let h = 0
  for (const c of email) h = (h * 31 + c.charCodeAt(0)) % 360
  return randomColour(h)
}

export function colorFor(email) {
  return db.prepare('SELECT color FROM users WHERE email = ?').get(email)?.color || emailColour(email)
}
