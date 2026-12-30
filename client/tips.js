// The Tips sidebar: every hotkey the site adds, and the round "i" button that opens it.
import { h } from './util.js'
import { tooltip } from './tooltip.js'

export function mountTips(sidebar) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform)
  const mod = mac ? '\u2318' : 'Ctrl', alt = mac ? 'Option' : 'Alt'
  const groups = [
    ['Script', [
      ['Enter', 'New line, or take the highlighted suggestion'],
      ['Shift+Enter', 'New line, without taking the suggestion'],
      ['Tab / Shift+Tab', 'Next / previous line type'],
      [`${mod}+1\u20139, 0`, 'Scene, Action, Char, Dial, Paren, Trans, Shot, Intercut, Subhead, General'],
      [`${alt}+\u2191 / \u2193`, 'Previous / next page'],
      [`Shift+${alt}+\u2191 / \u2193`, 'Previous / next scene'],
      [`${mod}+F`, 'Fullscreen'],
      ['Esc', 'Exit fullscreen, close sidebar'],
    ]],
    ['Find and replace', [['Enter / Shift+Enter', 'Next / previous match']]],
    ['Comments', [[`${mod}+Enter`, 'Post']]],
    ['Scratchpad', [[`${mod}+B / I / U`, 'Bold / italic / underline']]],
    ['Notes and lists', [['Shift+Enter', 'Line break without a bullet']]],
    ['Projects page', [['Hold Shift + hover', 'Delete button on unstarred projects']]],
  ]
  const panel = h('div', { class: 'tipsbar' },
    h('div', { class: 'cbar-head' }, h('strong', {}, 'Tips'), h('span', { class: 'spacer' }),
      h('button', { class: 'ghost', title: 'Close', 'aria-label': 'Close tips', onclick: () => sidebar.close() }, '\u2715')),
    ...groups.flatMap(([title, keys]) => [h('hr', { class: 'g-rule' }), h('h3', { class: 'g-head' }, title),
      h('dl', { class: 'tips-list' }, ...keys.flatMap(([k, what]) => [h('dt', {}, h('kbd', {}, k)), h('dd', {}, what)]))]))
  const button = h('button', { class: 'fab tipsbtn', 'aria-label': 'Tips' })
  button.innerHTML = '<svg viewBox="0 0 24 24" width="1.625rem" height="1.625rem" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.01"/></svg>'
  tooltip(button, 'Tips')
  sidebar.add('tips', panel, button)
  return button
}
