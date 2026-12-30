// What a reviewer may change in the live document: suggestion marks, lines they add as suggestions, and the chat.
// Each of their updates is tried on a private copy first, and passed on only if the accepted script still reads the same.
import * as Y from 'yjs'

const copies = new Map() // project id -> { live, doc, seen, follow }

// The accepted script: every line's type and text, without pending additions. Lines holding nothing else are left out,
// so a reviewer can add and remove their own. "?" stands for anything the editor doesn't know, which it would delete.
function accepted(doc) {
  const out = []
  for (const line of doc.getXmlFragment('script').toArray()) {
    if (!(line instanceof Y.XmlElement) || line.nodeName !== 'scriptLine') { out.push('?'); continue }
    let text = ''
    for (const part of line.toArray()) {
      if (!(part instanceof Y.XmlText)) { out.push('?'); continue }
      for (const { insert, attributes } of part.toDelta()) {
        const marks = Object.keys(attributes || {}).map((k) => k.split('--')[0]) // stored as "suggestIns--<hash>"
        if (typeof insert !== 'string' || marks.some((m) => m !== 'suggestIns' && m !== 'suggestDel')) out.push('?')
        else if (!marks.includes('suggestIns')) text += insert
      }
    }
    if (text) out.push([line.getAttribute('kind') || 'action', text])
  }
  return JSON.stringify(out)
}
const read = (doc) => ({ script: accepted(doc), chat: doc.getArray('chat').toArray().map((m) => JSON.stringify(m)) })
// every earlier message is still there, in order
const kept = (before, after) => { let i = 0; for (const m of after) if (m === before[i]) i++; return i === before.length }
const rootOf = (type) => { while (type._item) type = type._item.parent; return type }
const waiting = (doc) => !!(doc.store.pendingStructs || doc.store.pendingDs)

function copyOf(live) {
  const had = copies.get(live.name)
  if (had?.live === live) return had
  forgetCopy(live.name)
  const doc = new Y.Doc()
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(live))
  doc.getXmlFragment('script'); doc.getArray('chat')
  const copy = { live, doc, seen: null, follow: (update) => Y.applyUpdate(doc, update) }
  doc.on('update', () => { copy.seen = null })
  live.on('update', copy.follow)
  copies.set(live.name, copy)
  return copy
}

export function forgetCopy(name) {
  const copy = copies.get(name)
  if (!copy) return
  copy.live.off('update', copy.follow)
  copy.doc.destroy()
  copies.delete(name)
}

// may this update from a reviewer be applied to the live document?
export function reviewerMay(live, update) {
  const copy = copyOf(live), { doc } = copy
  const before = (copy.seen ??= read(doc)), waited = waiting(doc)
  const roots = new Set()
  const note = (tr) => { for (const type of tr.changed.keys()) roots.add(rootOf(type)) }
  doc.on('afterTransaction', note)
  let ok = false
  try {
    Y.applyUpdate(doc, update)
    const after = read(doc)
    ok = (waited || !waiting(doc)) // an update that waits for others could change anything later
      && [...roots].every((r) => r === doc.share.get('script') || r === doc.share.get('chat'))
      && after.script === before.script && kept(before.chat, after.chat)
    if (ok) copy.seen = after
  } catch {}
  doc.off('afterTransaction', note)
  if (!ok) forgetCopy(live.name) // the copy now holds the refused change
  return ok
}
