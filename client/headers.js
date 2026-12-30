// Finds and drops page headers ("Gadget  2023-04-21  FINAL Shooting Script  126.") in pasted scripts.
const MON = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?'
const DATE = new RegExp(`\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.](?:\\d{4}|\\d{2})|${MON}\\s*\\d{1,2}(?:st|nd|rd|th)?,?\\s*\\d{4}|\\d{1,2}\\s*${MON},?\\s*\\d{4}`, 'gi')
const STRONG = /FINAL|Final(?=\s*(?:Draft|Shooting))|SHOOTING SCRIPT|Shooting Script|\b(?:White|Blue|Pink|Yellow|Green|Goldenrod|Buff|Salmon|Cherry|Tan|WHITE|BLUE|PINK|YELLOW|GREEN|GOLDENROD|BUFF|SALMON|CHERRY|TAN)\s*(?:Revisions?|REVISIONS?|Rev\.|REV\.|Draft|DRAFT|Pages|PAGES)/g
const WEAK = /Revisions?|REVISIONS?|Draft|DRAFT/g
const MINOR = /^(of|the|and|a|an|in|on|to|for)$/
function read(line) {
  const date = line.search(DATE) >= 0
  let rest = line.replace(DATE, '  ')
  const strong = rest.search(STRONG) >= 0
  rest = rest.replace(STRONG, '  ')
  const weak = rest.search(WEAK) >= 0
  rest = rest.replace(WEAK, '  ')
  const n = /(?<!\d)(\d{1,3})[A-Z]?\.\s*$/.exec(rest)
  if (n) rest = rest.slice(0, n.index)
  rest = rest.replace(/[-–—|()/]+/g, ' ').replace(/\b(Mr|Mrs|Dr|St)\./g, '$1').trim()
  const w = rest.split(/\s+/).filter(Boolean)
  const titleish = w.length <= 8 && !/[.!?,;]/.test(rest) && w.every((x) => /^[A-Z0-9"'#&“]/.test(x) || MINOR.test(x))
  return { date, strong, weak, num: n ? +n[1] : null, rest, titleish, bare: !rest && (date || strong || weak || !!n) }
}
export function stripHeaders(rows) {
  const L = rows.map((r, i) => ({ i, t: r.text.trim(), ok: !r.kind || r.kind === 'action' })).filter((l) => l.t)
  L.forEach((l) => Object.assign(l, read(l.t)))
  const drop = new Set(), titles = new Set()
  const mark = (l) => { drop.add(l.i); if (l.rest) titles.add(l.rest.toLowerCase()) }
  // whole header on one line
  for (const l of L) if (l.ok && l.titleish && l.num !== null && (l.date || l.strong || (l.weak && /\S\s{2,}\S/.test(l.t)))) mark(l)
  // lines that recur a page apart with only the number or date changing
  const groups = new Map()
  for (const l of L) {
    if (!l.ok || !l.titleish || !(l.date || l.strong || l.weak || l.num !== null) || l.bare) continue
    const k = l.t.replace(DATE, '#').replace(/\d+/g, '#').replace(/\s+/g, '').toLowerCase()
    groups.set(k, [...(groups.get(k) || []), l])
  }
  for (const g of groups.values()) {
    const paged = g.every((l, j) => !j || (l.i - g[j - 1].i >= 15 && (l.num === null || l.num > g[j - 1].num)))
    if (g.length > 1 && paged && (g[0].num !== null || g[0].date)) g.forEach(mark)
  }
  // a header split over several lines: a run of pieces holding a page number plus a date or draft label
  for (let a = 0; a < L.length; a++) {
    let b = a
    while (b < L.length && L[b].ok && L[b].bare) b++
    const run = L.slice(a, b)
    if (run.some((l) => l.num !== null) && run.some((l) => l.date || l.strong || l.weak)) {
      run.forEach(mark)
      const before = L[a - 1]
      // the title on its own line, known from another header or repeated before several of them
      if (before?.ok && before.titleish && (titles.has(before.t.toLowerCase()) || L.filter((l, j) => l.t === before.t && L[j + 1]?.bare).length > 1)) mark(before)
    }
    if (b > a) a = b - 1
  }
  return rows.filter((_, i) => !drop.has(i))
}
