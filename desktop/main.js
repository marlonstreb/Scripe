import { app, BrowserWindow, ipcMain, Menu, shell, dialog, screen, Notification } from 'electron'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changed } from './dirty.js'
import { canUpdate, startUpdates, checkForUpdate, readyVersion, wantUpdate, installUpdate } from './updates.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const PORT = 3517
// Every tunnel address is served by the same Cloudflare servers, so look up one that always exists instead of the
// new name, which can be missing from DNS for many minutes. The real name is still sent and its certificate checked.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP *.trycloudflare.com api.trycloudflare.com')
const home = path.join(os.homedir(), 'Scripe')
fs.mkdirSync(home, { recursive: true })
const read = (f) => { try { return fs.readFileSync(path.join(home, f), 'utf8').trim() } catch { return '' } }
const join = read('join.txt') // address of another computer's Scripe, if joining one
const url = join || `http://127.0.0.1:${PORT}`
const HOST = /^(https:\/\/[a-z0-9-]+\.trycloudflare\.com|http:\/\/(10\.\d+|192\.168|169\.254|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+:\d+)$/
const originOf = (u) => { try { return new URL(u).origin } catch { return '' } }
const ours = (e) => originOf(e.senderFrame?.url) === originOf(url)
let files = null
// a scripe://join?link=... address opened from a browser, waiting for the home page to take it
let pending = ''
function linkIn(argv) {
  const arg = argv.find((a) => /^scripe:/i.test(a))
  if (!arg) return false
  try {
    const u = new URL(arg), link = new URL(u.searchParams.get('link'))
    if (u.host !== 'join' || !HOST.test(link.origin) || !/^#join=[\w-]{20,64}$/.test(link.hash)) return false
    pending = link.href
    return true
  } catch { return false }
}
ipcMain.handle('take-link', (e) => { if (!ours(e)) return ''; const l = pending; pending = ''; return l })
function register() {
  const portable = process.env.PORTABLE_EXECUTABLE_FILE
  if (portable) app.setAsDefaultProtocolClient('scripe', portable)
  else if (process.defaultApp) app.setAsDefaultProtocolClient('scripe', process.execPath, [path.resolve(process.argv[1])])
  else app.setAsDefaultProtocolClient('scripe')
}
let quitting = false
let data = null
let stopHosting = null

function open(partition = 'persist:main', start = url) {
  const win = new BrowserWindow({ show: false, width: 1280, height: 850, minWidth: 1000, minHeight: 650, icon: path.join(here, 'icon.ico'), webPreferences: { partition, preload: path.join(here, 'preload.cjs') } })
  // open as a maximized window (title bar and taskbar stay)
  win.maximize()
  win.show()
  // pages from another computer get as little as possible
  win.webContents.setWindowOpenHandler(({ url: u }) => {
    // made here rather than by Electron, so the new window gets the same guards, menu and save prompt as this one
    if (originOf(u) === originOf(url)) {
      if (originOf(win.webContents.getURL()) === originOf(url)) open(partition, u)
      return { action: 'deny' }
    }
    if (/^(https?|mailto):/i.test(u)) shell.openExternal(u) // never file: or other programs' links
    return { action: 'deny' }
  })
  const guard = (e, to) => {
    const from = originOf(win.webContents.getURL()), next = originOf(to)
    // this app may open a Scripe host; a host's page may only stay put or come back here
    if (next === originOf(url) || next === from || (from === originOf(url) && HOST.test(next))) return
    e.preventDefault()
  }
  win.webContents.on('will-navigate', guard)
  win.webContents.on('will-redirect', guard)
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  const allowed = (wc, permission) => permission === 'clipboard-sanitized-write' || originOf(wc?.getURL()) === originOf(url)
  win.webContents.session.setPermissionRequestHandler((wc, permission, done) => done(allowed(wc, permission)))
  // spelling suggestions and the usual editing commands on right-click
  const ses = win.webContents.session
  if (ses.availableSpellCheckerLanguages.includes('en-US')) ses.setSpellCheckerLanguages([...new Set([...ses.getSpellCheckerLanguages(), 'en-US'])])
  win.webContents.on('context-menu', (e, p) => {
    if (!p.isEditable && !p.selectionText) return
    const word = p.misspelledWord
    Menu.buildFromTemplate([
      ...(word ? [
        ...(p.dictionarySuggestions.length ? p.dictionarySuggestions.map((s) => ({ label: s, click: () => win.webContents.replaceMisspelling(s) })) : [{ label: 'No suggestions', enabled: false }]),
        { label: `Add “${word}” to dictionary`, click: () => ses.addWordToSpellCheckerDictionary(word) },
        { type: 'separator' },
      ] : []),
      { role: 'cut', enabled: p.editFlags.canCut }, { role: 'copy', enabled: p.editFlags.canCopy },
      { role: 'paste', enabled: p.editFlags.canPaste }, { role: 'selectAll' },
    ]).popup({ window: win })
  })
  let tries = 0
  win.webContents.on('did-fail-load', (e, code, desc, u, isMain) => {
    if (!isMain || code === -3) return
    if (++tries < 40) setTimeout(() => !win.isDestroyed() && win.loadURL(url), 250)
    else dialog.showErrorBox('Scripe', `Could not reach ${url}`)
  })
  watchSaves(win)
  watchHost(win)
  win.loadURL(start).catch(() => {})
  // closing the last window asks first, while it is still there to cancel back to
  win.on('close', (e) => {
    if (quitting || !files || BrowserWindow.getAllWindows().length > 1) return
    e.preventDefault()
    app.quit()
  })
}

// a host's page that goes wrong is written down in join.log, and a blank one can be left
function watchHost(win) {
  const wc = win.webContents
  const away = () => originOf(wc.getURL()) !== originOf(url)
  // never the part after #, which holds this guest's key
  const note = (text) => { try { fs.appendFileSync(path.join(home, 'join.log'), `${new Date().toISOString()} ${String(text).replace(/#\S*/g, '').slice(0, 500)}\n`) } catch {} }
  let timer
  wc.on('did-navigate', (e, to, status) => {
    clearTimeout(timer)
    if (originOf(to) === originOf(url)) return
    note(`opened ${originOf(to)} (${status})`)
    timer = setTimeout(async () => {
      if (win.isDestroyed() || !away()) return
      const shown = await wc.executeJavaScript("!!document.getElementById('app')?.children.length && !document.getElementById('scripe-loading')").catch(() => false)
      note(shown ? 'page is showing' : 'page is still blank or loading after 60 seconds')
      if (shown || win.isDestroyed()) return
      const choice = dialog.showMessageBoxSync(win, { type: 'warning', title: 'Scripe', message: 'The host’s project has not loaded.', detail: 'Details are in join.log in your Scripe folder.', buttons: ['Keep waiting', 'My projects'], defaultId: 1, cancelId: 0, noLink: true })
      if (choice === 1) win.loadURL(url)
    }, 60000)
  })
  wc.on('console-message', (e) => { if (away() && e.level === 'error') note(`page error: ${e.message}`) })
  wc.on('did-fail-load', (e, code, desc, u) => { if (originOf(u) !== originOf(url)) note(`could not load ${u}: ${desc} (${code})`) })
  wc.on('render-process-gone', (e, d) => note(`page crashed: ${d.reason}`))
  wc.on('unresponsive', () => note('page stopped responding'))
}

// "Don't save" goes back to the last save: Ctrl+S or Save version, or how the project was when it was opened
const saved = new Map()
const showing = new WeakMap()
let collab, Y
const projectOf = (wc) => {
  const u = wc.getURL()
  return originOf(u) === originOf(url) ? u.match(/#\/p\/([^/?]+)/)?.[1] : undefined   // LAN projects live on the host's computer
}
function keep(id) {
  if (!id || !data) return false
  const live = collab.documents.get(id)
  const state = live ? Buffer.from(Y.encodeStateAsUpdate(live)) : data.prepare('SELECT data FROM docs WHERE project_id = ?').get(id)?.data
  if (state) saved.set(id, state)
  return !!state
}
// the open project differs from its last save
function unsaved(id) {
  if (!saved.has(id)) return false
  const live = collab.documents.get(id)
  const now = live ? Y.encodeStateAsUpdate(live) : data.prepare('SELECT data FROM docs WHERE project_id = ?').get(id)?.data
  try { return !!now && changed(Y, saved.get(id), now) } catch { return true }
}
function watchSaves(win) {
  const wc = win.webContents
  const moved = () => {
    const id = projectOf(wc)
    if (id === showing.get(wc)) return
    showing.set(wc, id)
    // a second window on the same project shares the first one's last save
    if (!BrowserWindow.getAllWindows().some((w) => w !== win && projectOf(w.webContents) === id)) saved.delete(id)
    if (id && !saved.has(id) && !keep(id)) setTimeout(() => !saved.has(id) && keep(id), 1500)
  }
  wc.on('did-navigate', moved)
  wc.on('did-navigate-in-page', moved)
  wc.on('before-input-event', (e, key) => {
    if (key.type !== 'keyDown' || !(key.control || key.meta) || key.alt || key.key.toLowerCase() !== 's') return
    e.preventDefault()
    if (!keep(projectOf(wc))) return
    const title = win.getTitle()
    win.setTitle('Scripe - Saved')
    setTimeout(() => !win.isDestroyed() && win.setTitle(title), 1500)
  })
  wc.session.webRequest.onCompleted({ urls: [url + '/*'] }, (d) => {
    const id = d.method === 'POST' && d.statusCode < 300 && d.url.match(/\/api\/projects\/([^/]+)\/versions$/)?.[1]
    if (id) keep(id)
  })
}

// Windows only: one hidden PowerShell stays running to move the pointer, so no native add-on is needed
let mouse = null
function mouseHelper() {
  if (mouse || process.platform !== 'win32') return mouse
  mouse = spawn('powershell.exe', ['-NoProfile', '-NoLogo', '-Command', '-'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] })
  mouse.on('error', () => {}); mouse.stdin.on('error', () => {}); mouse.on('exit', () => { mouse = null })
  mouse.stdin.write(`Add-Type -Name M -Namespace W -MemberDefinition '[DllImport("user32.dll")]public static extern bool SetCursorPos(int x,int y);[DllImport("user32.dll")]public static extern bool SetProcessDPIAware();'\n[W.M]::SetProcessDPIAware() | Out-Null\n`)
  return mouse
}
ipcMain.on('refocus', (e) => { const win = BrowserWindow.fromWebContents(e.sender); if (win?.isFocused()) { win.blur(); win.focus() } })
ipcMain.on('move-mouse', (e, x, y) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!ours(e) || !win?.isFocused() || !Number.isFinite(x + y)) return
  const b = win.getContentBounds(), z = e.sender.getZoomFactor()
  if (x < 0 || y < 0 || x * z > b.width || y * z > b.height || !mouseHelper()) return
  const p = screen.dipToScreenPoint({ x: Math.round(b.x + x * z), y: Math.round(b.y + y * z) })
  mouse.stdin.write(`[W.M]::SetCursorPos(${Math.round(p.x)},${Math.round(p.y)}) | Out-Null\n`)
})

// ---------- updates ----------
// everything is saved by now: hand over to the installer if an update was asked for, otherwise just close
function leave() {
  if (!installUpdate()) return app.exit(0)
  setTimeout(() => app.exit(0), 3000) // the installer waits for this app to be gone
}
function updateNow() {
  if (!wantUpdate()) return
  if (files) return app.quit() // asks about unsaved work first, then leaves
  quitting = true
  leave()
}
async function askForUpdate() {
  let message = 'You have the newest version of Scripe.', detail = `Version ${app.getVersion()}`
  try {
    const { version, done } = await checkForUpdate()
    if (version) {
      done?.catch(() => {})
      if (readyVersion()) return // the notice is already showing
      message = `Scripe ${version} is downloading.`
      detail = 'You can keep writing. A notice appears when it is ready to install.'
    }
  } catch {
    message = 'Scripe couldn’t check for updates.'
    detail = 'Check your internet connection and try again. Details are in update.log in your Scripe folder.'
  }
  dialog.showMessageBox({ type: 'info', title: 'Scripe', message, detail, buttons: ['OK'], noLink: true })
}
ipcMain.handle('update-ready', (e) => (ours(e) ? readyVersion() : ''))
ipcMain.on('install-update', (e) => { if (ours(e)) updateNow() })

function menu() {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'File', submenu: [
      { label: 'Open second account window', click: () => open('persist:second') },
      { label: 'My projects', click: () => BrowserWindow.getFocusedWindow()?.loadURL(url) },
      { label: 'Show project folder', click: () => shell.openPath(home) },
      ...(!canUpdate ? [] : [{ type: 'separator' }, readyVersion() ? { label: `Update to ${readyVersion()} and restart`, click: updateNow } : { label: 'Check for updates…', click: askForUpdate }]),
      { type: 'separator' }, { role: 'quit' },
    ] },
    { role: 'editMenu' }, { label: 'View', submenu: [{ role: 'reload' }, { role: 'togglefullscreen' }, { role: 'toggleDevTools' }] },
  ]))
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', (e, argv) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return void linkIn(argv)
    if (win.isMinimized()) win.restore()
    win.focus()
    // a window showing someone else's project goes home first
    if (linkIn(argv) && originOf(win.webContents.getURL()) !== originOf(url)) win.loadURL(url)
  })
  linkIn(process.argv)
  app.whenReady().then(async () => {
    register()
    // encrypted DNS first, for routers and providers that block tunnel addresses
    app.configureHostResolver({ secureDnsMode: 'automatic', secureDnsServers: ['https://cloudflare-dns.com/dns-query', 'https://dns.google/dns-query'] })
    if (!join) {
      process.env.DESKTOP = '1'
      process.env.PORT = String(PORT)
      process.env.HOST = '127.0.0.1' // network listeners are added only while a project is shared to LAN
      process.env.DATA_DIR = app.getPath('userData')
      await import('../server/index.js')
      stopHosting = (await import('../server/host.js')).shutDown
      const { lanProjects } = await import('../server/lan.js')
      ipcMain.handle('lan-list', (e) => (ours(e) ? lanProjects() : []))
      files = await import('./files.js')
      const { db } = await import('../server/db.js')
      files.start(db, home, process.env.DATA_DIR, (title) => new Notification({
        title: 'Scripe', body: `The file for “${title}” in your Scripe folder can’t be updated. Another program may have it open. Your work is still saved inside Scripe.`,
      }).show())
      collab = (await import('../server/collab.js')).hocuspocus
      Y = await import('yjs')
      data = db
    }
    menu()
    open()
    mouseHelper()
    startUpdates(path.join(home, 'update.log'), (version) => {
      menu()
      for (const w of BrowserWindow.getAllWindows()) if (originOf(w.webContents.getURL()) === originOf(url)) w.webContents.send('update-ready', version)
    })
  }).catch((e) => { dialog.showErrorBox('Scripe could not start', String(e.stack || e)); app.exit(1) })
  app.on('window-all-closed', () => app.quit())
  // give the last edits time to reach the database, then write the files
  app.on('before-quit', (e) => {
    if (quitting || !files) return
    e.preventDefault()
    const open = [...new Set(BrowserWindow.getAllWindows().map((w) => projectOf(w.webContents)).filter(Boolean))]
    const choice = open.some(unsaved) ? dialog.showMessageBoxSync({ type: 'question', title: 'Scripe', message: 'Save your changes before closing?', detail: Math.random() < 0.05 ? 'Do not turn off console whenever this icon is on screen' : 'All unsaved progress will be lost', buttons: ['Save', 'Don’t save', 'Cancel'], defaultId: 0, cancelId: 2, noLink: true }) : 0
    if (choice === 2) return void wantUpdate(false)
    quitting = true
    stopHosting?.()?.catch(() => {})
    BrowserWindow.getAllWindows().forEach((w) => w.hide())
    setTimeout(() => {
      if (choice === 1) {
        const put = data.prepare('UPDATE docs SET data = ?, updated = ? WHERE project_id = ?')
        for (const id of open) if (saved.has(id)) put.run(saved.get(id), Date.now(), id)
      }
      files.sync(true)
      leave()
    }, 2500)
  })
}
