// Live collaboration: Yjs documents, automatic snapshots and Hocuspocus.

import { Hocuspocus } from '@hocuspocus/server'
import * as Y from 'yjs'
import { db, userForToken, roleFor, canEdit, canSuggest, colorFor, reach, isGuest } from './db.js'
import { estimatePages } from '../shared/layout.js'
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
    connectionConfig.readOnly = !(canEdit(role) || canSuggest(role))   // reviewers write suggestions into the script; the client keeps them in Suggesting mode
    return { user: { id: user.id, name: user.name, email: user.email, color: colorFor(user.email), role, via } }
  },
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

export async function restoreSnapshot(projectId, buf) {
  const snap = stateToDoc(buf)
  const conn = await hocuspocus.openDirectConnection(projectId)
  await conn.transact((doc) => {
    const frag = doc.getXmlFragment('script')
    if (frag.length) frag.delete(0, frag.length)
    frag.insert(0, snap.getXmlFragment('script').toArray().map((n) => n.clone()))
    // each scratchpad's writing lives in its own document fragment
    const padIds = new Set([doc, snap].flatMap((d) => (d.getMap('scratchmeta').get('list') || []).map((p) => p.id)))
    for (const pid of padIds) {
      const live = doc.getXmlFragment('scratchdoc-' + pid)
      if (live.length) live.delete(0, live.length)
      live.insert(0, snap.getXmlFragment('scratchdoc-' + pid).toArray().map((n) => n.clone()))
    }
    for (const name of ['cards', 'beats', 'titlepage', 'lanes', 'tags', 'boardmeta', 'beatmeta', 'shots', 'shotmeta', 'scenes', 'scratch', 'scratchmeta']) {
      const live = doc.getMap(name)
      for (const k of Array.from(live.keys())) live.delete(k)
      snap.getMap(name).forEach((v, k) => live.set(k, v?.clone ? v.clone() : v))
    }
  })
  await conn.disconnect()
}
