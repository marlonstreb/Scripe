// every toast: one stack at the window's bottom left, 1.5x size, 30 second timer
const style = document.createElement('style')
style.textContent = `#toasts{position:fixed;left:16px;bottom:16px;z-index:1000;display:flex;flex-direction:column-reverse;align-items:flex-start;gap:8px}
#toasts>*{position:relative!important;inset:auto!important;transform:none!important;margin:0!important;overflow:hidden;zoom:1.5;display:flex;align-items:center;gap:.75rem;max-width:calc((100vw - 32px)/1.5);padding:.875rem 1.125rem;background:var(--panel);color:var(--ink);border:1px solid var(--line);box-shadow:0 .375rem 1.5rem #0006}
.tbar{position:absolute;left:0;bottom:0;height:3px;width:100%;background:#bbb;animation:tbar 30s linear forwards}@keyframes tbar{to{width:0}}
body[data-hosting] .presence button.avatar.me{box-shadow:0 0 0 2px #2e8b57}`
document.head.append(style)
const stack = Object.assign(document.createElement('div'), { id: 'toasts' })
new MutationObserver(() => {
  for (const t of document.querySelectorAll('.del-toast,.undo-toast,.toast')) {
    if (t.parentElement === stack) continue
    if (!stack.isConnected) document.body.append(stack)
    stack.append(t)
    t.append(Object.assign(document.createElement('div'), { className: 'tbar' }))
    setTimeout(() => { if (t.isConnected) { t.dispatchEvent(new Event('expired')); t.remove() } }, 30000)
  }
}).observe(document.documentElement, { childList: true, subtree: true })
