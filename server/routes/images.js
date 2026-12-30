// Image compression, project photos, sticky photos and avatars.

import express from 'express'
import crypto from 'node:crypto'
import { db } from '../db.js'
import { app, auth, projectAccess, needEdit } from '../http.js'
import { avatarUrl } from './account.js'

// ----- image compression: everything uploaded is downsampled here, so users never have to shrink anything first -----
let sharp = null
try { sharp = (await import('sharp')).default } catch { console.warn('sharp is not installed: images are stored as uploaded. Run npm install.') }
const RAW_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const RAW_LIMIT = '25mb'
// returns { mime, data }; animated GIFs / WebPs stay animated (stored as animated WebP, which is far smaller)
async function compressImage(buf, mime, maxDim) {
  if (!sharp) {
    if (buf.length > 3 * 1024 * 1024) throw new Error('That image is too large.')
    return { mime, data: buf }
  }
  const animated = mime === 'image/gif' || mime === 'image/webp'
  // asking for more frames than the file has is an error, so count them first
  const meta = await sharp(buf, { limitInputPixels: 80e6 }).metadata()
  const frames = animated ? Math.min(400, meta.pages || 1) : 1
  let img = sharp(buf, { limitInputPixels: 80e6, pages: frames })
  const animatedNow = frames > 1
  // animated images get a smaller box so frames x pixels stays reasonable
  const dim = animatedNow ? Math.min(maxDim, 480) : maxDim
  img = img.rotate().resize({ width: dim, height: dim, fit: 'inside', withoutEnlargement: true })
  if (animatedNow) return { mime: 'image/webp', data: await img.webp({ quality: 60, effort: 4, loop: meta.loop ?? 0 }).toBuffer() }
  const hasAlpha = mime === 'image/png' || mime === 'image/webp' || mime === 'image/gif'
  const out = hasAlpha ? await img.webp({ quality: 80 }).toBuffer() : await img.jpeg({ quality: 80, mozjpeg: true }).toBuffer()
  return { mime: hasAlpha ? 'image/webp' : 'image/jpeg', data: out }
}
const rawImage = express.raw({ type: RAW_TYPES, limit: RAW_LIMIT })
async function storeImage(req, res, maxDim) {
  const mime = (req.headers['content-type'] || '').split(';')[0]
  if (!RAW_TYPES.includes(mime) || !Buffer.isBuffer(req.body) || !req.body.length) { res.status(400).json({ error: 'Send a JPEG, PNG, WebP or GIF image.' }); return null }
  let out
  try { out = await compressImage(req.body, mime, maxDim) } catch (e) { res.status(400).json({ error: 'That image could not be read.' }); return null }
  const id = crypto.randomBytes(12).toString('base64url')
  db.prepare('INSERT INTO images (id, project_id, mime, data, created) VALUES (?, ?, ?, ?, ?)').run(id, req.params.id, out.mime, out.data, Date.now())
  return id
}

// ----- project card photo: one per project, set by editors, shown to everyone on the project -----
function dropCover(projectId, imageId) {
  if (!imageId) return
  const used = db.prepare('SELECT 1 FROM projects WHERE id = ? AND cover = ? LIMIT 1').get(projectId, imageId)
  if (!used) db.prepare('DELETE FROM images WHERE id = ? AND project_id = ?').run(imageId, projectId)
}
app.post('/api/projects/:id/cover', auth, projectAccess, needEdit, rawImage, async (req, res) => {
  const old = db.prepare('SELECT cover FROM projects WHERE id = ?').get(req.params.id)?.cover
  const id = await storeImage(req, res, 1100)
  if (!id) return
  db.prepare('UPDATE projects SET cover = ? WHERE id = ?').run(id, req.params.id)
  dropCover(req.params.id, old)
  res.json({ id })
})
app.delete('/api/projects/:id/cover', auth, projectAccess, needEdit, (req, res) => {
  const old = db.prepare('SELECT cover FROM projects WHERE id = ?').get(req.params.id)?.cover
  db.prepare('UPDATE projects SET cover = NULL WHERE id = ?').run(req.params.id)
  dropCover(req.params.id, old)
  res.json({ ok: true })
})

// the card photo of a LAN-shared project, for computers that have only discovered it (no sign-in yet)
app.get('/api/lan-cover/:id/:imgId', (req, res) => {
  const img = process.env.DESKTOP && db.prepare('SELECT i.mime, i.data FROM images i JOIN projects p ON p.id = i.project_id WHERE p.id = ? AND i.id = ? AND p.cover = i.id AND p.lan IS NOT NULL AND p.deleted IS NULL').get(req.params.id, req.params.imgId)
  if (!img) return res.sendStatus(404)
  res.set('Cache-Control', 'private, max-age=86400').type(img.mime).send(Buffer.from(img.data))
})

// ----- sticky photos (the client shrinks them first; the server enforces a hard cap) -----
app.post('/api/projects/:id/images', auth, projectAccess, needEdit, rawImage, async (req, res) => {
  const id = await storeImage(req, res, 1280)
  if (id) res.json({ id })
})
app.get('/api/projects/:id/images/:imgId', auth, projectAccess, (req, res) => {
  const img = db.prepare('SELECT mime, data FROM images WHERE id = ? AND project_id = ?').get(req.params.imgId, req.params.id)
  if (!img) return res.status(404).json({ error: 'Not found.' })
  res.set('content-type', img.mime).set('cache-control', 'private, max-age=86400').send(Buffer.from(img.data))
})

app.delete('/api/me/avatar', auth, (req, res) => {
  db.prepare('UPDATE users SET avatar = NULL, avatar_mime = NULL WHERE id = ?').run(req.user.id)
  res.json({ avatar: null })
})

app.post('/api/me/avatar', auth, rawImage, async (req, res) => {
  const mime = (req.headers['content-type'] || '').split(';')[0]
  if (!RAW_TYPES.includes(mime) || !Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Send a JPEG, PNG, WebP or GIF image.' })
  let out
  try { out = await compressImage(req.body, mime, 360) } catch { return res.status(400).json({ error: 'That image could not be read.' }) }
  db.prepare('UPDATE users SET avatar = ?, avatar_mime = ? WHERE id = ?').run(out.data, out.mime, req.user.id)
  res.json({ avatar: avatarUrl(out.mime, out.data) })
})
