import { h } from './util.js'
import { normName } from './characters.js'
import { scenesOf, intExt, timeOfDay, sceneLengths, talkByScene, presence, sharedScenes, progress } from './graphcharts.js'

const words = (s) => s.split(/\s+/).filter(Boolean)
const setOf = (s) => new Set(words(s))

const FEMALE_NAMES = setOf(`mary patricia jennifer linda elizabeth barbara susan jessica sarah karen nancy lisa betty margaret sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine christine debra rachel carolyn janet catherine maria heather diane ruth julie olivia joyce virginia victoria kelly lauren christina joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa ann sara madison frances kathryn janice jean abigail alice julia judy sophia grace denise amber doris marilyn danielle beverly isabella theresa diana natalie brittany charlotte marie kayla alexis lori claire eve ellen holly jane lucy molly nora paula rose ruby sally tina wendy zoe ivy iris june kate katie kim leah lily mia nina penny rita rosa tess vera willa ada beth bonnie carla cora dana edna elaine erin fiona gina hazel ida jill joy lena lois lynn maya meg nell pearl polly quinn ramona sadie stella sue tara una vicky yvonne amelia ava chloe ella sofia scarlett aria layla riley zoey penelope camila luna mila gianna eleanor annie betsy cathy dolly flora gwen jenny josie judy karla lola maggie nadia olga rhonda selma trudy ursula val wilma`)
const MALE_NAMES = setOf(`james robert john michael david william richard joseph thomas charles christopher daniel matthew anthony mark donald steven paul andrew joshua kenneth kevin brian george timothy ronald edward jason jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry douglas zachary peter kyle walter ethan jeremy harold keith christian roger noah gerald carl terry sean austin arthur lawrence jesse dylan bryan joe jordan billy bruce albert willie gabriel logan alan juan wayne roy ralph randy eugene vincent russell elijah louis bobby philip johnny bill bob jim tom tim tony dan dave mike pete rick rob sam steve ted vic walt will zach al ben bud chad chuck cliff dean don doug earl ed fred gil glen hank hal ian jake jeff jon karl lance len leo lou max mel neil nick norm oscar otto phil ray rex rod ron russ sid stan stu vern victor wes wyatt andy art barry bert cal clay cole dale dirk drew duke dwight finn gus hugh ivan jay joel kurt lee luke mason miles nate noel owen paco pablo rafael rico seth todd troy`)
const FEMALE_WORDS = setOf(`mother mom mum mommy mama grandmother grandma granny nana woman women girl lady ladies sister aunt queen wife daughter ms miss mrs madam madame waitress actress hostess princess maid nun girlfriend widow bride duchess goddess witch female stewardess`)
// male words double as "this line is about a man" detectors
const MALE_WORDS = setOf(`father dad daddy papa grandfather grandpa man men boy boys guy guys husband boyfriend brother son sons uncle sir mr king gentleman gentlemen waiter actor prince groom nephew fiance fianc\u00e9 male he him his himself he's he'll he'd lord dude fella bloke`)

// 'male' | 'female' | '' from the card dropdown, or else a guess from the name
function genderOf(name, genders) {
  const g = genders.get(name)
  if (g === 'male' || g === 'female') return g
  const toks = name.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(Boolean)
  for (const t of toks) { if (FEMALE_WORDS.has(t)) return 'female'; if (MALE_WORDS.has(t)) return 'male' }
  for (const t of toks) { if (FEMALE_NAMES.has(t)) return 'female'; if (MALE_NAMES.has(t)) return 'male' }
  return ''
}

const TIME_RE = /^(DAY|NIGHT|MORNING|AFTERNOON|EVENING|DAWN|DUSK|SUNSET|SUNRISE|LATER|CONTINUOUS|CONTINUOUS ACTION|SAME|SAME TIME|MOMENTS LATER|MOMENTS EARLIER|EARLIER|NOON|MIDNIGHT|DAYTIME|NIGHTTIME|LATER THAT (DAY|NIGHT)|LATE (NIGHT|AFTERNOON)|EARLY (MORNING|EVENING))\.?$/i
function locationOf(heading) {
  let t = heading.replace(/^\s*\d+[A-Z]?\s+/, '').replace(/\s+\d+[A-Z]?\s*$/, '').trim().toUpperCase()
  t = t.replace(/^(INT\.?\s*\/\s*EXT\.?|EXT\.?\s*\/\s*INT\.?|I\s*\/\s*E\.?|INT\.?|EXT\.?|EST\.?)\s+/, '')
  const parts = t.split(/\s+[-\u2013\u2014]\s+/).map((p) => p.trim()).filter(Boolean)
  if (parts.length > 1 && TIME_RE.test(parts[parts.length - 1])) parts.pop()
  return parts.join(' - ').replace(/[.\s]+$/, '')
}

// speeches (one per character cue with dialogue) and the location of every scene
export function parseScript(lines, resolve = (n) => n) {
  const speeches = [], scenes = []
  let scene = -1, cur = null
  for (const l of lines) {
    if (l.kind === 'scene') {
      scene++; cur = null
      const loc = locationOf(l.text)
      if (loc) scenes.push({ text: l.text.trim(), location: loc })
      else scenes.push({ text: l.text.trim(), location: '' })
    } else if (l.kind === 'character') {
      const name = resolve(normName(l.text))
      cur = name ? { name, text: '', scene } : null
      if (cur) speeches.push(cur)
    } else if (l.kind === 'dialogue') {
      if (cur) cur.text += (cur.text ? ' ' : '') + l.text.trim()
    } else if (l.kind !== 'paren' && l.kind !== 'extension') cur = null
  }
  return { speeches: speeches.filter((s) => s.text.trim()), scenes }
}

const PALETTE = ['var(--accent)', '#6d6d78', '#e0a526', '#3aa17e', '#8e5bd1', '#d9578a', '#4cb4d6', '#7a8a3b', '#9a9aa2']

const hidden = new Set() // charts with the Other slice hidden (a view toggle, not saved)
function pieOf(data, unit) {
  const total = data.reduce((a, d) => a + d.value, 0)
  if (!total) return h('div', { class: 'g-empty' }, 'Nothing to chart yet.')
  const sorted = [...data].sort((a, b) => b.value - a.value)
  let rows = sorted
  const chart = unit === 'scenes' ? 'loc' : 'talk'
  if (sorted.length > 8 && hidden.has(chart)) rows = sorted.slice(0, 8)
  else if (sorted.length > 8) rows = [...sorted.slice(0, 8), { label: 'Other', value: sorted.slice(8).reduce((a, d) => a + d.value, 0) }]
  const shown = rows.reduce((a, d) => a + d.value, 0) // percentages and slices cover only what is on the chart
  const R = 70, C = 80
  let a0 = -Math.PI / 2
  const slices = rows.map((d, i) => {
    const f = d.value / shown, a1 = a0 + f * Math.PI * 2
    const col = PALETTE[i % PALETTE.length]
    const path = f >= 0.9999
      ? `<circle cx="${C}" cy="${C}" r="${R}" style="fill:${col}"><title>${esc(d.label)}</title></circle>`
      : `<path d="M${C} ${C} L${(C + R * Math.cos(a0)).toFixed(2)} ${(C + R * Math.sin(a0)).toFixed(2)} A${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${(C + R * Math.cos(a1)).toFixed(2)} ${(C + R * Math.sin(a1)).toFixed(2)} Z" style="fill:${col}" stroke="#38383b" stroke-width="1"><title>${esc(d.label)}: ${d.value} ${unit} (${(f * 100).toFixed(1)}%)</title></path>`
    a0 = a1
    return path
  })
  const svg = h('div', { class: 'g-pie' })
  const box = h('input', { type: 'checkbox', checked: hidden.has(chart), onchange: (e) => { hidden[e.target.checked ? 'add' : 'delete'](chart); const el = e.target.closest('.g-pie').parentElement; el.parentElement.replaceChildren(pieOf(data, unit)) } })
  svg.innerHTML = `<svg viewBox="0 0 160 160" width="160" height="160">${slices.join('')}</svg>`
  const legend = h('div', { class: 'g-legend' }, ...rows.map((d, i) => h('div', { class: 'g-row' },
    h('span', { class: 'g-dot', style: { background: PALETTE[i % PALETTE.length] } }),
    h('span', { class: 'g-name', title: d.label }, d.label),
    h('span', { class: 'g-val' }, `${(d.value / shown * 100).toFixed(0)}%`))))
  if (sorted.length <= 8) return h('div', { class: 'g-chart' }, svg, legend)
  svg.append(h('label', { class: 'g-hint' }, box, ' Hide "Other"'))
  return h('div', { class: 'g-chart' }, svg, legend)
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))

// ---------- Bechdel ----------
function mentionsMan(text, maleNames) {
  const allCaps = text === text.toUpperCase()
  for (const raw of text.replace(/[\u2019]/g, "'").match(/[A-Za-z']+/g) || []) {
    const t = raw.toLowerCase().replace(/^'+|'+$/g, '')
    if (MALE_WORDS.has(t)) return true
    const proper = allCaps || /^[A-Z][a-z']+$/.test(raw)
    if (proper && (MALE_NAMES.has(t) || maleNames.has(t))) return true
  }
  return false
}

function bechdel(lines, genders, resolve) {
  const { speeches, scenes } = parseScript(lines, resolve)
  const names = [...new Set(speeches.map((s) => s.name))]
  const female = names.filter((n) => genderOf(n, genders) === 'female')
  const maleNames = new Set()
  for (const n of names) if (genderOf(n, genders) === 'male') for (const t of n.toLowerCase().split(/\s+/)) maleNames.add(t)
  const res = { female, a: female.length >= 2, b: false, c: false, pair: null }
  if (!res.a) return res
  let exchange = null
  for (let i = 0; i + 1 < speeches.length; i++) {
    const x = speeches[i], y = speeches[i + 1]
    if (x.scene !== y.scene || x.name === y.name) continue
    if (genderOf(x.name, genders) !== 'female' || genderOf(y.name, genders) !== 'female') continue
    res.b = true
    if (!mentionsMan(x.text, maleNames) && !mentionsMan(y.text, maleNames)) { exchange = [x, y]; break }
  }
  if (exchange) { res.c = true; res.pair = [exchange[0].name, exchange[1].name]; res.scene = scenes[exchange[0].scene]?.text || '' }
  return res
}

// a headed group of charts, with a line above it
const section = (title, ...body) => [h('hr', { class: 'g-rule' }), h('h3', { class: 'g-head' }, title), ...body]
const chart = (title, note, ...body) => [h('h4', { class: 'g-title' }, title), note ? h('div', { class: 'g-sub' }, note) : '', ...body]

export function createGraphBar({ getLines, getGenders, getResolver = () => (n) => n, getProgress = () => [], onScene, onClose, getScenePages = () => [] }) {
  let mode = 'speeches'
  let bechdelOn = false
  let timer = null

  const modeBtns = {
    speeches: h('button', { class: 'g-seg on', onclick: () => setMode('speeches') }, '# of speeches'),
    chars: h('button', { class: 'g-seg', onclick: () => setMode('chars') }, 'Total letters'),
  }
  const chartA = h('div'), chartB = h('div'), result = h('div', { class: 'g-result' }), stats = h('div'), counts = h('div')
  const slot = () => h('div')
  const charts = { length: slot(), split: slot(), balance: slot(), presence: slot(), shared: slot(), intExt: slot(), time: slot(), progress: slot() }
  const tally = (list) => [...list.reduce((m, x) => m.set(x, (m.get(x) || 0) + 1), new Map())].map(([label, value]) => ({ label, value }))
  const testBtn = h('button', { class: 'primary g-test', onclick: () => { bechdelOn = true; paint() } }, 'Test for Bechdel test')

  function setMode(m) {
    mode = m
    for (const [k, b] of Object.entries(modeBtns)) b.classList.toggle('on', k === m)
    paint()
  }

  // the scene-by-scene graphs are redrawn when their width changes, since that changes how many scenes fit across
  let sceneList = []
  const byScene = [['split', talkByScene], ['length', sceneLengths]].map(([key, draw]) => {
    const box = charts[key]
    let width = 0
    const redraw = () => {
      width = box.clientWidth
      box.replaceChildren(draw(sceneList, getScenePages(), onScene, width || 300))
    }
    new ResizeObserver(() => { if (box.clientWidth && box.clientWidth !== width) redraw() }).observe(box)
    return redraw
  })

  function paint() {
    const lines = getLines()
    const resolve = getResolver()
    const { speeches, scenes } = parseScript(lines, resolve)
    const by = new Map()
    for (const s of speeches) by.set(s.name, (by.get(s.name) || 0) + (mode === 'speeches' ? 1 : s.text.length))
    chartA.replaceChildren(pieOf([...by].map(([label, value]) => ({ label, value })), mode === 'speeches' ? 'speeches' : 'characters'))
    const loc = new Map()
    for (const s of scenes) if (s.location) loc.set(s.location, (loc.get(s.location) || 0) + 1)
    chartB.replaceChildren(pieOf([...loc].map(([label, value]) => ({ label, value })), 'scenes'))
    const list = scenesOf(lines, resolve)
    const sum = (key) => list.reduce((n, s) => n + s[key], 0)
    charts.balance.replaceChildren(pieOf([{ label: 'Dialogue', value: sum('talk') }, { label: 'Action', value: sum('action') }].filter((d) => d.value), 'lines'))
    sceneList = list
    byScene.forEach((redraw) => redraw())
    charts.presence.replaceChildren(presence(list, onScene))
    charts.shared.replaceChildren(sharedScenes(list))
    charts.intExt.replaceChildren(pieOf(tally(list.map((s) => intExt(s.heading))), 'scenes'))
    charts.time.replaceChildren(pieOf(tally(list.map((s) => timeOfDay(s.heading))), 'scenes'))
    charts.progress.replaceChildren(progress(getProgress()))
    const words = lines.map((l) => l.text).join(' ').toLowerCase().replace(/’/g, "'").match(/[\p{L}\p{N}]+(?:'\p{L}+)*/gu) || []
    const top = (list) => { const m = new Map(); list.forEach((x) => m.set(x, (m.get(x) || 0) + 1)); return [...m].sort((a, b) => b[1] - a[1])[0]?.[0] }
    const stop = new Set("a an the and or but if of to in on at by for with from as is are was were be been am i you he she it we they me him her us them my your his its our their this that these those not no do does did so up out what there here have has had will would can could just all i'm it's don't you're".split(' '))
    const avg = words.length ? (words.join('').replace(/'/g, '').length / words.length).toFixed(1) : '–'
    stats.replaceChildren(...[['Most used letter', top(words.join('').match(/\p{L}/gu) || [])?.toUpperCase()], ['Average word length', avg], ['Most common word', top(words.filter((w) => !stop.has(w) && /\p{L}/u.test(w)))]]
      .map(([k, v]) => h('div', { class: 'g-stat' }, h('span', {}, k), h('strong', {}, v || '–'))))
    if (bechdelOn) {
      const r = bechdel(lines, getGenders(), resolve)
      const mark = (ok, text) => h('div', { class: 'g-crit ' + (ok ? 'ok' : 'no') }, (ok ? '\u2713 ' : '\u2717 ') + text)
      const pass = r.a && r.b && r.c
      result.replaceChildren(
        h('div', { class: 'g-verdict ' + (pass ? 'pass' : 'fail'), title: pass ? 'Passes the Bechdel test' : 'Does not pass the Bechdel test' }, pass ? '\u2713' : '\u2717'),
        h('div', { class: 'g-crits' },
          mark(r.a, r.a ? `Two or more women: ${r.female.slice(0, 4).join(', ')}${r.female.length > 4 ? '\u2026' : ''}` : `Needs two named women (found ${r.female.length})`),
          mark(r.b, r.b ? 'Women speak to each other' : 'No scene has two women speaking to each other'),
          mark(r.c, r.c ? `Not about a man: ${r.pair.join(' & ')}` : 'Their talk always mentions a man'),
          h('div', { class: 'g-hint' }, '')))
    } else result.replaceChildren()
  }

  const el = h('div', { class: 'gbar', style: { display: 'none' } },
    h('div', { class: 'cbar-head' }, h('strong', {}, 'Script graphs'), h('span', { class: 'spacer' }), h('button', { class: 'ghost', onclick: () => onClose() }, '\u2715')),
    ...section('Dialogue',
      ...chart('Dialogue by character', '', h('div', { class: 'g-segs' }, modeBtns.speeches, modeBtns.chars), chartA),
      ...chart('Dialogue vs. action', 'Share of printed lines', charts.balance),
      h('div', { class: 'g-sub g-by-scene' }, 'Scene by scene'), charts.split,
        h('div', { class: 'g-key' }, h('span', {}, h('i', { class: 'g-added' }), 'Dialogue'), h('span', {}, h('i', { class: 'g-cut' }), 'Action'))),
    ...section('Characters',
      ...chart('Presence', 'The scenes each character speaks in', charts.presence),
      ...chart('Who shares scenes', 'Scenes where both speak', charts.shared),
      ...chart('Bechdel test', '', testBtn, result)),
    ...section('Words and letters', counts, stats),
    ...section('Production',
      ...chart('Scene length', 'In pages', charts.length),
      ...chart('Locations', 'Share of scenes set in each location', chartB),
      ...chart('Interior / exterior', '', charts.intExt),
      ...chart('Day / night', '', charts.time)),
    ...section('Writing progress',
      ...chart('Words changed per day', 'Edits from all users', charts.progress)))

  return {
    el,
    refresh() {          // live: called on every edit, repainted at most every 350 ms and only while the bar is open
      if (!el.closest('.rs.open') || el.style.display === 'none') return
      clearTimeout(timer)
      timer = setTimeout(paint, 350)
    },
    paintNow: paint,
    setCounts(words, chars) {   // live, including the selection, even between repaints
      counts.replaceChildren(...[['Words', words], ['Characters', chars]].map(([k, v]) => h('div', { class: 'g-stat' }, h('span', {}, k), h('strong', {}, String(v)))))
    },
  }
}
