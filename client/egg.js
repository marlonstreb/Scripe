// Now and then one icon turns into an egg, and the Konami code turns the Beat Sheet cat into a cat egg.
import { api, session } from './util.js'

const CHANCE = 0.05
const MIN_AGE = 30 * 60 * 1000
const ARROWS = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright']
const CODE = [...ARROWS, 'b', 'a', 'enter']

const EGG = 'M12 2.5C8 2.5 4.5 9 4.5 14a7.5 7.5 0 0 0 15 0c0-5-3.500-11.500-7.500-11.500Z'
const CAT_EGG = 'M12 4.5c-3.600 0-6.500 5.600-6.500 10.200a6.500 6.500 0 0 0 13 0c0-4.600-2.900-10.200-6.500-10.200Z' +
  'M7.3 8.300 6 2.500l4.400 2.400M16.700 8.300 18 2.500l-4.400 2.400' +
  'M8.500 14.500 1.500 13M8.500 16.500 2 18.500M15.500 14.500 22.500 13M15.500 16.500 22 18.500'

// icons that are typed characters rather than drawings
const GLYPHS = { '✕': 'close', '×': 'close', '+': 'plus', '↑': 'up', '↓': 'down', '▾': 'open', '▸': 'shut', '•': 'bullet', '⇄': 'swap' }
const NOT_ICONS = '.g-pie, .cc-arrows, .ProseMirror, .kindsel'   // charts, artwork and the line-type arrow

let catEgg = false        // the code was entered since this page loaded
let wanted = false        // did this page load win the 5% roll?
let target = null         // which icon it landed on: { key, nth }
let egged = null          // the element currently showing it (never more than one)

const shape = (d) => `<path d="${d}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`
const holdsEgg = (el) => el.matches('[data-egg]') || !!el.querySelector(':scope > svg[data-egg]')

// the svg element stays, so the egg is exactly the size of the icon it replaces
function crack(svg, d) {
  svg.setAttribute('data-egg', '')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.innerHTML = shape(d)
}

// what kind of icon an element is, or null if it isn't one
function keyOf(el) {
  if (el.dataset.eggKey && holdsEgg(el)) return el.dataset.eggKey
  if (el.closest(NOT_ICONS)) return null
  if (el.matches('svg')) return el.hasAttribute('data-egg') || (catEgg && el.dataset.icon === 'cat') ? null : el.innerHTML
  if (el.matches('.chev')) return 'chevron'
  if (el.childNodes.length !== 1 || el.firstChild.nodeType !== 3) return null
  const name = GLYPHS[el.textContent.trim()]
  return name && (name !== 'bullet' || el.matches('.bullet-btn')) ? 'glyph:' + name : null
}
const icons = () => [...document.querySelectorAll('svg, button, span, .chev')].map((el) => ({ el, key: keyOf(el) })).filter((i) => i.key)

function replace(el, key) {
  el.dataset.eggKey = key
  egged = el
  if (el.matches('svg')) return crack(el, EGG)
  if (el.matches('.chev')) {   // drawn with CSS borders
    el.style.cssText = 'border:0;transform:none;display:inline-flex'
    el.innerHTML = `<svg data-egg viewBox="0 0 24 24" width="100%" height="100%">${shape(EGG)}</svg>`
  } else el.innerHTML = `<svg data-egg viewBox="0 0 24 24" width="1em" height="1em" style="display:inline-block;vertical-align:-0.125em">${shape(EGG)}</svg>`
}

const onScreen = ({ el }) => {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && getComputedStyle(el).visibility === 'visible'
}
// pick one of the icons in view, remembered by kind and position so a redraw puts the egg back in the same place
function choose() {
  if (!wanted || target) return
  const all = icons(), seen = all.filter(onScreen)
  if (!seen.length) return
  const pick = seen[Math.floor(Math.random() * seen.length)]
  target = { key: pick.key, nth: all.filter((i) => i.key === pick.key).findIndex((i) => i.el === pick.el) }
  replace(pick.el, pick.key)
}
function keep() {
  if (!target || (egged?.isConnected && holdsEgg(egged))) return
  const found = icons().filter((i) => i.key === target.key)[target.nth]
  if (found) replace(found.el, found.key)
}

const catEggs = () => { if (catEgg) document.querySelectorAll('svg[data-icon="cat"]:not([data-cat-egg])').forEach((el) => { el.setAttribute('data-cat-egg', ''); crack(el, CAT_EGG) }) }

// choose shortly after the icons appear; waiting for the page to go quiet left the egg arriving seconds late
let pending = 0
const settle = () => {
  if (!wanted || target || pending) return
  pending = setTimeout(() => { pending = 0; choose() }, 100)
}
new MutationObserver(() => { catEggs(); keep(); settle() }).observe(document.body, { childList: true, subtree: true })

let rolled = false   // one roll per refresh, and only for someone who is eligible
let loadedFor = null
async function load() {
  const token = session.token
  if (token === loadedFor) return
  loadedFor = token
  catEgg = wanted = false
  target = egged = null
  if (!token) return
  try {
    const { user } = await api('/me')
    if (session.token !== token) return
    if (!rolled && (user.egg || user.age > MIN_AGE)) {
      rolled = true
      wanted = Math.random() < CHANCE
    }
    settle()
  } catch {}
}
load()
window.addEventListener('hashchange', load)

let typed = []
const entered = (n) => typed.length >= n && CODE.slice(0, n).every((k, i) => typed[typed.length - n + i] === k)
window.addEventListener('keydown', (e) => {
  if (['Shift', 'CapsLock'].includes(e.key)) return
  if (e.ctrlKey || e.metaKey || e.altKey || !session.token) { typed = []; return }
  typed = [...typed, e.key.toLowerCase()].slice(-CODE.length)
  // once all the arrows are in, the B, A and Enter that follow belong to the code and are not typed
  let part = 0
  for (let n = ARROWS.length + 1; n <= CODE.length; n++) if (entered(n)) part = n
  if (!part) return
  e.preventDefault(); e.stopPropagation()
  if (part < CODE.length) return
  typed = []
  catEgg = true
  catEggs()
  api('/me/egg', 'POST').catch(() => {})
}, true)
