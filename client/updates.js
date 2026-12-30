// Desktop: a notice once a new version has been downloaded (desktop/updates.js). "Update and restart" closes Scripe the
// usual way, so it still asks about unsaved work. The File menu keeps the same choice after the notice has gone.
import { h } from './util.js'

const desktop = window.scripeDesktop
if (desktop?.updateReady && location.hostname === '127.0.0.1') {
  const offer = (version) => {
    if (!version || document.querySelector('.update-toast')) return
    const toast = h('div', { class: 'del-toast update-toast', role: 'status' },
      h('span', {}, `Scripe ${version} is ready to install.`),
      h('button', { class: 'primary', onclick: () => { toast.remove(); desktop.installUpdate() } }, 'Update and restart'),
      h('button', { onclick: () => toast.remove() }, 'Later'))
    document.body.append(toast)
  }
  desktop.onUpdateReady(offer)
  desktop.updateReady().then(offer).catch(() => {}) // downloaded before this window opened
}
