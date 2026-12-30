// The changes that turn list `a` into list `b`, in order: [{ a, aEnd, b, bEnd }] means a[a..aEnd] becomes b[b..bEnd].
// Entries are compared as strings, and everything outside the returned stretches is the same in both lists.
export function lineDiff(a, b) {
  let s = 0, ea = a.length, eb = b.length
  while (s < ea && s < eb && a[s] === b[s]) s++
  while (ea > s && eb > s && a[ea - 1] === b[eb - 1]) { ea--; eb-- }
  const n = ea - s, m = eb - s
  if (!n && !m) return []
  // nothing to match up, or too much to compare: one stretch
  if (!n || !m || n * m > 2e7) return [{ a: s, aEnd: ea, b: s, bEnd: eb }]
  // same[i][j]: how many entries the rest of both lists have in common, in order
  const w = m + 1, same = new Uint16Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) same[i * w + j] = a[s + i] === b[s + j] ? same[(i + 1) * w + j + 1] + 1 : Math.max(same[(i + 1) * w + j], same[i * w + j + 1])
  }
  const out = []
  let i = 0, j = 0, cur = null
  while (i < n || j < m) {
    if (i < n && j < m && a[s + i] === b[s + j]) { i++; j++; cur = null; continue }
    if (!cur) out.push(cur = { a: s + i, aEnd: s + i, b: s + j, bEnd: s + j })
    if (j >= m || (i < n && same[(i + 1) * w + j] >= same[i * w + j + 1])) { i++; cur.aEnd++ } else { j++; cur.bEnd++ }
  }
  return out
}
