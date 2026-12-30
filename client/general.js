import { h } from './util.js'
const KEY = 'scripe_ctrlf_full'
export const ctrlFFull = () => { try { return localStorage.getItem(KEY) === '1' } catch { return false } }
export function generalBlock() {
  const box = h('input', { type: 'checkbox', checked: ctrlFFull(), onchange: () => { try { localStorage.setItem(KEY, box.checked ? '1' : '0') } catch {} } })
  return h('label', { class: 'ctrlf' }, box, ' Ctrl+F is fullscreen')
}
