// Beat sheets and other story structures.

import { findButton } from './findreplace.js'
import * as Y from 'yjs'
import { spellButton } from './spellcheck.js'
import { h, bindText, SETUP } from './util.js'

// Save the Cat beats. Page targets assume a ~110 page script.
export const BEATS = [
  ['opening', 'Opening Image', 'Page 1', 'The first snapshot of the hero and their world before the story changes anything. Show the "before."'],
  ['theme', 'Theme Stated', 'Page 5', 'Someone says the lesson of the movie out loud, and the hero ignores it. What is it?'],
  ['setup', 'Set-Up', 'Pages 1-10', "Who is the hero, what's wrong in their life, and what do they need to change?"],
  ['catalyst', 'Catalyst', 'Page 12', 'The inciting incident. The thing that knocks the hero\'s life off course.'],
  ['debate', 'Debate', 'Pages 12-25', 'Should the hero go? Doubt, fear, and the last chance to turn back.'],
  ['break2', 'Break into Two', 'Page 25', 'The hero makes a choice and enters the upside-down world of Act Two.'],
  ['bstory', 'B Story', 'Page 30', 'A new character or relationship that carries the theme and helps the hero change.'],
  ['fun', 'Fun and Games', 'Pages 30-55', 'The promise of the premise. This is the stuff the poster and trailer sell.'],
  ['midpoint', 'Midpoint', 'Page 55', 'A false victory or false defeat. The stakes go up and the hero stops just reacting.'],
  ['badguys', 'Bad Guys Close In', 'Pages 55-75', 'External pressure and internal doubt tighten. The team falls apart.'],
  ['lost', 'All Is Lost', 'Page 75', 'The lowest point. Something or someone important is gone: the "whiff of death."'],
  ['dark', 'Dark Night of the Soul', 'Pages 75-85', 'The hero wallows, then finds the answer hidden in the theme.'],
  ['break3', 'Break into Three', 'Page 85', 'Combining A story and B story, the hero chooses to fight on with what they learned.'],
  ['finale', 'Finale', 'Pages 85-110', 'The hero proves they changed, defeats the problem, and the world is set right.'],
  ['final', 'Final Image', 'Page 110', 'The opposite of the opening image. Proof that change happened.'],
]

// Other story structures. Keys are prefixed so each structure keeps its own notes when you switch between them.
const ACT3 = [
  ['a3_setup', 'Act One: Setup', 'Pages 1-25', 'Introduce the hero, their world, and what is missing in their life. Ends when the story is set in motion.'],
  ['a3_pp1', 'Plot Point One', 'Page 25', 'The event or choice that ends Act One and throws the hero into the main conflict.'],
  ['a3_conf', 'Act Two: Confrontation', 'Pages 25-85', 'The hero pursues the goal while obstacles and opposition grow. The longest act.'],
  ['a3_mid', 'Midpoint', 'Page 55', 'A turn in the middle of Act Two that raises the stakes or changes what the hero is after.'],
  ['a3_pp2', 'Plot Point Two', 'Page 85', 'The low point or last twist that spins the story into Act Three.'],
  ['a3_res', 'Act Three: Resolution', 'Pages 85-110', 'The final confrontation and its aftermath. The central question is answered.'],
]
const ACT4 = [
  ['a4_1', 'Act 1', 'Pages 1-25', 'Set-up: the hero, the world, the problem, and the choice that launches the story.'],
  ['a4_2', 'Act 2', 'Pages 25-55', 'The hero enters the new situation and pursues the goal. Ends at the midpoint turn.'],
  ['a4_2b', 'Act 2 Part 2', 'Pages 55-85', 'After the midpoint, pressure builds and things get worse, down to the lowest point.'],
  ['a4_3', 'Act 3', 'Pages 85-110', 'The hero makes a final push, the conflict is settled, and the new normal is shown.'],
]
const ACT5 = [
  ['a5_expo', 'Act 1: Exposition', 'Pages 1-15', 'Introduce the characters, setting, and the situation before things change.'],
  ['a5_rise', 'Act 2: Rising Action', 'Pages 15-45', 'The conflict starts, complications pile up, and tension builds.'],
  ['a5_climax', 'Act 3: Climax', 'Pages 45-70', 'The turning point where the conflict peaks and the hero\'s fortunes change.'],
  ['a5_fall', 'Act 4: Falling Action', 'Pages 70-95', 'The consequences play out and the story heads toward its last confrontation.'],
  ['a5_res', 'Act 5: Resolution', 'Pages 95-110', 'Loose ends are tied up and the new state of the world is shown.'],
]
const STRUCTURES = {
  cat: { label: 'Save the Cat (15 beats)', beats: BEATS },
  act3: { label: '3 act', beats: ACT3 },
  act4: { label: '4 act', beats: ACT4 },
  act5: { label: '5 act', beats: ACT5 },
}

// Reference text for the cat panel on the script page: [name, pages, description, sub-points]. Written as plain summaries of each beat.
export const BEAT_GUIDE = [
  ['Opening Image', 'Page 1', 'A single picture of the hero and their world before the story changes anything. It sets the tone, the style, and the starting point. The Final Image will answer it.', []],
  ['Theme Stated', 'Page 5', 'Early on, someone (usually not the hero) says what the story is really about, often in passing. The hero does not understand it yet and will not until the end.', []],
  ['Set-Up', 'Pages 1-10', 'Show the hero\'s everyday life, the people around them, and what is wrong or missing. Plant the flaws the story will test, and make clear what has to change.', []],
  ['Catalyst', 'Page 12', 'The inciting incident: bad news, an arrival, an offer, a loss. Something happens that the hero cannot ignore, and the old life is knocked off balance.', []],
  ['Debate', 'Pages 12-25', 'The hero hesitates. Is this really something to do? The hero weighs the risk and is afraid, and this is the last chance to turn back.', []],
  ['Break into Two', 'Page 25', 'The hero makes an active choice and leaves the old world for a new one. Act Two starts here. The hero has to decide; being pushed does not count.', []],
  ['B Story', 'Page 30', 'A new character or relationship arrives, often a love interest, friend, or mentor. This story carries the theme and gives the hero a way to learn what they need.', []],
  ['Fun and Games', 'Pages 30-55', 'The promise of the premise. This is what the poster and trailer sell: the hero explores the new world, and the audience gets the situations they came for. Stakes stay fairly low.', []],
  ['Midpoint', 'Page 55', 'A false victory or a false defeat. The stakes go up, the fun is over, and the hero stops reacting and starts to act. A ticking clock often appears.', []],
  ['Bad Guys Close In', 'Pages 55-75', 'The opposition regroups and pushes harder while trouble inside the hero\'s team grows. The hero\'s old flaw comes back and things start to come apart.', []],
  ['All Is Lost', 'Page 75', 'The lowest point. The hero loses something or someone important, and the plan falls apart. There is a "whiff of death": a mentor dies, a relationship ends, or something symbolic is gone.', []],
  ['Dark Night of the Soul', 'Pages 75-85', 'The hero sits in the loss and despair. This pause is where the hero finally faces the truth, and the answer starts to show itself.', []],
  ['Break into Three', 'Page 85', 'The answer arrives, often through the B story and the theme. The hero commits to a new plan, and the A story and B story come together.', []],
  ['Finale', 'Pages 85-110', 'The hero uses what they have learned to beat the problem and build a new world in place of the old one. It tends to run in five parts.', ['Gathering the team', 'Executing the plan', 'High tower surprise', 'Dig deep down', 'Executing the new plan']],
  ['Final Image', 'Page 110', 'The opposite of the Opening Image. It shows that the hero has changed and the world with them.', []],
]

export function mountBeats(root, ydoc, editable, { projectId, onImport }) {
  const beats = ydoc.getMap('beats'), bmeta = ydoc.getMap('beatmeta')
  const bound = new Map() // beat -> the text its box is on. Restoring a version puts new texts in the map
  const fields = []
  const mk = (key, el) => { fields.push([key, el]); return el }
  const key = `scripe_beats_layout_${projectId}`
  let horizontal = false
  try { horizontal = localStorage.getItem(key) === 'h' } catch {}

  const top = h('div', { class: 'beat basics' },
    h('h3', {}, 'Story basics'),
    mk('title', h('input', { placeholder: 'Working title' })),
    mk('genre', h('input', { placeholder: 'Genre' })),
    mk('logline', h('textarea', { placeholder: 'Logline', rows: 2 })),
  )
  const grid = h('div', { class: 'beats' }, top)
  const sections = {}
  for (const [sk, st] of Object.entries(STRUCTURES)) {
    sections[sk] = []
    st.beats.forEach(([k, name, pg, hint], i) => {
      const ta = mk(k, h('textarea', { rows: 2 }))
      // the bullets button sits to the left of the box and only shows while the cursor is in it
      const bul = h('button', { class: 'bullet-btn', title: 'Bulleted list', 'aria-label': 'Toggle bullets', disabled: !editable, onclick: () => toggleBullets(ta) }, '•')
      bul.addEventListener('mousedown', (e) => e.preventDefault())    // keep the cursor in the box
      const card = h('div', { class: 'beat', title: hint },
        h('h3', {}, `${i + 1}. ${name}`),
        h('div', { class: 'pg' }, pg),
        h('div', { class: 'beat-ta' }, ta, bul),
      )
      sections[sk].push(card)
      grid.append(card)
    })
  }
  const getStructure = () => (STRUCTURES[bmeta.get('structure')] ? bmeta.get('structure') : 'cat')
  const structSel = h('select', { disabled: !editable, title: 'Story structure' }, ...Object.entries(STRUCTURES).map(([k, st]) => h('option', { value: k }, st.label)))
  const showStructure = () => {
    const cur = getStructure()
    structSel.value = cur
    for (const [sk, list] of Object.entries(sections)) list.forEach((c) => { c.style.display = sk === cur ? '' : 'none' })
  }
  structSel.addEventListener('change', () => bmeta.set('structure', structSel.value))
  bmeta.observe(showStructure)
  showStructure()
  const toggle = h('input', { type: 'checkbox', checked: horizontal })
  const apply = () => grid.classList.toggle('horizontal', toggle.checked)
  toggle.addEventListener('change', () => { try { localStorage.setItem(key, toggle.checked ? 'h' : 'v') } catch {}; apply() })
  apply()
  // bullets: the button beside a beat adds or removes "• " on the selected lines; Enter in a bulleted line continues the list
  const fire = (ta) => ta.dispatchEvent(new Event('input', { bubbles: true }))
  function toggleBullets(ta) {
    if (!ta || ta.readOnly) return
    const v = ta.value
    const a = ta.selectionStart === 0 ? 0 : v.lastIndexOf('\n', ta.selectionStart - 1) + 1
    let b = v.indexOf('\n', ta.selectionEnd)
    if (b < 0) b = v.length
    const lines = v.slice(a, b).split('\n')
    if (lines.every((l) => !l.trim())) ta.setRangeText('• ', a, b, 'end')
    else {
      const all = lines.every((l) => !l.trim() || l.startsWith('• '))
      ta.setRangeText(lines.map((l) => (all ? l.replace(/^• /, '') : l.trim() && !l.startsWith('• ') ? '• ' + l : l)).join('\n'), a, b, 'select')
    }
    fire(ta)
    ta.focus()
  }
  grid.addEventListener('keydown', (e) => {
    const ta = e.target
    if (ta.tagName !== 'TEXTAREA' || e.key !== 'Enter' || e.shiftKey || ta.readOnly || ta.selectionStart !== ta.selectionEnd) return
    const pos = ta.selectionStart, v = ta.value
    const ls = pos === 0 ? 0 : v.lastIndexOf('\n', pos - 1) + 1
    const line = v.slice(ls, pos)
    if (!line.startsWith('• ')) return
    e.preventDefault()
    if (line.trim() === '•') ta.setRangeText('', ls, pos, 'end')
    else ta.setRangeText('\n• ', pos, pos, 'end')
    fire(ta)
  })
  const bar = h('div', { class: 'script-toolbar' },
    structSel,
    h('label', { class: 'check' }, toggle, 'Left to right'),
    spellButton(), findButton(), h('span', { class: 'spacer' }),
    h('button', { disabled: !editable, onclick: () => onImport(collect()) }, 'Import beat sheet to stickies'))
  root.append(bar, grid)

  function collect() {
    return STRUCTURES[getStructure()].beats.map(([k, name]) => ({ key: k, name, text: beats.get(k)?.toString() || '' }))
  }

  function bindAll() {
    for (const [k, el] of fields) {
      if (!beats.get(k) && editable) ydoc.transact(() => beats.set(k, new Y.Text()), SETUP)
      const yt = beats.get(k)
      if (!yt) el.readOnly = true
      else if (bound.get(k) !== yt) { bound.set(k, yt); bindText(el, yt, editable) }
    }
  }
  beats.observe(bindAll)
  return { bindAll, collect }
}
