// Reads the text out of a script PDF and keeps its layout: each line starts with spaces matching how far it is indented on the
// page, and a blank line is added wherever the page has a gap. scriptparse.js uses that to tell dialogue from action.
// pdf.js is only downloaded when someone actually imports a PDF.
export async function pdfToText(file, onProgress) {
  const pdfjs = await import('pdfjs-dist')
  const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  pdfjs.GlobalWorkerOptions.workerSrc = worker
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
  const rows = []   // { col, text, blankBefore }
  let sawText = false
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(p, pdf.numPages)
    const page = await pdf.getPage(p)
    const content = await page.getTextContent()
    const items = content.items
      .filter((it) => typeof it.str === 'string' && it.str.length && it.transform)
      .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], fs: Math.hypot(it.transform[0], it.transform[1]) || it.height || 12, w: it.width || 0 }))
    if (!items.length) continue
    sawText = true
    items.sort((a, b) => b.y - a.y || a.x - b.x)
    const lines = []
    for (const it of items) {
      const cur = lines[lines.length - 1]
      if (cur && Math.abs(cur.y - it.y) <= it.fs * 0.45) cur.items.push(it)
      else lines.push({ y: it.y, fs: it.fs, items: [it] })
    }
    let prevY = null
    lines.forEach((ln, idx) => {
      ln.items.sort((a, b) => a.x - b.x)
      const cw = ln.fs * 0.6                        // width of one Courier character
      let text = '', endX = null
      for (const it of ln.items) {
        if (endX !== null) {
          const gap = it.x - endX
          if (gap > cw * 0.4 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' '.repeat(Math.max(1, Math.round(gap / cw)))
        }
        text += it.str
        endX = it.x + it.w
      }
      if (!text.trim()) return
      const gapAbove = prevY === null ? 99 : prevY - ln.y
      rows.push({ col: Math.round(ln.items[0].x / cw), text: text.trim(), blankBefore: idx === 0 || gapAbove > ln.fs * 1.55 })
      prevY = ln.y
    })
  }
  if (!sawText) throw new Error('That PDF has no readable text (it may be a scan). Try a PDF exported straight from your writing software.')
  const minCol = Math.min(...rows.map((r) => r.col))
  const out = []
  for (const r of rows) {
    if (r.blankBefore) out.push('')
    out.push(' '.repeat(Math.max(0, r.col - minCol)) + r.text)
  }
  return out.join('\n')
}
