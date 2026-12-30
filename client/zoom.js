// Browser zoom (Ctrl + scroll) should enlarge everything except the dotted backgrounds.
// The interface is sized from the window's width, so that width has to be one zooming leaves alone:
// outerWidth is, while innerWidth and vw shrink as you zoom in and would cancel the zoom out.
export const pageZoom = () => {
  const z = window.outerWidth && window.innerWidth ? window.outerWidth / window.innerWidth : 1
  return Math.abs(z - 1) < 0.04 ? 1 : z // window borders make the two differ by a few pixels
}
const publish = () => {
  const style = document.documentElement.style
  style.setProperty('--win-w', (window.outerWidth || window.innerWidth) + 'px')
  style.setProperty('--page-zoom', pageZoom())
}
window.addEventListener('resize', publish)
publish()
