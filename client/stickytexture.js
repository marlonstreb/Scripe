// Turns each sticky note's paper texture, choosing a turn that differs from its neighbours.
// A turn is chosen once per note, so adding or moving notes never changes the others.

export function rotateStickyTextures(board) {
  let queued = false
  const assign = () => {
    queued = false
    const notes = [...board.querySelectorAll('.sticky')]
      .map((el) => ({ el, box: el.getBoundingClientRect() }))
      .filter((n) => n.box.width)
    // notes that already have a turn keep it; only new ones pick, avoiding their neighbours
    const done = notes.filter((n) => n.el.dataset.rot !== undefined).map((n) => ({ box: n.box, rot: Number(n.el.dataset.rot) }))
    notes.filter((n) => n.el.dataset.rot === undefined).forEach(({ el, box }) => {
      const i = done.length
      const near = done.filter((d) => Math.abs(d.box.left - box.left) < box.width * 1.5 && Math.abs(d.box.top - box.top) < box.height * 1.5)
      const taken = new Set(near.map((d) => d.rot))
      // also differ from the note assigned just before this one, however far away it is
      if (done.length) taken.add(done.at(-1).rot)
      const order = [0, 1, 2, 3].map((k) => ((i + k) % 4) * 90)
      const rot = order.find((r) => !taken.has(r)) ?? order.find((r) => r !== done.at(-1)?.rot)
      el.dataset.rot = rot
      done.push({ box, rot })
    })
  }
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(assign) } }
  new MutationObserver(queue).observe(board, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class'] })
  new ResizeObserver(queue).observe(board)
  queue()
}
