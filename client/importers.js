// Other programs' own project files: .celtx, .kitsp (KIT Scenarist), .fadein, .osf, .highland and Word .docx.
// No DOM or editor code in here, so it can be tested on its own. Each reader returns { lines: [{ kind, text }], titlePage }.
import { parseScript } from './scriptparse.js'

const utf8 = new TextDecoder()

const ENTITIES = { lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', amp: '&' }
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) =>
  e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()] ?? all)

// every program's name for a line type, with spaces and punctuation removed
const KINDS = {
  sceneheading: 'scene', timeandplace: 'scene', action: 'action', character: 'character', parenthetical: 'paren',
  dialog: 'dialogue', dialogue: 'dialogue', transition: 'transition', shot: 'shot', general: 'general', text: 'general',
  noprintabletext: 'general', title: 'general', castlist: 'castlist', scenecharacters: 'castlist', act: 'newact', newact: 'newact', endofact: 'endact',
}
const kindOf = (name) => KINDS[String(name).toLowerCase().replace(/[^a-z]/g, '')]

function line(kind, text) {
  text = text.replace(/\s+/g, ' ').trim()
  if (kind === 'paren') text = text.replace(/^\(\s*/, '').replace(/\s*\)$/, '')
  return { kind, text }
}
const done = (lines) => ({ lines: lines.filter((l) => l.text), titlePage: {} })

// ----- zip -----
async function unzip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw new Error('That file is damaged, or is not in the format its name says.')
  const files = new Map()
  let p = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nameLen = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true)
    const name = utf8.decode(bytes.subarray(p + 46, p + 46 + nameLen))
    const start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true)
    const data = bytes.subarray(start, start + size)
    files.set(name, async () => utf8.decode(method === 0 ? data
      : new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())))
    p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true)
  }
  return files
}
const pick = (files, test) => [...files.keys()].filter(test).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))

// ----- Celtx: a zip holding one HTML file per script -----
async function celtx(bytes) {
  const files = await unzip(bytes)
  const lines = []
  for (const name of pick(files, (n) => /(^|\/)script[^/]*\.html?$/i.test(n))) {
    const html = await files.get(name)()
    for (const m of html.matchAll(/<p\b([^>]*)>([\s\S]*?)<\/p>/gi)) {
      const cls = /class\s*=\s*["']([^"']*)/i.exec(m[1])?.[1] || 'action'
      const text = decode(m[2].replace(/<br\s*\/?>\s*$/i, '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, ''))
      lines.push(line(kindOf(cls) || 'action', text))
    }
  }
  return done(lines)
}

// ----- Fade In and Open Screenplay Format -----
function osfLines(xml) {
  const lines = []
  for (const m of xml.matchAll(/<para\b[^>]*>([\s\S]*?)<\/para>/gi)) {
    const style = /<style\b[^>]*?\bbase(?:style)?name\s*=\s*"([^"]*)"/i.exec(m[1])?.[1] || 'Action'
    let text = ''
    for (const t of m[1].matchAll(/<text\b[^>]*?(?:\/>|>([\s\S]*?)<\/text>)/gi)) text += decode(t[1] || '')
    lines.push(line(kindOf(style) || 'action', text))
  }
  return done(lines)
}
async function fadein(bytes) {
  const files = await unzip(bytes)
  const name = pick(files, (n) => /(^|\/)document\.xml$/i.test(n))[0]
  if (!name) throw new Error('No script was found inside that Fade In file.')
  return osfLines(await files.get(name)())
}

// ----- Highland: a zip holding the script as Fountain text -----
async function highland(bytes) {
  const files = await unzip(bytes)
  const name = pick(files, (n) => /(^|\/)text\.(md|markdown|fountain)$/i.test(n))[0] || pick(files, (n) => /\.fountain$/i.test(n))[0]
  if (!name) throw new Error('No script was found inside that Highland file.')
  return parseScript(await files.get(name)(), { fountain: true, titleBlock: true, numbers: true })
}

// ----- Word: use the paragraph style when it names a line type, otherwise read the layout like a pasted script -----
async function docx(bytes) {
  const files = await unzip(bytes)
  if (!files.has('word/document.xml')) throw new Error('No text was found inside that Word file.')
  const xml = await files.get('word/document.xml')()
  const rows = [], front = [] // front: the title page of a Word file Scripe exported
  for (const m of xml.matchAll(/<w:p(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/w:p>)/g)) {
    const p = m[1] || ''
    let text = ''
    for (const t of p.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|<w:(tab|br)\/>/g)) text += t[2] ? ' ' : decode(t[1])
    const style = /<w:pStyle w:val="([^"]*)"/.exec(p)?.[1] || ''
    const left = Number(/<w:ind [^>]*?w:(?:left|start)="(\d+)"/.exec(p)?.[1] || 0)
    if (style === 'TitlePage') { front.push(text.trim()); continue }
    rows.push({ text, kind: kindOf(style) || null, indent: Math.round(left / 144) }) // 144 twips is one Courier character
  }
  const styled = rows.filter((r) => r.text.trim() && r.kind).length
  if (styled > rows.filter((r) => r.text.trim()).length / 2) return { ...done(rows.map((r) => line(r.kind || 'action', r.text))), titlePage: front.length ? { title: front[0], author: front[1] || '' } : {} }
  return parseScript(rows.map((r) => ' '.repeat(r.indent) + r.text).join('\n'), { titleBlock: true })
}

// ----- KIT Scenarist: an SQLite database whose "scenario" table holds the script as XML -----
// Just enough of the SQLite file format to read every row of one table.
function sqlite(bytes) {
  if (utf8.decode(bytes.subarray(0, 15)) !== 'SQLite format 3') throw new Error('That is not a KIT Scenarist project file.')
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const size = v.getUint16(16) === 1 ? 65536 : v.getUint16(16), usable = size - bytes[20]
  const varint = (p) => {
    let n = 0
    for (let i = 0; i < 8; i++) { n = n * 128 + (bytes[p] & 127); if (bytes[p++] < 128) return [n, p] }
    return [n * 256 + bytes[p], p + 1]
  }
  // one cell's record, following overflow pages for long values
  const payload = (p) => {
    let total, rowid
    ;[total, p] = varint(p); [rowid, p] = varint(p)
    const max = usable - 35, min = Math.floor((usable - 12) * 32 / 255) - 23
    let local = total
    if (total > max) { local = min + ((total - min) % (usable - 4)); if (local > max) local = min }
    const data = new Uint8Array(total)
    data.set(bytes.subarray(p, p + local))
    let got = local, next = total > local ? v.getUint32(p + local) : 0
    while (next && got < total) {
      const at = (next - 1) * size, n = Math.min(usable - 4, total - got)
      data.set(bytes.subarray(at + 4, at + 4 + n), got)
      got += n; next = v.getUint32(at)
    }
    return { rowid, data }
  }
  const record = ({ data }) => {
    const dv = new DataView(data.buffer)
    const read = (p) => { let n = 0; for (let i = 0; i < 9; i++) { n = n * 128 + (data[p] & 127); if (data[p++] < 128) break } return [n, p] }
    let [headerLen, h] = read(0), body = headerLen
    const out = []
    while (h < headerLen) {
      let type
      ;[type, h] = read(h)
      const len = type >= 12 ? Math.floor((type - 12) / 2) : [0, 1, 2, 3, 4, 6, 8, 8, 0, 0, 0, 0][type]
      if (type >= 12) out.push(utf8.decode(data.subarray(body, body + len)))
      else if (type === 0) out.push(null)
      else if (type === 8 || type === 9) out.push(type - 8)
      else if (type === 7) out.push(dv.getFloat64(body))
      else out.push(data.subarray(body, body + len).reduce((n, b) => n * 256 + b, 0))
      body += len
    }
    return out
  }
  const rows = (page, out = []) => {
    const base = (page - 1) * size, head = base + (page === 1 ? 100 : 0)
    const interior = bytes[head] === 5, count = v.getUint16(head + 3)
    for (let i = 0; i < count; i++) {
      const at = base + v.getUint16(head + (interior ? 12 : 8) + i * 2)
      if (interior) rows(v.getUint32(at), out); else out.push(record(payload(at)))
    }
    if (interior) rows(v.getUint32(head + 8), out)
    return out
  }
  return (table) => {
    const t = rows(1).find((r) => r[0] === 'table' && r[1] === table)
    if (!t) return []
    const cols = t[4].slice(t[4].indexOf('(') + 1).split(',').map((c) => c.trim().split(/\s+/)[0].replace(/["`[\]]/g, ''))
    return rows(t[3]).map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])))
  }
}
function kitsp(bytes) {
  const all = sqlite(bytes)('scenario').filter((r) => typeof r.text === 'string' && r.text.includes('<v>'))
  const row = all.find((r) => !Number(r.is_draft)) || all[0]
  if (!row) throw new Error('No script was found in that KIT Scenarist project.')
  const lines = []
  // each line is <type><v><![CDATA[text]]></v>...</type>
  for (const m of row.text.matchAll(/<([a-z_]+)\b[^<>]*>\s*<v>(?:<!\[CDATA\[([\s\S]*?)\]\]>|([^<]*))<\/v>/g)) {
    const [, tag, cdata, plain] = m
    if (tag === 'scene_group_footer' || tag === 'folder_footer') continue
    lines.push(line(kindOf(tag) || 'action', cdata ?? decode(plain || '')))
  }
  return done(lines)
}

const READERS = { celtx, kitsp, fadein, highland, docx, osf: async (bytes) => osfLines(utf8.decode(bytes)) }
export const PROJECT_FILES = Object.keys(READERS)
export const parseProjectFile = async (ext, buffer) => READERS[ext](new Uint8Array(buffer))
