// Page geometry (px at 96dpi), checked against StudioBinder's screenplay margin guide:
// margins T1" B1" L1.5" R1"; 54 lines per page (9" of text at 12pt); page number 0.5" from the top, flush to the right margin;
// dialogue 2.5", parenthetical 3.1" to 5.6" (Final Draft's guide), character 3.7", transition 6" from the page edge. Courier 12pt = 10 chars/inch.
export const PAGE = {
  W: 816, H: 1056, TOP: 96, LEFT: 144, RIGHT: 96,
  LINE: 16, LINES: 54,            // 12pt line height: 11in - 1in top - 1in bottom = 9in = 54 lines
  BOTTOM: 1056 - 96 - 54 * 16,    // 96px = the full 1in bottom margin
  GAP: 28,                        // on-screen space between sheets
  NUM_TOP: 48,                    // page number sits 0.5" from the top
}

// characters per line by element (width in inches * 10)
export const CPL = { scene: 60, action: 60, character: 38, paren: 25, dialogue: 35, transition: 15, extension: 35, intercut: 60, subheader: 60, shot: 60, general: 60, castlist: 60, newact: 60, endact: 60 }

const NO_BLANK_AFTER = {
  paren: ['character', 'extension', 'dialogue'],
  dialogue: ['character', 'paren', 'extension'],
  extension: ['character'],
}
// blank lines above each element (1 where not listed)
const BLANKS = { endact: 2, general: 0, castlist: 0, newact: 0 }
export const blanksBefore = (kind, prev) => (!prev || NO_BLANK_AFTER[kind]?.includes(prev) ? 0 : BLANKS[kind] ?? 1)
export const KEEP_WITH_NEXT = ['scene', 'character', 'paren', 'extension', 'newact']

export function wrapCount(text, width) {
  if (!text) return 1
  let lines = 1, col = 0
  for (const word of text.split(/(\s+)/)) {
    if (!word) continue
    if (/^\s+$/.test(word)) { col += word.length; continue }
    if (col + word.length > width && col > 0) { lines++; col = 0 }
    let w = word.length
    while (w > width) { lines++; w -= width }
    col += w
  }
  return lines
}

// Estimated page count from [{kind, text}] (used on the server for project cards)
export function estimatePages(lines) {
  let page = 1, used = 0, prev = null
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].kind === 'newact' && used > 0) { page++; used = 0 } // each act opens a page
    let group = 0, j = i, p = prev
    // keep scene/character/parenthetical lines with what follows
    for (;;) {
      const l = lines[j]
      const n = wrapCount((l.kind === 'paren' ? '(' + l.text + ')' : l.text), CPL[l.kind] || 60)
      group += n + (used + group === 0 ? 0 : blanksBefore(l.kind, p))
      p = l.kind
      if (j + 1 < lines.length && j - i < 3 && (KEEP_WITH_NEXT.includes(l.kind) || lines[j + 1].kind === 'transition') && lines[j + 1].kind !== 'newact') j++
      else break
    }
    if (used > 0 && used + group > PAGE.LINES) { page++; used = group - blanksBefore(lines[i].kind, prev) } else used += group
    prev = lines[j].kind
    i = j
  }
  return page
}
