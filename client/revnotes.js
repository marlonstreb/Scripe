// The small notes box beside a revision. It opens as a bulleted list and saves as you type.
import { h } from './util.js'

let box = null, owner = null, flush = null

export function closeRevNotes() {
  if (!box) return
  flush()
  box.remove()
  box = owner = flush = null
}

// `anchor` is the revision's card; `save(text)` stores the notes on the server
export function toggleRevNotes(anchor, button, version, { editable, save }) {
  const again = owner === button
  closeRevNotes()
  if (again) return
  owner = button
  const area = h('textarea', { 'data-cur': 'rev:' + version.id, class: 'rev-notes-in', maxLength: 2000, readOnly: !editable, 'aria-label': 'Notes for ' + version.label,
    placeholder: editable ? '' : 'No notes.', value: version.notes || (editable ? '• ' : '') })
  let timer = null
  flush = () => {
    clearTimeout(timer)
    const text = area.value.replace(/^[•\s]+$/, '').trimEnd() // a lone bullet is not a note
    if (!editable || text === (version.notes || '')) return
    version.notes = text
    button.classList.toggle('has', !!text)
    save(text)
  }
  const changed = () => { clearTimeout(timer); timer = setTimeout(flush, 500) }
  area.addEventListener('input', () => {
    if (!area.value) { area.value = '• '; area.setSelectionRange(2, 2) }
    changed()
  })
  // Enter starts the next bullet; Enter or Backspace on an empty bullet removes it
  area.addEventListener('keydown', (e) => {
    if (!editable || e.isComposing || area.selectionStart !== area.selectionEnd) return
    const at = area.selectionStart
    const start = area.value.lastIndexOf('\n', at - 1) + 1
    const lineStart = area.value.slice(start, at)
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      if (lineStart === '• ' && (area.value[at] || '\n') === '\n') area.setRangeText('', start, at, 'end')
      else area.setRangeText('\n• ', at, at, 'end')
      changed()
    } else if (e.key === 'Backspace' && lineStart === '• ' && start > 0) {
      e.preventDefault()
      area.setRangeText('', start - 1, at, 'end')
      changed()
    }
  })
  box = h('div', { class: 'popmenu rev-notes', role: 'dialog', 'aria-label': 'Revision notes' },
    h('div', { class: 'rev-notes-head' }, h('strong', {}, version.label), h('button', { class: 'ghost', title: 'Close', 'aria-label': 'Close notes', onclick: closeRevNotes }, '×')),
    area)
  document.body.append(box)
  // to the right of the revisions column, level with the card, kept on screen
  const card = anchor.getBoundingClientRect(), column = anchor.closest('.revbar').getBoundingClientRect()
  box.style.left = Math.max(8, Math.min(column.right + 8, innerWidth - box.offsetWidth - 8)) + 'px'
  box.style.top = Math.max(8, Math.min(card.top, innerHeight - box.offsetHeight - 8)) + 'px'
  area.focus({ preventScroll: true })
  area.setSelectionRange(area.value.length, area.value.length)
}

document.addEventListener('mousedown', (e) => { if (box && !box.contains(e.target) && !owner.contains(e.target)) closeRevNotes() }, true)
document.addEventListener('keydown', (e) => { if (box && e.key === 'Escape') { e.preventDefault(); closeRevNotes() } }, true)
window.addEventListener('hashchange', closeRevNotes)
