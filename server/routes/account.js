// Sign-up, sign-in, password reset and the signed-in user.

import { admit, lanTicket, presence } from '../host.js'
import crypto from 'node:crypto'
import { OAuth2Client } from 'google-auth-library'
import { db, hashPassword, checkPassword, randomColour } from '../db.js'
import { APP_URL } from '../config.js'
import { mailer } from '../mail.js'
import { closeLive } from '../collab.js'
import { app, clean, normEmail, validEmail, auth, attempts, limited, count, badPassword, signIn, viaOf } from '../http.js'

// Desktop app: a local account with no sign-up. Refused for anyone coming over the network.
app.post('/api/offline', (req, res) => {
  const local = ['127.0.0.1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress) && req.hostname === '127.0.0.1'
  if (!process.env.DESKTOP || !local) return res.status(403).json({ error: 'Offline mode only works on this computer.' })
  const email = 'offline@scripe.local'
  let u = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(email)
  if (!u) {
    db.prepare('INSERT INTO users (email, name, pass_hash, created, color) VALUES (?, ?, ?, ?, ?)').run(email, 'Me', hashPassword(crypto.randomBytes(32).toString('hex')), Date.now(), randomColour())
    u = db.prepare('SELECT id, email, name FROM users WHERE email = ?').get(email)
  }
  signIn(res, u, 'always')
})

const onThisPc = (req) => process.env.DESKTOP && req.via === 'local' && req.hostname === '127.0.0.1'
// on the desktop, accounts and passwords are only ever used on this computer
const localOnly = (req, res, next) => (process.env.DESKTOP && viaOf(req) !== 'local' ? res.status(403).json({ error: 'Ask the host for an invite code.' }) : next())
app.use(['/api/register', '/api/login', '/api/google', '/api/forgot', '/api/reset'], localOnly)

// finding a project on the LAN: the key this computer uses with that network address
app.post('/api/lan-ticket', auth, (req, res) => {
  if (req.user.email === 'offline@scripe.local' || !req.user.name?.trim()) return res.status(403).json({ error: 'Sign in with a named account to join.' })
  const ticket = onThisPc(req) && lanTicket(req.user, String(req.body.host))
  if (!ticket) return res.status(403).json({ error: 'Only the desktop app can do that.' })
  res.json(ticket)
})

// the host's side: an invite link lets a guest in, their key brings them back
app.post('/api/lan-join', (req, res) => {
  if (!process.env.DESKTOP || viaOf(req) === 'local') return res.status(403).json({ error: 'Nothing is shared here.' })
  if (limited(res, 'lan ' + req.ip, 30)) return
  count('lan ' + req.ip)
  const out = admit(viaOf(req), req.body || {})
  if (out.error) return res.status(out.status).json({ error: out.error })
  res.json(out)
})

// a guest's computer asking whether their project is still open
app.post('/api/lan-here', (req, res) => {
  const out = process.env.DESKTOP && viaOf(req) !== 'local' ? presence(viaOf(req), req.body || {}) : null
  if (!out) return res.status(404).json({ error: 'Not open.' })
  res.json(out)
})

app.post('/api/register', (req, res) => {
  const email = normEmail(req.body.email)
  const name = clean(req.body.name, 60)
  const password = String(req.body.password || '')
  if (limited(res, 'reg ' + req.ip, 10)) return
  if (!validEmail(email) || /@scripe\.(guest|local)$/.test(email)) return res.status(400).json({ error: 'Enter a valid email.' })
  if (!name) return res.status(400).json({ error: 'Enter your name.' })
  if (badPassword(password)) return res.status(400).json({ error: badPassword(password) })
  count('reg ' + req.ip)
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'That email already has an account. Try logging in.' })
  const info = db.prepare('INSERT INTO users (email, name, pass_hash, created, color) VALUES (?, ?, ?, ?, ?)').run(email, name, hashPassword(password), Date.now(), randomColour())
  signIn(res, { id: info.lastInsertRowid, email, name }, req.body.remember)
})

app.post('/api/login', (req, res) => {
  const email = normEmail(req.body.email)
  const password = String(req.body.password || '')
  const key = `login ${req.ip} ${email}`
  if (limited(res, key, 8) || limited(res, 'login ' + req.ip, 30)) return
  const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
  if (!u || !checkPassword(password, u.pass_hash)) {
    count(key); count('login ' + req.ip)
    return res.status(401).json({ error: 'Wrong email or password.' })
  }
  attempts.delete(key)
  if (u.pass_hash.includes(':') && Buffer.byteLength(password) <= 72) db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), u.id)
  signIn(res, u, req.body.remember)
})

const googleId = process.env.GOOGLE_CLIENT_ID || ''
const google = new OAuth2Client()
app.get('/api/auth-config', (req, res) => res.json({ googleClientId: googleId }))
app.post('/api/google', async (req, res) => {
  let p
  try { p = (await google.verifyIdToken({ idToken: String(req.body.credential || ''), audience: googleId || 'unset' })).getPayload() } catch { p = null }
  if (!p?.email_verified) return res.status(401).json({ error: 'Google sign-in failed. Try again.' })
  const email = normEmail(p.email)
  let u = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(p.sub)
  if (!u) {
    u = db.prepare('SELECT * FROM users WHERE email = ?').get(email)
    // Google only vouches for ownership of Gmail and Workspace addresses
    if (u && !(email.endsWith('@gmail.com') || p.hd)) return res.status(409).json({ error: 'That email already has an account. Log in with your password.' })
    if (u) {
      // sign-up doesn't verify emails, so drop any password and sessions made before the real owner arrived
      db.prepare("UPDATE users SET pass_hash = '!', google_sub = ? WHERE id = ?").run(p.sub, u.id)
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id)
      closeLive((c) => c.user?.id === u.id)
    } else {
      const name = clean(p.name || email.split('@')[0], 60)
      const info = db.prepare("INSERT INTO users (email, name, pass_hash, created, google_sub, color) VALUES (?, ?, '!', ?, ?, ?)").run(email, name, Date.now(), p.sub, randomColour())
      u = { id: info.lastInsertRowid, email, name }
    }
  }
  db.prepare('UPDATE users SET google_picture = ? WHERE id = ?').run(p.picture || null, u.id)
  signIn(res, u, req.body.remember)
})

const sha = (t) => crypto.createHash('sha256').update(t).digest('hex')
app.post('/api/forgot', (req, res) => {
  const email = normEmail(req.body.email)
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email.' })
  if (limited(res, 'forgot ' + req.ip, 10) || limited(res, 'forgot ' + email, 3)) return
  count('forgot ' + req.ip); count('forgot ' + email)
  const u = db.prepare('SELECT id FROM users WHERE email = ?').get(email)
  // the desktop app has no email and no visible log, and only answers here on this computer: go straight to the new password
  const here = process.env.DESKTOP && !mailer
  if (here && (!u || /@scripe\.(guest|local)$/.test(email))) return res.status(404).json({ error: 'No account on this computer uses that email.' })
  if (u) {
    const token = crypto.randomBytes(32).toString('hex')
    db.prepare('INSERT INTO resets (hash, user_id, expires) VALUES (?, ?, ?)').run(sha(token), u.id, Date.now() + 3600000)
    if (here) return res.json({ ok: true, reset: `#/reset/${token}` })
    const url = `${APP_URL}/#/reset/${token}`
    if (!mailer) console.log(`Password reset for ${email}: ${url}`)
    else mailer.sendMail({ from: process.env.MAIL_FROM || 'Scripe <no-reply@localhost>', to: email, subject: 'Reset your Scripe password', text: `Set a new password (link works for 1 hour):\n${url}\n\nIf you didn't ask for this, ignore this email.` }).catch((e) => console.error('Reset email failed:', e.message))
  }
  if (!mailer) return res.status(503).json({ error: 'Email isn’t set up on this server. Ask the site owner for your reset link.' })
  res.json({ ok: true })
})
app.post('/api/reset', (req, res) => {
  const password = String(req.body.password || '')
  if (badPassword(password)) return res.status(400).json({ error: badPassword(password) })
  const r = db.prepare('SELECT user_id FROM resets WHERE hash = ? AND expires > ?').get(sha(String(req.body.token || '')), Date.now())
  if (!r) return res.status(400).json({ error: 'That link has expired or was already used. Get a new one.' })
  db.prepare('UPDATE users SET pass_hash = ? WHERE id = ?').run(hashPassword(password), r.user_id)
  db.prepare('DELETE FROM resets WHERE user_id = ?').run(r.user_id)
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(r.user_id)
  closeLive((c) => c.user?.id === r.user_id)
  res.json({ ok: true })
})

app.post('/api/logout', auth, (req, res) => {
  const token = (req.headers.authorization || '').replace(/^Bearer /, '')
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token)
  closeLive((c) => c.token === token)
  res.json({ ok: true })
})

export const avatarUrl = (mime, data) => (data ? `data:${mime};base64,${Buffer.from(data).toString('base64')}` : null)
app.get('/api/me', auth, (req, res) => {
  const u = db.prepare('SELECT created, accent, avatar, avatar_mime, google_picture, egg FROM users WHERE id = ?').get(req.user.id)
  res.json({ user: { ...req.user, created: u.created, age: Date.now() - u.created, egg: !!u.egg, accent: u.accent, avatar: avatarUrl(u.avatar_mime, u.avatar), picture: u.google_picture } })
})
app.post('/api/me/egg', auth, (req, res) => {
  db.prepare('UPDATE users SET egg = 1 WHERE id = ?').run(req.user.id)
  res.json({ ok: true })
})
app.patch('/api/me', auth, (req, res) => {
  if (req.body?.name !== undefined) {
    const name = String(req.body.name).trim().slice(0, 80)
    if (!name) return res.status(400).json({ error: 'Enter a name.' })
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id)
    return res.json({ ok: true })
  }
  if (req.body?.color !== undefined) {
    if (!/^#[0-9a-f]{6}$/i.test(req.body.color)) return res.status(400).json({ error: 'Bad color.' })
    db.prepare('UPDATE users SET color = ? WHERE id = ?').run(req.body.color, req.user.id)
    return res.json({ ok: true })
  }
  const accent = req.body?.accent
  if (accent !== null && !/^#[0-9a-f]{6}$/i.test(accent)) return res.status(400).json({ error: 'Bad color.' })
  db.prepare('UPDATE users SET accent = ? WHERE id = ?').run(accent, req.user.id)
  res.json({ ok: true })
})
