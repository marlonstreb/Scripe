// The Express app plus the validation, sign-in and permission helpers routes share.

import express from 'express'
import { db, createSession, userForToken, roleFor, canEdit, canManage, isGuest, reach } from './db.js'

// ---------- Express API ----------
export const app = express()
app.set('trust proxy', 'loopback') // real visitor IPs behind Caddy
app.disable('x-powered-by')
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "frame-ancestors 'none'; object-src 'none'; base-uri 'self'" })
  // desktop: a website that points its own domain name at this computer is turned away
  if (process.env.DESKTOP && !req.socket.tunnel && !/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?$/.test(req.headers.host || '')) return res.status(403).end()
  next()
})
app.use(express.json({ limit: '1mb' }))

export const clean = (s, n = 200) => String(s ?? '').trim().slice(0, n)
export const normEmail = (e) => clean(e, 200).toLowerCase()
export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)

export const isLocal = (req) => !req.socket.tunnel && ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)

export const viaOf = (req) => (req.socket.tunnel ? 'tunnel' : isLocal(req) ? 'local' : 'lan')
// all a guest may reach: their own profile and the projects they were let into
const guestMayUse = (req) => /^\/api\/(me|logout|activity|streak)(\/|$)/i.test(req.path) || /^\/api\/projects\/[^/]+/i.test(req.path) || (req.method === 'GET' && req.path === '/api/projects')

export function auth(req, res, next) {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '')
  const user = userForToken(token)
  if (!user) return res.status(401).json({ error: 'Please sign in.' })
  const via = viaOf(req), guest = isGuest(user.email)
  // over the network, a desktop host accepts guests only, never the accounts on this computer
  if (process.env.DESKTOP && guest === (via === 'local')) return res.status(401).json({ error: 'Please sign in.' })
  if (guest && !guestMayUse(req)) return res.status(403).json({ error: 'Guests can’t do that.' })
  req.user = user
  req.via = via
  // guests on the network join the projects that are open to everyone on the LAN
  if (guest && via === 'lan') db.prepare(
    "INSERT OR IGNORE INTO members (project_id, email, role, invited_by, created) SELECT id, ?, lan, 'lan', ? FROM projects WHERE lan IN ('editor', 'reviewer') AND deleted IS NULL",
  ).run(user.email, Date.now())
  const day = Math.floor(Date.now() / 864e5)
  db.prepare('UPDATE users SET prev_day = seen_day, seen_day = ? WHERE id = ? AND seen_day IS NOT ?').run(day, user.id, day)
  next()
}

export function projectAccess(req, res, next) {
  const role = roleFor(req.params.id, req.user.email)
  if (!role || !reach(req.user.email, req.params.id, req.via)) return res.status(404).json({ error: 'Project not found.' })
  req.role = role
  next()
}
export const needEdit = (req, res, next) => (canEdit(req.role) ? next() : res.status(403).json({ error: 'You need editor access.' }))
export const needManage = (req, res, next) => (canManage(req.role) ? next() : res.status(403).json({ error: 'Only owners and co-owners can do that.' }))

// attempts per key in a 15 minute window
export const attempts = new Map()
const WINDOW = 15 * 60 * 1000
export function limited(res, key, max) {
  const a = attempts.get(key)
  if (!a || Date.now() - a.start > WINDOW || a.count < max) return false
  const mins = Math.ceil((a.start + WINDOW - Date.now()) / 60000)
  res.status(429).json({ error: `Too many attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` })
  return true
}
export function count(key) {
  const a = attempts.get(key)
  if (!a || Date.now() - a.start > WINDOW) attempts.set(key, { count: 1, start: Date.now() })
  else a.count++
}
export const badPassword = (p) => (p.length < 8 ? 'Password must be at least 8 characters.' : Buffer.byteLength(p) > 72 ? 'Password is too long (72 characters at most).' : null)
export const signIn = (res, u, remember) => res.json({ token: createSession(u.id, remember), user: { email: u.email, name: u.name } })
