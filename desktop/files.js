// Keeps a copy of every project in <home>/<title>/<title>.scripe and loads files the database lacks.
import fs from 'node:fs'
import path from 'node:path'

const TABLES = ['members', 'docs', 'versions', 'comments', 'images']
const QUIET = 15000, LONGEST = 120000 // a file holds every photo and version, so it is written in a pause, or every two minutes
const TROUBLE = 10 // this many failures in a row (about half a minute) is worth telling someone about
let db, home, indexFile, index = {}, onTrouble = () => {}
const seen = new Map()
const changing = new Map() // project id -> { mark, since, at }: changes not in the file yet, when they began and when they last grew
const failures = new Map() // project id -> failures in a row

const encode = (k, v) => (v instanceof Uint8Array ? { $b64: Buffer.from(v).toString('base64') } : v)
// Buffer has its own toJSON, so turn blobs into text before stringify sees them
const pack = (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, encode(k, v)])))
const unpack = (v) => (v && v.$b64 !== undefined ? Buffer.from(v.$b64, 'base64') : v)
const safe = (t) => {
  const s = String(t).replace(/[<>:"/\\|?*\x00-\x1f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 60) || 'Untitled'
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s) ? `_${s}` : s
}
const rows = (table, id, cols = '*') => db.prepare(`SELECT ${cols} FROM ${table} WHERE project_id = ?`).all(id)

function target(p) {
  const base = safe(p.title)
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base} (${n})`
    const file = path.join(home, name, `${name}.scripe`)
    if (index[p.id] === file || (!fs.existsSync(file) && !Object.values(index).includes(file))) return file
  }
}

function save(p, now) {
  // cheap fingerprint, so large images are only re-read after a change
  const mark = JSON.stringify([p, rows('members', p.id), rows('comments', p.id), rows('docs', p.id, 'updated'), rows('versions', p.id, 'id, label, notes'), rows('images', p.id, 'id')])
  const there = !!index[p.id] && fs.existsSync(index[p.id])
  if (there && seen.get(p.id) === mark) return
  const was = changing.get(p.id)
  const change = was?.mark === mark ? was : { mark, since: was?.since ?? Date.now(), at: Date.now() }
  changing.set(p.id, change)
  if (!now && there && Date.now() - change.at < QUIET && Date.now() - change.since < LONGEST) return
  const file = target(p)
  const out = { format: 'scripe', version: 1, project: p }
  for (const t of TABLES) out[t] = pack(rows(t, p.id))
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file + '.tmp', JSON.stringify(out))
  fs.renameSync(file + '.tmp', file)
  const old = index[p.id]
  index[p.id] = file
  seen.set(p.id, mark)
  changing.delete(p.id)
  if (old && old !== file) fs.rmSync(old, { force: true })
}

// `now` writes everything that has changed at once, for starting and closing the app
export function sync(now = false) {
  try {
    const projects = db.prepare('SELECT * FROM projects').all()
    // one file that can't be written must not hold up the others
    for (const p of projects) {
      try { save(p, now); failures.delete(p.id) } catch (e) {
        const n = (failures.get(p.id) || 0) + 1
        failures.set(p.id, n)
        if (n === 1) console.error('Could not save', p.title, e)
        if (n === TROUBLE) onTrouble(p.title)
      }
    }
    // permanently deleted projects: keep the file, but stop it being loaded again
    for (const id of Object.keys(index)) {
      if (projects.some((p) => p.id === id)) continue
      try {
        if (fs.existsSync(index[id])) fs.renameSync(index[id], `${index[id]}.deleted`)
        delete index[id]
      } catch (e) { console.error('Could not set aside', index[id], e.message) }
    }
    fs.writeFileSync(indexFile, JSON.stringify(index))
  } catch (e) { console.error('Could not save project files:', e) }
}

function insert(table, row) {
  const known = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)
  const keys = Object.keys(row).filter((k) => known.includes(k) && !(k === 'id' && (table === 'versions' || table === 'comments')))
  db.prepare(`INSERT INTO ${table} (${keys.join()}) VALUES (${keys.map(() => '?').join()})`).run(...keys.map((k) => unpack(row[k])))
}

function load() {
  for (const dir of fs.readdirSync(home, { withFileTypes: true }).filter((d) => d.isDirectory())) {
    for (const name of fs.readdirSync(path.join(home, dir.name)).filter((n) => n.endsWith('.scripe'))) {
      const file = path.join(home, dir.name, name)
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (data.format !== 'scripe' || db.prepare('SELECT 1 FROM projects WHERE id = ?').get(data.project.id)) continue
        db.exec('BEGIN')
        try {
          insert('projects', data.project)
          for (const t of TABLES) for (const r of data[t] || []) insert(t, r)
          db.exec('COMMIT')
        } catch (e) { db.exec('ROLLBACK'); throw e }
        index[data.project.id] = file
      } catch (e) { console.error('Skipped', file, e.message) }
    }
  }
}

export function start(database, folder, dataDir, trouble) {
  if (trouble) onTrouble = trouble
  db = database
  home = folder
  indexFile = path.join(dataDir, 'files.json')
  try { index = JSON.parse(fs.readFileSync(indexFile, 'utf8')) } catch { index = {} }
  load()
  sync(true)
  setInterval(() => sync(), 3000)
}
