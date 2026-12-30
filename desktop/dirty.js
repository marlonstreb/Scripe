// Has the writing changed since a saved state? View settings and progress counters don't count.
const MAPS = ['cards', 'beats', 'titlepage', 'lanes', 'tags', 'boardmeta', 'beatmeta', 'shots', 'shotmeta', 'shotmarks', 'scenes', 'scratch', 'scratchmeta', 'header']

// empty values and key order don't count: opening a project may add blank entries
const tidy = (v) => {
  if (v === '' || v === null || v === undefined) return undefined
  if (typeof v !== 'object') return v
  const out = Object.keys(v).sort().map((k) => [k, tidy(v[k])]).filter(([, x]) => x !== undefined)
  return out.length ? JSON.stringify(out) : undefined
}

// opening a project creates its first scratchpad, which isn't an edit
const unseeded = ({ seeded, list, ...rest }) => (list && !(list.length === 1 && list[0].name === 'Scratchpad 1') ? { ...rest, list } : rest)

function content(Y, state) {
  const d = new Y.Doc()
  Y.applyUpdate(d, new Uint8Array(state))
  const pads = [...d.share.keys()].filter((k) => k.startsWith('scratchdoc-')).sort()
  return JSON.stringify([
    ...['script', ...pads].map((n) => d.getXmlFragment(n).toString().replace(/^(<[^>]*><\/[^>]*>)$/, '')),
    ...MAPS.map((n) => tidy(n === 'scratchmeta' ? unseeded(d.getMap(n).toJSON()) : d.getMap(n).toJSON())),
    tidy(d.getArray('characters').toJSON()),
  ])
}

export const changed = (Y, before, now) => content(Y, before) !== content(Y, now)
