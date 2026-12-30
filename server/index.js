// Server entry point: loads the routes, serves the client and accepts connections.

// Route modules register themselves on import; this order is the route order.
import { fileURLToPath } from 'node:url'
import './routes/account.js'
import './routes/projects.js'
import './routes/images.js'
import './routes/sharing.js'
import './routes/history.js'
import express from 'express'
import http from 'node:http'
import path from 'node:path'
import fs from 'node:fs'
import { WebSocketServer } from 'ws'
import { PORT, APP_URL } from './config.js'
import { hocuspocus } from './collab.js'
import { app, viaOf } from './http.js'
import { startLan } from './lan.js'
import { initHost } from './host.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// ----- static client -----
const dist = path.resolve(__dirname, '../dist')
app.use(express.static(dist))
app.use((req, res) => {
  const index = path.join(dist, 'index.html')
  if (fs.existsSync(index)) res.sendFile(index)
  else res.status(404).send('Client not built yet. Run: npm run build')
})

app.use((err, req, res, next) => {
  console.error(err)
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'That image is too large.' })
  res.status(500).json({ error: 'Something went wrong.' })
})

// ---------- HTTP + WebSocket ----------
const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 })
const upgrade = (req, socket, head) => {
  if (!req.url.startsWith('/collab')) return socket.destroy()
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on('error', (e) => console.error('ws error', e.message))
    // nothing outside this callback would catch an error, and it would stop the whole server
    try {
      const headers = new Headers()
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
      headers.set('x-scripe-via', viaOf(req)) // always overwrites whatever the client sent
      const webRequest = new Request(`http://localhost${req.url}`, { headers }) // never the caller's Host, which can be anything
      const conn = hocuspocus.handleConnection(ws, webRequest)
      ws.on('message', (data) => conn.handleMessage(new Uint8Array(data)))
      ws.on('close', (code, reason) => conn.handleClose({ code, reason: reason?.toString() }))
      ws.on('pong', () => conn.touch())
    } catch (e) {
      console.error('Live connection refused:', e.message)
      ws.terminate()
    }
  })
}
function createServer() {
  const server = http.createServer(app)
  const sockets = new Set()
  server.on('connection', (s) => { sockets.add(s); s.on('close', () => sockets.delete(s)) })
  server.on('upgrade', upgrade)
  return { server, stop: () => { server.close(); sockets.forEach((s) => s.destroy()) } }
}
const { server } = createServer()

server.listen(PORT, process.env.HOST, () => console.log(`Scripe running on ${APP_URL} (port ${PORT})`))
if (process.env.DESKTOP) { startLan(createServer); initHost(createServer) }
