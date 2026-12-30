// A character who speaks, is interrupted by action, and speaks again in the same scene gets (CONT'D).
export function contdLines(lines) {
  const out = new Set()
  let last = null, action = false
  lines.forEach((l, i) => {
    const text = (l.text || '').trim()
    if (!text) return
    if (l.kind === 'scene' || l.kind === 'newact' || l.kind === 'endact' || l.kind === 'transition') { last = null; return }
    if (l.kind === 'action') { action = true; return }
    if (l.kind !== 'character') return
    const name = text.replace(/\([^)]*\)?/g, '').replace(/\^/g, '').trim().toUpperCase()
    if (name === last && action && !/CONT['’]?D/i.test(text)) out.add(i)
    last = name; action = false
  })
  return out
}
export const withContd = (lines) => { const at = contdLines(lines); return lines.map((l, i) => (at.has(i) ? { ...l, text: l.text.trim() + " (CONT'D)" } : l)) }
