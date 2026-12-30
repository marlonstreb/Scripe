// Updates for the installed Windows app, taken from the project's GitHub releases (see "publish" in package.json).
// A new version is downloaded in the background after Scripe starts. Nothing is installed until someone asks for it.
import { app } from 'electron'
import fs from 'node:fs'
import electronUpdater from 'electron-updater'

// the portable .exe has no installed copy to replace
export const canUpdate = process.platform === 'win32' && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE
// 1.47.0 is written 1.47.00 everywhere else in Scripe
const written = (v) => v.replace(/\.(\d)$/, '.0$1')

let updater = null, ready = '', wanted = false
export const readyVersion = () => ready

// `log` is a file, started afresh each time; onReady(version) is called once a new version can be installed
export function startUpdates(log, onReady) {
  if (!canUpdate) return
  try { fs.writeFileSync(log, '') } catch {}
  const note = (text) => { try { fs.appendFileSync(log, `${new Date().toISOString()} ${text}\n`) } catch {} }
  updater = electronUpdater.autoUpdater
  updater.logger = { info: note, warn: note, error: note, debug() {} }
  updater.autoInstallOnAppQuit = false
  updater.on('error', () => {}) // already in the log, and an error nobody listens for would stop the app
  updater.on('update-downloaded', ({ version }) => { ready = written(version); onReady(ready) })
  checkForUpdate().then(({ done }) => done).catch(() => {})
}

// { version: '' } when this is the newest; otherwise the new version, and a promise for its download
export async function checkForUpdate() {
  const found = await updater.checkForUpdates()
  return found?.isUpdateAvailable ? { version: written(found.updateInfo.version), done: found.downloadPromise } : { version: '' }
}

// "Update and restart" was chosen, or the person cancelled closing the app after all
export function wantUpdate(on = true) { wanted = on && !!ready; return wanted }

// Called when everything is saved and the app is about to exit: true if the installer has been started. It waits for
// this app to close, installs without asking anything, and opens the new version.
export function installUpdate() {
  if (!wanted) return false
  try { updater.quitAndInstall(true, true); return true } catch { return false }
}
