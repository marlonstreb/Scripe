// Charts for the graphs panel that show how things are spread across the script.
import { h } from './util.js'
import { normName } from './characters.js'
import { PAGE, blanksBefore, wrapCount, CPL } from '../shared/layout.js'

const TALK = ['character', 'extension', 'paren', 'dialogue']
const empty = () => h('div', { class: 'g-empty' }, 'Nothing to chart yet.')

// one entry per scene heading: its length in printed lines, how much is talk or action, and who speaks
export function scenesOf(lines, resolve) {
  const scenes = []
  let scene = null, prev = null
  for (const l of lines) {
    if (l.kind === 'scene') scenes.push((scene = { heading: l.text.trim(), lines: 0, talk: 0, action: 0, cast: new Set() }))
    if (scene) {
      const n = wrapCount(l.text, CPL[l.kind] || 60)
      scene.lines += n + blanksBefore(l.kind, prev)
      if (TALK.includes(l.kind)) scene.talk += n
      if (l.kind === 'action') scene.action += n
      if (l.kind === 'character') { const name = resolve(normName(l.text)); if (name) scene.cast.add(name) }
    }
    prev = l.kind
  }
  return scenes
}

export const intExt = (heading) => {
  const t = heading.toUpperCase().replace(/^\s*\d+[A-Z]?\s+/, '')
  if (/^(INT\.?\s*\/\s*EXT|EXT\.?\s*\/\s*INT|I\s*\/\s*E)/.test(t)) return 'INT/EXT'
  return /^INT\b/.test(t) ? 'INT' : /^EXT\b/.test(t) ? 'EXT' : 'Unmarked'
}
export const timeOfDay = (heading) => {
  const t = heading.toUpperCase().split(/\s+[-–—]\s+/).slice(1).join(' ')
  if (/\b(DAWN|DUSK|SUNRISE|SUNSET|EVENING)\b/.test(t)) return 'Dawn / dusk'
  if (/NIGHT/.test(t)) return 'Night'
  return /\b(DAY|DAYTIME|MORNING|AFTERNOON|NOON)\b/.test(t) ? 'Day' : 'Unmarked'
}

// a clickable column: the whole height can be hovered, the colour shows the value
const column = (style, title, onclick, cls = '') => h('button', { class: 'g-col ' + cls, style, title, onclick })
// A column per scene. Scenes that don't fit across carry on in another graph below, each captioned with the scenes
// and pages it covers. `pages` holds [first, last] page for every scene.
const range = (one, many, a, b) => (a === b ? `${one} ${a}` : `${many} ${a}-${b}`)
function wrapped(scenes, pages, width, gap, cls, makeColumn) {
  const narrowest = 0.375 * parseFloat(getComputedStyle(document.documentElement).fontSize) // as set in the stylesheet
  const fit = Math.max(1, Math.floor((width + gap) / (narrowest + gap)))
  // once there is more than one graph, a column is the same width in all of them
  const size = scenes.length > fit ? `; flex: 0 0 calc((100% - ${(fit - 1) * gap}px) / ${fit})` : ''
  const graphs = []
  for (let from = 0; from < scenes.length; from += fit) {
    const part = scenes.slice(from, from + fit), span = pages.slice(from, from + part.length)
    const label = [range('Sc.', 'Sc.', from + 1, from + part.length), span.length ? range('Pg.', 'Pgs.', span[0][0], span.at(-1)[1]) : ''].filter(Boolean).join(', ')
    graphs.push(h('div', { class: 'g-span' }, label), h('div', { class: 'g-cols ' + cls }, ...part.map((s, j) => makeColumn(s, from + j, size))))
  }
  return h('div', {}, ...graphs)
}

export function sceneLengths(scenes, pages, onScene, width) {
  if (!scenes.length) return empty()
  const lengths = scenes.map((s) => s.lines / PAGE.LINES)
  const most = Math.max(...lengths) // one scale for every graph
  return wrapped(scenes, pages, width, 1, 'g-length', (s, i, size) => {
    // under a page reads in eighths, the usual script measure; a page or more in decimal pages
    const eighths = Math.max(1, Math.round(lengths[i] * 8))
    const len = eighths < 8 ? `${eighths}/8 page` : `${lengths[i].toFixed(1)} ${lengths[i].toFixed(1) === '1.0' ? 'page' : 'pages'}`
    return column(`--v: ${(lengths[i] / most) * 100}%${size}`, `${i + 1}. ${s.heading}: ${len}`, () => onScene(i))
  })
}

// the same columns, split between talk and action
export function talkByScene(scenes, pages, onScene, width) {
  if (!scenes.length) return empty()
  return wrapped(scenes, pages, width, 0, 'g-talk', (s, i, size) => {
    const share = s.talk + s.action ? Math.round((s.talk / (s.talk + s.action)) * 100) : 0
    return column(`--v: ${share}%${size}`, `${i + 1}. ${s.heading}: ${share}% dialogue`, () => onScene(i), 'g-split')
  })
}

const mainCast = (scenes, max) => {
  const count = new Map()
  for (const s of scenes) for (const n of s.cast) count.set(n, (count.get(n) || 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1]).slice(0, max).map(([n]) => n)
}

export function presence(scenes, onScene) {
  const cast = mainCast(scenes, 12)
  if (!cast.length) return empty()
  return h('div', {}, ...cast.map((name) => h('div', { class: 'g-track' }, h('span', { class: 'g-name', title: name }, name),
    h('div', {}, ...scenes.map((s, i) => h('i', { class: s.cast.has(name) ? 'on' : '', title: `Scene ${i + 1}: ${s.heading}`, onclick: s.cast.has(name) ? () => onScene(i) : null }))))))
}

export function sharedScenes(scenes) {
  const cast = mainCast(scenes, 8)
  if (cast.length < 2) return empty()
  const short = (n) => n.slice(0, 3)
  return h('table', { class: 'g-grid' },
    h('tr', {}, h('th'), ...cast.map((n) => h('th', { title: n }, short(n)))),
    ...cast.map((a) => h('tr', {}, h('th', { title: a }, a), ...cast.map((b) => {
      const n = a === b ? 0 : scenes.filter((s) => s.cast.has(a) && s.cast.has(b)).length
      return h('td', { class: n ? 'on' : '', title: a === b ? a : `${a} and ${b}: ${n}` }, a === b ? '·' : String(n))
    }))))
}

const PARTS = [['added', 'New'], ['rewritten', 'Rewritten'], ['cut', 'Cut']]
// round a maximum up to 1, 2 or 5 times a power of ten, so the scale reads cleanly
const niceMax = (n) => { const p = 10 ** Math.floor(Math.log10(Math.max(n, 10))); return [1, 2, 5, 10].map((k) => k * p).find((v) => v >= n) }

// stacked columns for the last 14 days with edits, on a scale that fits the busiest one
export function progress(days) {
  const rows = [...days].sort(([a], [b]) => a.localeCompare(b)).slice(-14)
    // days recorded before rewrites were tracked only have a start and end word count
    .map(([day, v]) => [day, 'added' in v ? v : { added: Math.max(0, v.end - v.start), rewritten: 0, cut: Math.max(0, v.start - v.end) }])
  if (!rows.length) return h('div', { class: 'g-empty' }, 'Starts recording with your next edit.')
  const max = niceMax(Math.max(...rows.map(([, v]) => v.added + v.rewritten + v.cut)))
  const date = (d) => new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  return h('div', {},
    h('div', { class: 'g-plot' },
      h('div', { class: 'g-axis' }, ...[max, max / 2, 0].map((n) => h('span', {}, n.toLocaleString()))),
      h('div', { class: 'g-days' }, ...rows.map(([day, v]) => h('div', { title: `${date(day)}: ${PARTS.map(([k, label]) => `${v[k]} ${label.toLowerCase()}`).join(', ')}` },
        ...PARTS.map(([k]) => h('i', { class: 'g-' + k, style: { height: (v[k] / max) * 100 + '%' } })))))),
    h('div', { class: 'g-dates' }, h('span', {}, date(rows[0][0])), rows.length > 1 ? h('span', {}, date(rows.at(-1)[0])) : ''),
    h('div', { class: 'g-key' }, ...PARTS.map(([k, label]) => h('span', {}, h('i', { class: 'g-' + k }), label))))
}
