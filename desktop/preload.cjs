// Only the desktop app has window.scripeDesktop, so pages use it to show desktop-only controls.
const { contextBridge, webFrame, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('scripeDesktop', {
  refocus: () => ipcRenderer.send('refocus'),
  moveMouse: (x, y) => ipcRenderer.send('move-mouse', x, y),
  takeLink: () => ipcRenderer.invoke('take-link'),
  lanList: () => ipcRenderer.invoke('lan-list'),
  updateReady: () => ipcRenderer.invoke('update-ready'), // the version waiting to be installed, or ''
  onUpdateReady: (fn) => { ipcRenderer.on('update-ready', (e, version) => fn(version)) },
  installUpdate: () => ipcRenderer.send('install-update'),
  getZoom: () => webFrame.getZoomFactor(),
  setZoom: (z) => webFrame.setZoomFactor(z),
})
