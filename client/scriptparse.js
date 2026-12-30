// Turns loose script text (pasted from a web page, a .fountain / .txt file, Final Draft XML, or text pulled out of a PDF)
// into Scripe lines: [{ kind, text }]. No DOM or editor code in here, so it can be tested on its own.

import { stripHeaders } from './headers.js'

const SCENE_RE = /^(\d+[A-Z]{0,2}\s+)?(INT\.?\s?\/\s?EXT\.?|EXT\.?\s?\/\s?INT\.?|I\/E\.?|INT\.?|EXT\.?|EST\.?)[\s.]/i
const NOT_NAMES = new Set(['THE END', 'END', 'CONTINUED', 'MORE', 'FLASHBACK', 'END FLASHBACK', 'MONTAGE', 'BEGIN MONTAGE', 'END MONTAGE', 'INTERCUT', 'TITLE', 'CREDITS', 'SUPER', 'BLACK', 'SILENCE', 'LATER', 'FADE IN', 'FADE OUT', 'ANGLE', 'DAY', 'NIGHT'])
const SHOT_RE = /^(ANGLE ON|CLOSE ON|CLOSE UP|CLOSEUP|CLOSER ON|TIGHT ON|WIDE ON|WIDER|INSERT|POV|BACK TO)\b/
const NARRATIVE_RE = /^(He|She|They|His|Her|Their|Suddenly|Beat\b|Silence|Pause|Later|Meanwhile|Finally|Slowly|Quickly|Behind|Outside|Inside|Across|Camera|We\s+(see|hear|pan|cut|move|follow|watch|are|reveal)|A\s+beat)\b/
const NOISE_RES = [
  /^\(?\s*(CONTINUED|MORE)\s*\)?:?$/i,
  /^(CONTINUED|CONT'D)\s*:?\s*(\(\d+\))?$/i,
  /^[-–—]\s*\d{1,3}\s*[-–—]$/,          // - 12 -
  /^page\s+\d+(\s+of\s+\d+)?$/i,
  /^\d{1,3}[A-Z]?\s+(CONTINUED|\(CONTINUED\))\s*:?\s*\d{0,3}[A-Z]?$/i,
]
const PAGE_NO = /^\d{1,3}\.?$/

const upper = (s) => /[A-Z]/.test(s) && s === s.toUpperCase()
const words = (s) => s.split(/\s+/).filter(Boolean).length
const endsSentence = (s) => /[.!?…:"”)\]]\s*$/.test(s)

function isTransition(t) {
  if (!upper(t) || words(t) > 6) return false
  if (/\bTO:$/.test(t)) return true
  return /^(FADE (IN|OUT)|FADE TO (BLACK|WHITE)|CUT TO BLACK|DISSOLVE|SMASH CUT|MATCH CUT|JUMP CUT|WIPE|IRIS (IN|OUT))\b[^a-z]*$/.test(t) && /[:.]$|TO$|TO BLACK$|TO WHITE$/.test(t)
}

// A character cue: an ALL-CAPS name with an optional (V.O.) style extension.
function charLike(raw) {
  let t = raw.trim().replace(/\s*\^$/, '')
  if (!t || t.length > 46) return null
  const m = /^(.*?)\s*((?:\([^)]*\)\s*)+)$/.exec(t)
  const name = (m ? m[1] : t).trim()
  if (!name || /[a-z]/.test(name) || !/[A-Z]/.test(name)) return null
  if (/[!?:;,.]$/.test(name) && !/\b(JR|SR|MR|MRS|MS|DR|ST)\.$/.test(name)) return null
  if (!/^[A-Z0-9 .'’\-#&/"]+$/.test(name)) return null
  if (words(name) > 4 || NOT_NAMES.has(name) || SCENE_RE.test(name)) return null
  if (isTransition(name)) return null
  return { name, ext: m ? m[2].trim() : '' }
}

const stripMarkup = (s) => s.replace(/\*{1,3}([^*]+)\*{1,3}/g, '$1').replace(/(^|\s)_([^_]+)_(?=\s|[.,;:!?]|$)/g, '$1$2')
const unparen = (s) => s.replace(/^\(\s*/, '').replace(/\s*\)$/, '')

function cleanScene(text) {
  const m = /^(\d+[A-Z]{0,2})\s+/.exec(text)
  let t = text.replace(/\s+/g, ' ').trim()
  if (m) {
    t = t.replace(/^\d+[A-Z]{0,2}\s+/, '')
    t = t.replace(new RegExp('\\s+' + m[1] + '$'), '')
  }
  return t
}

// ----- title block (Fountain "Title: ..." keys, or a plain title / "by" / author block before the first scene) -----
function fountainTitlePage(rawLines) {
  const tp = {}
  let i = 0
  while (i < rawLines.length && !rawLines[i].trim()) i++
  const start = i
  const KEY = /^(title|credit|author|authors|source|draft date|date|contact|copyright|notes|revision)\s*:\s*(.*)$/i
  if (!(i < rawLines.length && KEY.test(rawLines[i].trim()))) return { tp, next: 0 }
  let key = null
  for (; i < rawLines.length; i++) {
    const line = rawLines[i]
    if (!line.trim()) break
    const m = KEY.exec(line.trim())
    if (m && !/^\s/.test(line)) { key = m[1].toLowerCase(); tp[key] = [m[2].trim()] }
    else if (key) tp[key].push(line.trim())
    else break
  }
  const get = (k) => (tp[k] || []).filter(Boolean)
  const out = {}
  if (get('title').length) out.title = stripMarkup(get('title').join(' '))
  const author = get('author').length ? get('author') : get('authors')
  if (author.length) out.author = stripMarkup(author.join(' '))
  if (get('contact').length) out.contact = get('contact').join('\n')
  const date = get('draft date').length ? get('draft date') : get('date')
  if (date.length) out.date = date.join(' ')
  return { tp: out, next: i + (start ? 0 : 0) }
}

function plainTitleBlock(L) {
  // L: parsed line objects. Only the lines before the first scene heading / transition can be a title block.
  const end = L.findIndex((l) => SCENE_RE.test(l.text) || isTransition(l.text))
  if (end <= 0 || end > 14) return { tp: {}, take: 0 }
  const region = L.slice(0, end).map((l) => l.text)
  const b = region.findIndex((t) => /^(written\s+)?by:?$/i.test(t) || /^(written\s+)?by\s+\S/i.test(t))
  const inline = b >= 0 ? /^(?:written\s+)?by\s+(\S.*)$/i.exec(region[b]) : null
  if (b < 0 || (b === 0 && !inline)) return { tp: {}, take: 0 }
  const tp = {}
  const title = region.slice(0, b).join(' ').replace(/^"|"$/g, '').trim()
  if (title) tp.title = title
  let rest = region.slice(b + 1)
  if (inline) tp.author = inline[1].trim()
  else if (rest.length) { tp.author = rest[0]; rest = rest.slice(1) }
  const contact = rest.filter(Boolean)
  if (contact.length) tp.contact = contact.join('\n')
  return { tp, take: end }
}

// ----- layout detection: text copied from a real screenplay (PDF, Final Draft print) keeps its indentation -----
function mode(arr) {
  const m = new Map()
  arr.forEach((x) => m.set(x, (m.get(x) || 0) + 1))
  let best = null, c = 0
  m.forEach((n, k) => { if (n > c || (n === c && best !== null && k < best)) { best = k; c = n } })
  return best
}
function layoutStats(L) {
  if (L.length < 8) return null
  if (L.filter((l) => l.indent >= 4).length / L.length < 0.3) return null
  const lowers = L.filter((l) => /[a-z]/.test(l.text) && !SCENE_RE.test(l.text))
  const scenes = L.filter((l) => SCENE_RE.test(l.text))
  let A
  if (scenes.length) A = mode(scenes.map((l) => l.indent))
  else {
    const counts = new Map()
    lowers.forEach((l) => counts.set(l.indent, (counts.get(l.indent) || 0) + 1))
    const cands = [...counts].filter(([, n]) => n >= 3).map(([k]) => k)
    if (!cands.length) return null
    A = Math.min(...cands)
  }
  const dl = lowers.filter((l) => l.indent >= A + 5 && l.indent <= A + 18).map((l) => l.indent)
  if (dl.length < 3) return null
  const D = mode(dl)
  const ups = L.filter((l) => upper(l.text) && l.text.length <= 40 && l.indent >= D + 4 && l.indent <= D + 28 && !SCENE_RE.test(l.text) && !isTransition(l.text))
  const C = ups.length >= 2 ? mode(ups.map((l) => l.indent)) : null
  return { A, D, C }
}
function layoutKind(ln, lay) {
  const t = ln.text, i = ln.indent
  const near = (x) => x != null && Math.abs(i - x) <= 3
  if (upper(t) && (isTransition(t) || (lay.C != null && i >= lay.C + 10))) return 'transition'
  if (t.startsWith('(') && i > lay.A + 5 && i <= (lay.C ?? lay.D + 14) + 1) return 'paren'
  if (lay.C != null && near(lay.C) && charLike(t)) return 'character'
  if (near(lay.D) && !(lay.C != null && near(lay.C) && Math.abs(i - lay.C) < Math.abs(i - lay.D))) return 'dialogue'
  if (i <= lay.A + 2) return 'action'
  return null
}

// ----- the main entry -----
// input: a string, or an array of { text, kind } (the lines of the editor). opts:
//   fountain: honour Fountain syntax (forced elements, title page keys, boneyard)
//   titleBlock: look for a title / "by" / author block at the top
//   keepKinds: lines that already have a type other than 'action' keep it
//   numbers: the file never has page numbers in it, so a line that is only a number is writing
export function parseScript(input, opts = {}) {
  let raw
  if (typeof input === 'string') {
    let s = input.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ')
    if (opts.fountain) s = s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\[\[[\s\S]*?\]\]/g, '')
    raw = s.split('\n').map((text) => ({ text, kind: null }))
  } else raw = input.map((l) => ({ text: String(l.text ?? '').replace(/\u00a0/g, ' '), kind: l.kind || null }))

  let titlePage = {}
  if (opts.fountain && typeof input === 'string') {
    const f = fountainTitlePage(raw.map((r) => r.text))
    if (f.next) { titlePage = f.tp; raw = raw.slice(f.next) }
  }

  // build line objects, dropping page furniture
  raw = stripHeaders(raw)
  const L = []
  let blank = false
  for (const r of raw) {
    const exp = r.text.replace(/\t/g, '    ')
    const text = exp.trim()
    if (!text) { blank = true; continue }
    if (!r.kind || r.kind === 'action') {
      if (NOISE_RES.some((re) => re.test(text))) continue
      // a page number, unless it comes straight after a name or parenthetical: then it is what the character says
      const above = blank ? null : L.at(-1)
      const spoken = above && (['character', 'paren'].includes(above.kind0) || charLike(above.text) || /^\(.*\)$/.test(above.text))
      if (!opts.numbers && !spoken && PAGE_NO.test(text)) continue
    }
    L.push({ text, indent: exp.length - exp.trimStart().length, blank, kind0: r.kind })
    blank = false
  }

  if (opts.titleBlock && !Object.keys(titlePage).length) {
    const tb = plainTitleBlock(L)
    if (tb.take) { titlePage = tb.tp; L.splice(0, tb.take) }
  }

  const lay = layoutStats(L)
  const hasBlanks = L.some((l) => l.blank)

  // "NAME: dialogue" transcripts
  let colonMode = false
  if (opts.colon !== false) {
    const hits = L.filter((l) => /^[A-Z][A-Z0-9 .'\-#]{0,28}(\s*\([^)]*\))?:\s+\S/.test(l.text) && !SCENE_RE.test(l.text))
    const mixed = L.filter((l) => /^[A-Z][A-Za-z.'\- ]{0,24}:\s+\S/.test(l.text) && /[a-z]/.test(l.text.split(':')[0]))
    const rep = new Map()
    mixed.forEach((l) => { const n = l.text.split(':')[0]; rep.set(n, (rep.get(n) || 0) + 1) })
    colonMode = hits.length >= 3 || (mixed.length >= 6 && [...rep.values()].filter((n) => n >= 2).length >= 2)
  }

  // how often each candidate name shows up, to tell a name from a shouted line of action
  const nameCount = new Map()
  L.forEach((l, i) => { const c = charLike(l.text); if (c) nameCount.set(c.name, (nameCount.get(c.name) || 0) + 1) })

  const names = new Set()
  nameCount.forEach((_n, k) => k.split(' ').forEach((w) => w.length > 1 && names.add(w)))
  const out = []
  const push = (kind, text, ln, fixed = false) => out.push({ kind, text, indent: ln.indent, blank: ln.blank, fixed })
  let prev = null
  for (let i = 0; i < L.length; i++) {
    const ln = L[i]
    const t = ln.text
    const next = L[i + 1]
    const fixed = opts.keepKinds && ln.kind0 && ln.kind0 !== 'action'
    if (fixed) { push(ln.kind0, t, ln, true); prev = ln.kind0; continue }

    // Fountain forced elements
    if (opts.fountain) {
      let m
      if ((m = /^\.(?!\.)\s*(.+)$/.exec(t))) { push('scene', cleanScene(stripMarkup(m[1])), ln); prev = 'scene'; continue }
      if ((m = /^@(.+)$/.exec(t))) { push('character', stripMarkup(m[1]), ln); prev = 'character'; continue }
      if ((m = /^!(.+)$/.exec(t))) { push('action', stripMarkup(m[1]), ln); prev = 'action'; continue }
      if ((m = /^>\s*(.+?)\s*<$/.exec(t))) { push('action', stripMarkup(m[1]), ln); prev = 'action'; continue }
      if ((m = /^>\s*(.+)$/.exec(t))) { push('transition', stripMarkup(m[1]), ln); prev = 'transition'; continue }
      if (/^={3,}$/.test(t) || /^#+\s/.test(t) || /^=\s/.test(t)) continue   // page breaks, sections, synopses
      if ((m = /^~\s*(.+)$/.exec(t))) { push('dialogue', stripMarkup(m[1]), ln); prev = 'dialogue'; continue }
    }
    const clean = opts.fountain ? stripMarkup(t) : t

    if (SCENE_RE.test(clean)) { push('scene', cleanScene(clean), ln); prev = 'scene'; continue }

    if (lay) {
      const k = layoutKind({ ...ln, text: clean }, lay)
      if (k) {
        push(k, k === 'paren' ? unparen(clean) : clean, ln); prev = k
        continue
      }
    }

    if (isTransition(clean)) { push('transition', clean, ln); prev = 'transition'; continue }
    if (/^INTERCUT\b/.test(clean) && upper(clean)) { push('intercut', clean, ln); prev = 'intercut'; continue }

    if (/^\(.*\)$/.test(clean) && ['character', 'paren', 'dialogue'].includes(prev)) { push('paren', unparen(clean), ln); prev = 'paren'; continue }

    if (colonMode) {
      const m = /^([A-Z][A-Za-z0-9 .'\-#]{0,28}?)(\s*\([^)]*\))?:\s+(\S.*)$/.exec(clean)
      if (m && (upper(m[1]) || /^[A-Z][a-z]/.test(m[1])) && !/\d{1,2}:\d\d/.test(clean.slice(0, 12))) {
        push('character', (m[1] + (m[2] || '')).trim(), ln)
        push('dialogue', m[3], { ...ln, blank: false })
        prev = 'dialogue'
        continue
      }
    }

    const c = charLike(clean)
    if (c && next && !SCENE_RE.test(next.text) && !isTransition(next.text)) {
      const nextParen = /^\(/.test(next.text)
      const nextMixed = /[a-z]/.test(next.text)
      const confident = (nameCount.get(c.name) || 0) >= 2 || words(c.name) <= 2 || c.ext || nextParen || ln.blank
      const afterDialogueNoBlank = prev === 'dialogue' && !ln.blank && out.length && !endsSentence(out[out.length - 1].text)
      if ((nextMixed || nextParen) && confident && !afterDialogueNoBlank) { push('character', clean, ln); prev = 'character'; continue }
    }

    if (prev === 'character' || prev === 'paren') { push('dialogue', clean, ln); prev = 'dialogue'; continue }
    if (prev === 'dialogue' && !ln.blank && !out[out.length - 1].fixed) {
      const last = out[out.length - 1]
      const first = clean.split(/[\s,.'’]/)[0].toUpperCase()
      const aboutACharacter = names.has(first) && !/^\S+,/.test(clean)
      const shouty = upper(clean) && (words(clean) >= 3 || NOT_NAMES.has(clean))
      if (!shouty && (!endsSentence(last.text) || !(NARRATIVE_RE.test(clean) || aboutACharacter))) { push('dialogue', clean, ln); prev = 'dialogue'; continue }
    }
    if (upper(clean) && SHOT_RE.test(clean)) { push('shot', clean, ln); prev = 'shot'; continue }
    push('action', clean, ln); prev = 'action'
  }

  // wrapped lines: join the pieces of one paragraph back together
  const lines = []
  for (const o of out) {
    const p = lines[lines.length - 1]
    if (p && !o.blank && !o.fixed && !p.fixed && o.kind === p.kind && (o.kind === 'action' || o.kind === 'dialogue')) {
      const sameIndent = !lay || Math.abs(o.indent - p.indent) <= 1
      const join = o.kind === 'dialogue' ? sameIndent : sameIndent && !(upper(p.text) && !upper(o.text)) && (hasBlanks || !endsSentence(p.text))
      if (join) { p.text += ' ' + o.text; continue }
    }
    lines.push({ kind: o.kind, text: o.text, indent: o.indent, blank: o.blank, fixed: o.fixed })
  }
  return { lines: lines.map(({ kind, text }) => ({ kind, text })), titlePage, layout: !!lay }
}

// ----- Final Draft (.fdx) -----
const decode = (s) => s
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

const FDX_KINDS = { 'scene heading': 'scene', action: 'action', general: 'general', 'cast list': 'castlist', 'new act': 'newact', 'end of act': 'endact', character: 'character', parenthetical: 'paren', dialogue: 'dialogue', transition: 'transition', shot: 'shot' }

// parts of the file whose paragraphs aren't lines of the script
const FDX_ASIDE = ['SceneProperties', 'Summary', 'ScriptNote', 'ScriptNotes', 'HeaderAndFooter']
// Final Draft puts paragraphs inside paragraphs (scene summaries, dual dialogue, notes), so the tags are followed one
// by one. Returns the script's own paragraphs and the title page's, each in reading order.
function fdxParagraphs(xml) {
  const body = [], title = [], path = [], open = [] // path: the tags around this point; open: the paragraphs among them
  const anywhere = !/<Content\b/.test(xml)
  const add = (s) => { if (open.length && path.lastIndexOf('Text') > path.lastIndexOf('Paragraph')) open.at(-1).text += s }
  for (const [, cdata, close, name, attrs, words] of xml.matchAll(/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:[^<>"']|"[^"]*"|'[^']*')*)>|([^<]+)/g)) {
    if (cdata !== undefined) add(cdata)
    else if (words !== undefined) add(decode(words))
    else if (!name) continue // a comment
    else if (close) {
      const at = path.lastIndexOf(name)
      if (at < 0) continue
      path.length = at
      if (name === 'Paragraph') open.pop()
    } else if (!attrs.endsWith('/')) {
      if (name === 'Paragraph') {
        const p = { type: /\bType="([^"]*)"/.exec(attrs)?.[1] || 'Action', text: '' }
        open.push(p)
        if ((anywhere || path.includes('Content')) && !path.some((n) => FDX_ASIDE.includes(n))) (path.includes('TitlePage') ? title : body).push(p)
      }
      path.push(name)
    }
  }
  const tidy = (list) => list.map((p) => ({ ...p, text: p.text.replace(/\s+/g, ' ').trim() })).filter((p) => p.text)
  return { body: tidy(body), title: tidy(title) }
}

export function parseFdx(xml) {
  const { body, title } = fdxParagraphs(xml)
  let titlePage = {}
  if (title.length) {
    const tb = plainTitleBlock([...title, { text: 'INT. END - DAY' }])
    titlePage = Object.keys(tb.tp).length ? tb.tp : { title: title[0].text }
  }
  const lines = []
  for (const p of body) {
    const kind = FDX_KINDS[p.type.toLowerCase()] || 'action'
    lines.push({ kind, text: kind === 'paren' ? unparen(p.text) : kind === 'scene' ? cleanScene(p.text) : p.text })
  }
  return { lines, titlePage, layout: false }
}

export function summarize(lines) {
  const n = {}
  lines.forEach((l) => { n[l.kind] = (n[l.kind] || 0) + 1 })
  return n
}
