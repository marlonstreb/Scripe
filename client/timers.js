// "Time writing" and "Time thinking" on the Screenplay page. Totals are saved per person, per project.
import { isChangeOrigin } from '@tiptap/extension-collaboration'
import { api, h, session } from './util.js'

const WRITING_MS = 10000       // writing stays on this long after the last edit
const AFK_MS = 120000          // no input for this long pauses both
const SAVE_MS = 15000
const clock = (ms) => { const s = Math.floor(ms / 1000); return `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` }

export function mountTimers(panel, editor, projectId, created) {
  const url = `/projects/${projectId}/time`
  const total = { writing: 0, thinking: 0 }, unsaved = { writing: 0, thinking: 0 }
  const out = { writing: h('div', { class: 'timer-more' }), thinking: h('div', { class: 'timer-more' }) } // shown with "additional info"
  const age = h('div', { class: 'timer-more' })
  const el = h('div', { class: 'timers' }, age, out.writing, out.thinking)
  panel.append(el)

  let lastInput = -Infinity, lastEdit = -Infinity, mode = null, last = performance.now(), loaded = false
  const here = () => !document.hidden && document.hasFocus() && panel.style.display !== 'none'
  const paint = () => {
    const days = Math.max(0, Math.round((new Date().setHours(0, 0, 0, 0) - new Date(created).setHours(0, 0, 0, 0)) / 864e5))
    age.textContent = `${days} ${days === 1 ? 'Day' : 'Days'} since creation`
    out.writing.textContent = `Time writing ${clock(total.writing)}`
    out.thinking.textContent = `Time thinking ${clock(total.thinking)}`
  }
  // credit the time since the last call to whichever timer was running, then pick the one that runs next
  const tick = () => {
    const now = performance.now()
    if (mode) {
      const d = Math.min(now - last, 1000) // a sleeping computer doesn't count
      total[mode] += d; unsaved[mode] += d
    }
    last = now
    mode = !here() ? null : now - lastEdit < WRITING_MS ? 'writing' : now - lastInput < AFK_MS ? 'thinking' : null
    paint()
  }
  const input = () => { if (!here()) return; lastInput = performance.now(); if (!mode) tick() }
  const edit = () => { if (!here()) return; lastInput = lastEdit = performance.now(); tick() }

  const save = () => {
    if (!loaded || unsaved.writing + unsaved.thinking < 1000) return
    const sent = { writing: Math.round(unsaved.writing), thinking: Math.round(unsaved.thinking) }
    unsaved.writing = unsaved.thinking = 0
    fetch('/api' + url, { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + session.token }, body: JSON.stringify(sent) })
      .then((r) => { if (!r.ok) throw new Error() })
      .catch(() => { unsaved.writing += sent.writing; unsaved.thinking += sent.thinking })
  }
  const away = () => { tick(); lastInput = lastEdit = -Infinity; mode = null; save() }

  const onTr = ({ transaction }) => { if (transaction.docChanged && !isChangeOrigin(transaction) && editor.isFocused) edit() }
  const onField = (e) => { if (e.target.matches('textarea, input:not([type=checkbox]):not([type=range]):not([type=color])')) edit() }
  const onUndo = (e) => { if ((e.ctrlKey || e.metaKey) && /^[zy]$/i.test(e.key) && editor.isEditable && editor.isFocused) edit() }
  const onHide = () => { if (document.hidden) away() }
  const INPUTS = ['mousemove', 'mousedown', 'wheel', 'touchstart', 'touchmove', 'keydown']
  INPUTS.forEach((t) => document.addEventListener(t, input, { capture: true, passive: true }))
  editor.on('transaction', onTr)
  panel.addEventListener('input', onField)
  document.addEventListener('keydown', onUndo, true)
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('blur', away)
  window.addEventListener('pagehide', away)
  const ticker = setInterval(tick, 250), saver = setInterval(save, SAVE_MS)

  api(url).then((saved) => {
    total.writing = saved.writing + unsaved.writing; total.thinking = saved.thinking + unsaved.thinking
    loaded = true; paint()
  }).catch(() => {})
  paint()

  return () => {
    away(); clearInterval(ticker); clearInterval(saver); el.remove()
    INPUTS.forEach((t) => document.removeEventListener(t, input, { capture: true }))
    editor.off('transaction', onTr)
    panel.removeEventListener('input', onField)
    document.removeEventListener('keydown', onUndo, true)
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('blur', away)
    window.removeEventListener('pagehide', away)
  }
}
