// Script files for other programs: Final Draft (.fdx), Word (.docx), Rich Text (.rtf) and plain text (.txt).
// No DOM or editor code in here, so it can be tested on its own. lines: [{ kind, text }], tp: the title page values.
import { blanksBefore } from '../shared/layout.js'

// name, then left and right edges in inches from the left edge of the paper (the same as on screen)
const STYLES = {
  scene: ['Scene Heading', 1.5, 7.5], action: ['Action', 1.5, 7.5], character: ['Character', 3.7, 7.5], paren: ['Parenthetical', 3.1, 5.6],
  dialogue: ['Dialogue', 2.5, 6], transition: ['Transition', 6, 7.5], shot: ['Shot', 1.5, 7.5], intercut: ['Action', 1.5, 7.5],
  subheader: ['Action', 1.5, 7.5], general: ['General', 1.5, 7.5], castlist: ['Cast List', 1.5, 7.5], newact: ['New Act', 1.5, 7.5], endact: ['End of Act', 1.5, 7.5],
}
const CAPS = ['scene', 'character', 'transition', 'shot', 'intercut', 'subheader', 'castlist', 'newact', 'endact']
const align = (k) => (k === 'transition' ? 'right' : k === 'newact' || k === 'endact' ? 'center' : 'left')

// the script as it prints: capitals and brackets applied, with the blank lines above each element
function rows(lines) {
  let prev = null
  return lines.filter((l) => l.text.trim()).map((l) => {
    const kind = STYLES[l.kind] ? l.kind : 'action'
    let text = l.text.trim()
    if (kind === 'paren') text = `(${text.replace(/^\(|\)$/g, '')})`
    if (CAPS.includes(kind)) text = text.toUpperCase()
    const row = { kind, text, before: blanksBefore(kind, prev), page: kind === 'newact' && !!prev }
    prev = kind
    return row
  })
}
const titleParts = (tp) => ['title', 'author', 'based', 'contact', 'date', 'copyright'].flatMap((k) => String(tp[k] || '').split('\n')).map((s) => s.trim()).filter(Boolean)
const xml = (s) => s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function toFdx(lines, tp = {}) {
  const p = (type, text, extra = '') => `    <Paragraph Type="${type}"${extra}><Text>${xml(text)}</Text></Paragraph>`
  const body = rows(lines).map((r) => p(STYLES[r.kind][0], r.text, r.page ? ' StartsNewPage="Yes"' : ''))
  const title = titleParts(tp).map((t) => p('General', t, ' Alignment="Center"'))
  return ['<?xml version="1.0" encoding="UTF-8" standalone="no" ?>', '<FinalDraft DocumentType="Script" Template="No" Version="5">',
    '  <Content>', ...body, '  </Content>', ...(title.length ? ['  <TitlePage>', '   <Content>', ...title, '   </Content>', '  </TitlePage>'] : []), '</FinalDraft>', ''].join('\n')
}

export function toTxt(lines, tp = {}) {
  const out = titleParts(tp).map((t) => ' '.repeat(Math.max(0, Math.floor((60 - t.length) / 2))) + t)
  if (out.length) out.push('\f')
  rows(lines).forEach((r, i) => {
    const [, left, right] = STYLES[r.kind], width = Math.round((right - left) * 10)
    if (i) out.push(...Array(r.before).fill(''))
    const wrapped = ['']
    for (const word of r.text.split(/\s+/)) {
      const last = wrapped[wrapped.length - 1]
      if (last && last.length + 1 + word.length > width) wrapped.push(word); else wrapped[wrapped.length - 1] = last ? last + ' ' + word : word
    }
    for (const w of wrapped) {
      const pad = align(r.kind) === 'right' ? width - w.length : align(r.kind) === 'center' ? Math.floor((width - w.length) / 2) : 0
      out.push(' '.repeat(Math.round((left - 1.5) * 10) + Math.max(0, pad)) + w)
    }
  })
  return out.join('\n') + '\n'
}

const twips = (inches) => Math.round(inches * 1440)

export function toRtf(lines, tp = {}) {
  const esc = (s) => s.replace(/[\\{}]/g, '\\$&').replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0) > 32767 ? c.charCodeAt(0) - 65536 : c.charCodeAt(0)}?`)
  const title = titleParts(tp).map((t) => `\\pard\\qc ${esc(t)}\\par`)
  if (title.length) title.push('\\page')
  const body = rows(lines).map((r, i) => {
    const [, left, right] = STYLES[r.kind]
    const q = { left: '\\ql', right: '\\qr', center: '\\qc' }[align(r.kind)]
    return `${r.page ? '\\page\n' : ''}\\pard${q}\\li${twips(left - 1.5)}\\ri${twips(7.5 - right)}\\sb${i ? r.before * 240 : 0}${r.kind === 'newact' || r.kind === 'endact' ? '\\ul' : '\\ulnone'} ${esc(r.text)}\\par`
  })
  return ['{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0\\fmodern Courier New;}}', '\\paperw12240\\paperh15840\\margl2160\\margr1440\\margt1440\\margb1440\\f0\\fs24', ...title, ...body, '}', ''].join('\n')
}

// ----- zip, storing files as they are -----
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0 })
const crc32 = (b) => { let c = ~0; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return ~c >>> 0 }
export function zip(files) {
  const enc = new TextEncoder(), parts = [], central = []
  let at = 0
  const u16 = (n) => [n & 255, (n >>> 8) & 255], u32 = (n) => [...u16(n), ...u16(n >>> 16)]
  for (const [name, text] of Object.entries(files)) {
    const n = enc.encode(name), data = typeof text === 'string' ? enc.encode(text) : text
    const common = [...u16(20), ...u16(0x800), ...u16(0), ...u32(0x210000), ...u32(crc32(data)), ...u32(data.length), ...u32(data.length), ...u16(n.length), ...u16(0)]
    parts.push(new Uint8Array([...u32(0x04034b50), ...common]), n, data)
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(at)]), n)
    at += 30 + n.length + data.length
  }
  const size = central.reduce((s, p) => s + p.length, 0), count = central.length / 2
  const end = new Uint8Array([...u32(0x06054b50), ...u32(0), ...u16(count), ...u16(count), ...u32(size), ...u32(at), ...u16(0)])
  const all = [...parts, ...central, end]
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0))
  all.reduce((o, p) => { out.set(p, o); return o + p.length }, 0)
  return out
}

export function toDocx(lines, tp = {}) {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  const id = (name) => name.replace(/ /g, '')
  const run = (t) => `<w:r><w:t xml:space="preserve">${xml(t)}</w:t></w:r>`
  const title = titleParts(tp).map((t) => `<w:p><w:pPr><w:pStyle w:val="TitlePage"/><w:jc w:val="center"/></w:pPr>${run(t)}</w:p>`)
  if (title.length) title.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')
  const body = rows(lines).map((r, i) => {
    const [name, left, right] = STYLES[r.kind]
    const under = r.kind === 'newact' || r.kind === 'endact'
    return `<w:p><w:pPr><w:pStyle w:val="${id(name)}"/>${r.page ? '<w:pageBreakBefore/>' : ''}<w:spacing w:before="${i ? r.before * 240 : 0}" w:after="0"/><w:ind w:left="${twips(left - 1.5)}" w:right="${twips(7.5 - right)}"/><w:jc w:val="${align(r.kind)}"/></w:pPr>${under ? run(r.text).replace('<w:r>', '<w:r><w:rPr><w:u w:val="single"/></w:rPr>') : run(r.text)}</w:p>`
  })
  const styles = [...new Set(Object.values(STYLES).map((s) => s[0]))].map((n) => `<w:style w:type="paragraph" w:styleId="${id(n)}"><w:name w:val="${n}"/></w:style>`)
  return zip({
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>',
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    'word/_rels/document.xml.rels': '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8"?><w:styles ${W}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults>${styles.join('')}</w:styles>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8"?><w:document ${W}><w:body>${title.join('')}${body.join('')}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="2160" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`,
  })
}
