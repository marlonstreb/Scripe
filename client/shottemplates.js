// Stick-figure shot templates, drawn at 16:9 and cropped to the chosen ratio
import { h } from './util.js'
import iUser from '@phosphor-icons/core/duotone/user-duotone.svg?raw'
export const TPL_ICON = iUser
const man = (x, y, k, back) => `<g transform="translate(${x} ${y}) scale(${k})" stroke="#222" stroke-width="${Math.max(2 / k, .7)}" stroke-linecap="round" fill="none"><circle r="10" fill="${back ? '#222' : '#fff'}"/><path d="M0 10V55M0 55L-14 95M0 55L14 95M0 20L-18 48M0 20L18 48"/>${back ? '<path d="M-22 55Q-20 12 0 14Q20 12 22 55Z" fill="#222"/>' : '<path d="M-3.5 -2h.1M3.5 -2h.1M-3 4q3 2 6 0"/>'}</g>`
const SHOTS = [
  ['Medium Shot', 'MS', man(160, 50, 2.4)],
  ['Medium Close Up', 'MCU', man(160, 65, 3.6)],
  ['Close Up', 'CU', man(160, 80, 5.5)],
  ['2 Shot', '2S', man(105, 55, 2.2) + man(215, 55, 2.2)],
  ['Over the Shoulder, Left', 'OTS L', man(215, 65, 2.2) + man(65, 95, 5, true)],
  ['Over the Shoulder, Right', 'OTS R', man(105, 65, 2.2) + man(255, 95, 5, true)],
  ['3 Shot', '3S', man(75, 55, 1.9) + man(160, 55, 1.9) + man(245, 55, 1.9)],
  ['Wide Shot', 'WS', man(160, 62, 1) + '<path d="M0 157H320" stroke="#222"/>'],
  ['Full Shot', 'FS', man(160, 27, 1.45)],
  ['Extreme Close Up', 'ECU', man(160, 95, 13)],
  ['Extreme Wide Shot', 'EWS', '<path d="M0 140L80 95L130 140L220 80L320 140H0" fill="none" stroke="#222"/>' + man(160, 120, .22)],
]
const svg = (art) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="1280" height="720"><rect width="320" height="180" fill="#fff"/>${art}</svg>`
const url = (art) => 'data:image/svg+xml,' + encodeURIComponent(svg(art))

export function openTemplates(ratio, pick) {
  const dlg = h('dialog', { class: 'tpl-dlg' })
  const choose = (art, abbr) => {
    const img = new Image()
    img.onload = () => {
      const cv = h('canvas', { width: 1280, height: 720 })
      cv.getContext('2d').drawImage(img, 0, 0)
      cv.toBlob((b) => pick(new File([b], abbr + '.png', { type: 'image/png' }), abbr), 'image/png')
    }
    img.src = url(art)
    dlg.close()
  }
  dlg.append(h('div', { class: 'tpl-grid' }, ...SHOTS.map(([name, abbr, art]) =>
    h('button', { onclick: () => choose(art, abbr) }, h('img', { src: url(art), alt: '', style: { aspectRatio: String(ratio) } }), h('small', {}, `${name} (${abbr})`)))))
  dlg.onclick = (e) => e.target === dlg && dlg.close()
  dlg.onclose = () => dlg.remove()
  document.body.append(dlg)
  dlg.showModal()
}
