// Only the desktop app has window.scripeDesktop, so pages use it to show desktop-only controls.
const { contextBridge, webFrame, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('scripeDesktop', {
  refocus: () => ipcRenderer.send('refocus'),
  moveMouse: (x, y) => ipcRenderer.send('move-mouse', x, y),
  takeLink: () => ipcRenderer.invoke('take-link'),
  lanList: () => ipcRenderer.invoke('lan-list'),
  getZoom: () => webFrame.getZoomFactor(),
  setZoom: (z) => webFrame.setZoomFactor(z),
})
