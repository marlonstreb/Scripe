// Live collaboration: Yjs documents, automatic snapshots, restoring and Hocuspocus.

import { Hocuspocus } from '@hocuspocus/server'
import * as Y from 'yjs'
import { db, userForToken, roleFor, canEdit, canSuggest, colorFor, reach, isGuest } from './db.js'
import { estimatePages } from '../shared/layout.js'
import { lineDiff } from '../shared/linediff.js'
import { reviewerMay, forgetCopy } from './reviewers.js'
import { AUTO_SNAPSHOT_MS, MAX_AUTO_VERSIONS } from './config.js'

// ---------- Yjs helpers ----------
function lineText(el) {
  return el.toArray().map((c) => (c instanceof Y.XmlText ? c.toDelta().map((d) => d.insert).join('') : '')).join('')
}

export function docToPreview(doc) {
  const script = doc.getXmlFragment('script').toArray().map((el) => ({
    kind: el.getAttribute?.('kind') || 'action',
    text: lineText(el),
  }))
  const cards = []
  doc.getMap('cards').forEach((c, id) => cards.push({ id, text: c.get('text')?.toString() || '', color: c.get('color') }))
  const beats = {}
  doc.getMap('beats').forEach((t, k) => { beats[k] = t.toString() })
  const titlepage = {}
  doc.getMap('titlepage').forEach((t, k) => { titlepage[k] = typeof t === 'string' ? t : t.toString() })
  return { script, cards, beats, titlepage }
}

export function pagesOf(doc) {
  try { return estimatePages(docToPreview(doc).script) } catch { return 1 }
}

export function stateToDoc(buf) {
  const d = new Y.Doc()
  Y.applyUpdate(d, new Uint8Array(buf))
  return d
}

// ---------- Hocuspocus (live collaboration) ----------
const lastAuto = new Map() // projectId -> { time, size }

export const hocuspocus = new Hocuspocus({
  quiet: true,
  async onAuthenticate({ token, documentName, connectionConfig, requestHeaders, request }) {
    const user = userForToken(token)
    if (!user) throw new Error('not-authenticated')
    const role = roleFor(documentName, user.email)
    const via = (requestHeaders || request?.headers)?.get?.('x-scripe-via')
    if (!role || (process.env.DESKTOP ? !reach(user.email, documentName, via) : isGuest(user.email))) throw new Error('forbidden')
    connectionConfig.readOnly = !(canEdit(role) || canSuggest(role))   // reviewers write suggestions into the script; beforeSync checks each one
    return { user: { id: user.id, name: user.name, email: user.email, color: colorFor(user.email), role, via }, token }
  },
  // a reviewer's update that changes more than suggestions is not applied, and that connection can only read from then on
  async beforeSync({ connection, document, type, payload }) {
    if (type === 0 || connection.readOnly || connection.context?.user?.role !== 'reviewer') return
    if (reviewerMay(document, payload)) return
    connection.readOnly = true
    connection.sendStateless('refused')
  },
  async afterUnloadDocument({ documentName }) { forgetCopy(documentName) },
  async onLoadDocument({ document, documentName }) {
    const row = db.prepare('SELECT data FROM docs WHERE project_id = ?').get(documentName)
    if (row) Y.applyUpdate(document, new Uint8Array(row.data))
  },
  async onStoreDocument({ document, documentName }) {
    const exists = db.prepare('SELECT 1 FROM projects WHERE id = ?').get(documentName)
    if (!exists) return
    const state = Buffer.from(Y.encodeStateAsUpdate(document))
    const now = Date.now()
    db.prepare(
      'INSERT INTO docs (project_id, data, updated) VALUES (?, ?, ?) ON CONFLICT(project_id) DO UPDATE SET data = excluded.data, updated = excluded.updated',
    ).run(documentName, state, now)
    const pages = pagesOf(document)
    db.prepare('UPDATE projects SET updated = ?, pages = ? WHERE id = ?').run(now, pages, documentName)

    // automatic revision history: snapshot at most every 10 minutes, and only if something changed
    const prev = lastAuto.get(documentName) || { time: 0, size: -1 }
    if (now - prev.time >= AUTO_SNAPSHOT_MS && state.length !== prev.size) {
      db.prepare(
        "INSERT INTO versions (project_id, label, kind, created, data) VALUES (?, 'Autosave', 'auto', ?, ?)",
      ).run(documentName, now, state)
      lastAuto.set(documentName, { time: now, size: state.length })
      db.prepare(
        "DELETE FROM versions WHERE kind = 'auto' AND project_id = ? AND id NOT IN (SELECT id FROM versions WHERE kind = 'auto' AND project_id = ? ORDER BY id DESC LIMIT ?)",
      ).run(documentName, documentName, MAX_AUTO_VERSIONS)
    }
  },
})

export async function liveState(projectId) {
  const conn = await hocuspocus.openDirectConnection(projectId)
  const state = Buffer.from(Y.encodeStateAsUpdate(conn.document))
  await conn.disconnect()
  return state
}

// cut off the live connections whose context matches, such as everyone still signed in with an old password
export function closeLive(test) {
  for (const doc of hocuspocus.documents.values()) for (const c of doc.getConnections()) if (test(c.context || {})) c.close()
}

// ---------- restoring a version ----------
// Comments, shots and shot boxes are pinned to the very lines they were made on, so lines that are the same in both
// versions are left alone, and pins whose line had to be replaced are put back on the same words.

// a fragment's text as the editor reads it (one space between lines), and where in it each line starts
function flatten(frag) {
  const lines = frag.toArray().map((el) => ({ el, text: lineText(el) }))
  let at = 0
  for (const l of lines) { l.at = at; at += l.text.length + 1 }
  return { lines, text: lines.map((l) => l.text).join(' ') }
}
// where one end of a pin is in that text, or null if its line is gone
function offsetOf(doc, flat, end) {
  try {
    const p = Y.createAbsolutePositionFromRelativePosition(Y.createRelativePositionFromJSON(end), doc)
    if (!p || p.type._item?.deleted) return null
    for (const l of flat.lines) {
      let at = l.at
      if (l.el === p.type) return at
      for (const part of l.el.toArray()) { if (part === p.type) return at + p.index; at += part.length || 0 }
    }
  } catch {}
  return null
}
function wordsAt(doc, flat, pin) {
  const a = offsetOf(doc, flat, pin.from), b = offsetOf(doc, flat, pin.to)
  return a === null || b === null || a === b ? null : { text: flat.text.slice(Math.min(a, b), Math.max(a, b)), at: Math.min(a, b) }
}
function endAt(flat, offset) {
  const line = flat.lines.findLast((l) => l.at <= offset)
  let left = offset - line.at
  for (const part of line.el.toArray()) {
    if (!(part instanceof Y.XmlText)) continue
    if (left <= part.length) return Y.relativePositionToJSON(Y.createRelativePositionFromTypeIndex(part, left))
    left -= part.length
  }
  return null
}
// a pin on the same words again, as near as possible to where they were
function pinTo(flat, words, near) {
  if (!words) return null
  let best = -1
  for (let i = flat.text.indexOf(words); i >= 0; i = flat.text.indexOf(words, i + 1)) if (best < 0 || Math.abs(i - near) < Math.abs(best - near)) best = i
  if (best < 0) return null
  const from = endAt(flat, best), to = endAt(flat, best + words.length)
  return from && to ? { from, to } : null
}

function restoreFragment(live, snap) {
  const lines = snap.toArray(), key = (el) => el.toString()
  for (const h of lineDiff(live.toArray().map(key), lines.map(key)).reverse()) {
    if (h.aEnd > h.a) live.delete(h.a, h.aEnd - h.a)
    if (h.bEnd > h.b) live.insert(h.a, lines.slice(h.b, h.bEnd).map((n) => n.clone()))
  }
}
const plain = (v) => JSON.stringify(v?.toJSON ? v.toJSON() : v)

export async function restoreSnapshot(projectId, buf) {
  const snap = stateToDoc(buf)
  const comments = db.prepare('SELECT id, anchor, quote FROM comments WHERE project_id = ? AND anchor IS NOT NULL').all(projectId)
    .map((c) => { try { return { ...c, anchor: JSON.parse(c.anchor) } } catch { return null } })
    .filter((c) => c?.anchor?.from && c.anchor.to)
  const conn = await hocuspocus.openDirectConnection(projectId)
  await conn.transact((doc) => {
    const reader = (d) => {
      const read = new Map()
      return (pad) => { if (!read.has(pad)) read.set(pad, flatten(d.getXmlFragment(pad ? 'scratchdoc-' + pad : 'script'))); return read.get(pad) }
    }
    // the words every pin is on, read before anything moves
    const before = reader(doc), old = reader(snap)
    for (const c of comments) c.was = wordsAt(doc, before(c.anchor.pad), c.anchor)
    const shots = [], boxes = []
    snap.getMap('shots').forEach((s, id) => { const pin = s.get('anchor'); if (pin?.from && pin.to) shots.push({ id, pin, was: wordsAt(snap, old(), pin) }) })
    snap.getMap('shotmarks').forEach((m, id) => { if (m?.anchor?.from && m.anchor.to) boxes.push({ id, mark: m, pin: m.anchor, was: wordsAt(snap, old(), m.anchor) }) })

    restoreFragment(doc.getXmlFragment('script'), snap.getXmlFragment('script'))
    // each scratchpad's writing lives in its own document fragment
    const padIds = new Set([doc, snap].flatMap((d) => (d.getMap('scratchmeta').get('list') || []).map((p) => p.id)))
    for (const pid of padIds) restoreFragment(doc.getXmlFragment('scratchdoc-' + pid), snap.getXmlFragment('scratchdoc-' + pid))
    // the same content as desktop/dirty.js counts
    for (const name of ['cards', 'beats', 'titlepage', 'lanes', 'tags', 'boardmeta', 'beatmeta', 'shots', 'shotmeta', 'shotmarks', 'scenes', 'scratch', 'scratchmeta', 'header']) {
      const live = doc.getMap(name), want = snap.getMap(name)
      for (const k of Array.from(live.keys())) if (!want.has(k)) live.delete(k)
      want.forEach((v, k) => { if (!live.has(k) || plain(live.get(k)) !== plain(v)) live.set(k, v?.clone ? v.clone() : v) })
    }
    const cards = doc.getArray('characters'), oldCards = snap.getArray('characters')
    if (plain(cards) !== plain(oldCards)) {
      if (cards.length) cards.delete(0, cards.length)
      cards.insert(0, oldCards.toArray().map((v) => (v?.clone ? v.clone() : v)))
    }

    const after = reader(doc)
    const again = (pin, was, quote) => {
      const flat = after(pin.pad)
      if (offsetOf(doc, flat, pin.from) !== null && offsetOf(doc, flat, pin.to) !== null) return null // its line was left alone
      const found = pinTo(flat, was?.text || quote, was?.at ?? 0)
      return found && { ...pin, ...found }
    }
    for (const { id, pin, was } of shots) { const next = again(pin, was); if (next) doc.getMap('shots').get(id).set('anchor', next) }
    for (const { id, mark, pin, was } of boxes) { const next = again(pin, was); if (next) doc.getMap('shotmarks').set(id, { ...mark, anchor: next }) }
    for (const c of comments) c.next = again(c.anchor, c.was, c.quote)
  })
  for (const c of comments) if (c.next) db.prepare('UPDATE comments SET anchor = ? WHERE id = ?').run(JSON.stringify(c.next), c.id)
  await conn.disconnect()
}
