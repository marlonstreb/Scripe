// Browser zoom (Ctrl + scroll) should enlarge everything except the dotted backgrounds.
// The interface is sized from the window's width, so that width has to be one zooming leaves alone:
// outerWidth is, while innerWidth and vw shrink as you zoom in and would cancel the zoom out.
export const pageZoom = () => {
  const z = window.outerWidth && window.innerWidth ? window.outerWidth / window.innerWidth : 1
  return Math.abs(z - 1) < 0.04 ? 1 : z // window borders make the two differ by a few pixels
}
// How much room the window gives the interface, as a width. On an ultrawide or a short window the height decides, so
// that sizes follow the monitor and not just how wide it is.
export const room = () => Math.min(window.outerWidth || window.innerWidth, (window.outerHeight || window.innerHeight) * 1.9)
const publish = () => {
  const style = document.documentElement.style
  // past 2560 the desktop app enlarges the whole page instead (uiscale.js), so the interface must not grow a second time
  style.setProperty('--win-w', (window.scripeDesktop ? Math.min(room(), 2560) : room()) + 'px')
  style.setProperty('--page-zoom', pageZoom())
}
window.addEventListener('resize', publish)
publish()
