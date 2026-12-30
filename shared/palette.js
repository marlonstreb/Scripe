// the card colour picker's colours, shared so the server can assign one to each new project
export const LIGHT = [['White', '#f4f2ed'], ['Light gray', '#c3c2bf'], ['Gray', '#6f7780'], ['Black', '#1d1d21'], ['Red', '#b85c58'], ['Orange', '#cf8a5b'], ['Brown', '#8c6a55'], ['Yellow', '#dfc37a'], ['Lime', '#a9b77a'], ['Green', '#63806a'], ['Cyan', '#5f9a9c'], ['Light blue', '#93b7c9'], ['Blue', '#5a6e9c'], ['Purple', '#80689a'], ['Magenta', '#a8678c'], ['Pink', '#d9a3a8']]
export const STICKY = [['Sticky yellow', '#fdf3a0'], ['Sticky pink', '#ffc4dc'], ['Sticky blue', '#bfe3f7'], ['Sticky green', '#c8f0c0']]
const shade = (hex, k) => '#' + [16, 8, 0].map((sh) => Math.round(((parseInt(hex.slice(1), 16) >> sh) & 255) * k).toString(16).padStart(2, '0')).join('')
// the dark row keeps the hues it was first built from
const DARK = [['red', '#e0746c'], ['orange', '#fba763'], ['brown', '#ad8363'], ['yellow', '#fee47a'], ['lime', '#a8d95e'], ['green', '#8da85c'], ['cyan', '#5cc3c3'], ['light blue', '#7fcde8'], ['blue', '#7c83cf'], ['purple', '#b472d6'], ['magenta', '#dd88d5'], ['pink', '#f7b0c6']].map(([n, hx]) => ['Dark ' + n, shade(hx, 0.62)])
const BASE = [...LIGHT, ...STICKY, ...DARK]
// the same sixteen as the two rows above them, darker by the same proportion again
const DEEP = [...STICKY, ...DARK].map(([n, hx]) => ['Deep ' + n.replace(/^Dark /, '').toLowerCase(), shade(hx, 0.62)])
// six rows of eight
export const PALETTE = [...BASE, ...DEEP]
export const randomColor = () => BASE[Math.floor(Math.random() * BASE.length)][1]
