// LAN sharing for the desktop app: extra listeners on this computer's network addresses, plus UDP discovery.
import dgram from 'node:dgram'
import os from 'node:os'
import crypto from 'node:crypto'
import { db } from './db.js'
import { PORT } from './config.js'

const BEACON = 41517
const me = crypto.randomUUID()
const found = new Map()
const servers = new Map()
let make = null

const nets = () => Object.values(os.networkInterfaces()).flat().filter((n) => n.family === 'IPv4' && !n.internal)
const shared = () => db.prepare(`SELECT id, title, type, color, cover, pages, updated, lan, (SELECT u.name FROM members m JOIN users u ON u.email = m.email WHERE m.project_id = projects.id AND m.role = 'owner') AS owner, (SELECT COUNT(*) FROM members m WHERE m.project_id = projects.id) AS people FROM projects WHERE lan IS NOT NULL AND deleted IS NULL`).all()
export const addresses = () => nets().map((n) => `http://${n.address}:${PORT}`)

// open or close the network listeners to match what is shared right now
export function refresh() {
  if (!make) return
  const want = shared().length ? nets().map((n) => n.address) : []
  for (const [ip, s] of servers) if (!want.includes(ip)) { s.stop(); servers.delete(ip) }
  for (const ip of want) if (!servers.has(ip)) {
    const s = make()
    s.server.on('error', (e) => { console.error('LAN', e.message); servers.delete(ip) })
    s.server.listen(PORT, ip)
    servers.set(ip, s)
  }
}

export function startLan(factory) {
  make = factory
  if (!db.prepare('PRAGMA table_info(projects)').all().some((c) => c.name === 'lan_forget')) db.exec('ALTER TABLE projects ADD COLUMN lan_forget INTEGER')
  db.exec("DELETE FROM members WHERE invited_by = 'lan' AND project_id IN (SELECT id FROM projects WHERE lan_forget = 1); UPDATE projects SET lan = NULL WHERE lan_forget = 1; UPDATE projects SET lan = 'reviewer' WHERE lan IS NOT NULL")
  refresh()
  const sock = dgram.createSocket({ type: 'udp4', reuseAddr: true })
  sock.on('error', (e) => console.error('LAN discovery', e.message))
  sock.on('message', (data, from) => {
    try {
      const m = JSON.parse(data)
      if (m.app !== 'scripe' || m.id === me || !Array.isArray(m.projects)) return
      found.set(m.id, { seen: Date.now(), host: String(m.host).slice(0, 60), url: `http://${from.address}:${Number(m.port)}`, projects: m.projects })
    } catch {}
  })
  sock.bind(BEACON, () => sock.setBroadcast(true))
  setInterval(() => {
    refresh()
    const projects = shared().slice(0, 30)
    if (!projects.length) return
    const msg = JSON.stringify({ app: 'scripe', id: me, host: os.hostname(), port: PORT, projects })
    for (const n of nets()) {
      const to = n.address.split('.').map((p, i) => (+p | (~n.netmask.split('.')[i] & 255))).join('.')
      sock.send(msg, BEACON, to, () => {})
    }
  }, 3000)
}

export function lanProjects() {
  return [...found.values()].filter((h) => Date.now() - h.seen < 10000)
    .flatMap((h) => h.projects.map((p) => ({ id: String(p.id), title: String(p.title), type: String(p.type), color: /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : '', owner: String(p.owner || ''), people: Number(p.people) || 1, cover: /^[\w-]+$/.test(p.cover) ? p.cover : '', pages: Number(p.pages) || 1, updated: Number(p.updated) || 0, role: String(p.lan || ''), host: h.host, url: h.url })))
}
