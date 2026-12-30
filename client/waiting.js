// Joining and starting a server can take minutes, so say what is happening.
;(() => {
  const real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const u = String(input?.url || input), m = init?.method
    const text = m === 'POST' && u.endsWith('/api/knock') ? 'Connecting to the host…'
      : m === 'PUT' && /\/api\/projects\/[^/]+\/host$/.test(u) && /"on":true/.test(init.body) ? 'Starting the server. Cloudflare can take several minutes. Leave Scripe open…' : ''
    if (!text) return real(input, init)
    const box = document.createElement('div'), start = Date.now()
    box.popover = 'manual' // drawn above open windows
    box.setAttribute('role', 'status')
    box.style.cssText = 'inset:auto 16px 16px auto;margin:0;max-width:320px;background:#2a2a2c;color:#f2efe9;border:1px solid #888;border-radius:10px;padding:14px;'
    const paint = () => { box.textContent = `${text} ${Math.round((Date.now() - start) / 1000)}s` }
    paint()
    document.body.append(box)
    box.showPopover()
    const timer = setInterval(paint, 1000)
    try { return await real(input, init) } finally { clearInterval(timer); box.remove() }
  }
})()
