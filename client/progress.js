// Writing progress: compares the script with how it stood at the start of the day, so
// rewritten passages count as well as new words, and retyping the same thing counts for nothing.
import { isChangeOrigin } from '@tiptap/extension-collaboration'

const linesOf = (doc) => { const lines = []; doc.forEach((n) => lines.push(n.textContent)); return lines }
const wordsOf = (lines) => lines.join(' ').match(/\S+/g) || []

// lines of `a` that have no identical partner in `b`
function unmatched(a, b) {
  const left = new Map()
  for (const l of b) left.set(l, (left.get(l) || 0) + 1)
  return a.filter((l) => !(left.get(l) > 0 && left.set(l, left.get(l) - 1)))
}

// how many words the two lists share, in order (longest common subsequence)
function common(a, b) {
  const row = new Uint32Array(b.length + 1)
  for (const word of a) {
    let diagonal = 0
    for (let j = 1; j <= b.length; j++) {
      const above = row[j]
      row[j] = word === b[j - 1] ? diagonal + 1 : Math.max(above, row[j - 1])
      diagonal = above
    }
  }
  return row[b.length]
}

// new words that replace old ones are "rewritten"; the rest are purely added or cut
export function compare(before, after) {
  const old = wordsOf(unmatched(before, after)), now = wordsOf(unmatched(after, before))
  const same = common(old, now)
  const out = old.length - same, inn = now.length - same, rewritten = Math.min(out, inn)
  return { added: inn - rewritten, rewritten, cut: out - rewritten }
}

export function trackProgress(editor, ydoc) {
  const days = ydoc.getMap('progress'), base = ydoc.getMap('progressBase')
  let timer = null
  const save = () => {
    if (!timer) return
    clearTimeout(timer); timer = null
    const day = base.get('day'), now = compare(base.get('lines'), linesOf(editor.state.doc))
    if (JSON.stringify(days.get(day)) !== JSON.stringify(now)) days.set(day, now)
  }
  const onUpdate = ({ transaction }) => {
    if (isChangeOrigin(transaction)) return // only react to your own edits
    const day = new Date().toLocaleDateString('en-CA')
    if (base.get('day') !== day) {
      save()
      ydoc.transact(() => { base.set('day', day); base.set('lines', linesOf(transaction.before)) })
    }
    clearTimeout(timer)
    timer = setTimeout(save, 1500)
  }
  editor.on('update', onUpdate)
  return () => { save(); editor.off('update', onUpdate) }
}
