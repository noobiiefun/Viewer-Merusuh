// server/index.js
// Entry point — Viewer Merusuh Core Server

require('dotenv').config()
const express    = require('express')
const http       = require('http')
const { Server } = require('socket.io')
const { guard, isAllowed } = require('./originGuard')
const path       = require('path')

const eventBus = require('./core/eventBus')
require('./core/effectEngine')
require('./adapters/ahk')
require('./webhookServer')
require('./adapters/vjoy')      // Aktifkan vJoy/ViGEm virtual gamepad adapter

const { saweriаWebhookHandler } = require('./adapters/saweria')
const { trakteerWebhookHandler } = require('./adapters/trakteer')

// ── Avatar Module (opsional) ────────────────────────────────
// Aktifkan dengan AVATAR_MODULE_ENABLED=true di .env
let avatarModule = null
if (process.env.AVATAR_MODULE_ENABLED === 'true') {
  try {
    avatarModule = require('../avatar/server')
  } catch (err) {
    console.error('❌ [Avatar] Gagal load avatar module:', err.message)
    console.error('   Pastikan folder avatar/ ada dan sudah npm install di dalamnya.')
  }
}
const apiRouter     = require('./routes/api')
const pluginRouter  = require('./routes/plugin')
const envRouter     = require('./routes/env')
const testingRouter = require('./routes/testing')
const ngrokRouter   = require('./routes/ngrok')
const ngrokManager  = require('./core/ngrokManager')

const app    = express()
const server = http.createServer(app)
const io     = new Server(server, {
  allowRequest: (req, done) => done(null, isAllowed(req))
})

// ── Port: baca dari .env → PORT, default 3000 ──────
const PORT = parseInt(process.env.PORT) || 3000

// ──────────────────────────────────────────────────
// Middleware
// ──────────────────────────────────────────────────
app.use(guard)

// Simpan rawBody untuk validasi HMAC signature Saweria
app.use((req, res, next) => {
  let data = ''
  req.on('data', chunk => { data += chunk })
  req.on('end',  () => { req.rawBody = data })
  next()
})
app.use(express.json())
app.use(express.urlencoded({ extended: true }))

// ──────────────────────────────────────────────────
// Static files
// ──────────────────────────────────────────────────
// Saat packaged di Electron: __dirname = resources/app/server/
// Overlay dan dashboard ada di resources/app/overlay/ dan resources/app/dashboard/dist/
// Gunakan ROOT yang bisa override via env, atau fallback ke path relatif
const APP_ROOT = process.env.ELECTRON
  ? path.join(__dirname, '..')          // resources/app/server/../ = resources/app/
  : path.join(__dirname, '..')          // dev: server/../ = project root

app.use('/overlay',   express.static(path.join(APP_ROOT, 'overlay')))
app.use('/dashboard', express.static(path.join(APP_ROOT, 'dashboard', 'dist')))

// ──────────────────────────────────────────────────
// Webhook routes
// ──────────────────────────────────────────────────
app.post('/webhook/saweria',  saweriаWebhookHandler)
app.post('/webhook/trakteer', trakteerWebhookHandler)

// ──────────────────────────────────────────────────
// API routes
// ──────────────────────────────────────────────────
app.use('/api', apiRouter)
app.use('/api/plugin',  pluginRouter)
app.use('/api/env',     envRouter)
app.use('/api/testing', testingRouter)
app.use('/api/ngrok',   ngrokRouter)

// Root info
app.get('/', (req, res) => {
  res.json({
    name:    'Viewer Merusuh',
    version: require('../package.json').version,
    port:    PORT,
    status:  'running',
    endpoints: {
      webhook_saweria:  `POST /webhook/saweria`,
      webhook_trakteer: `POST /webhook/trakteer`,
      api:              `/api/*`,
      overlay:          `/overlay`,
      dashboard:        `/dashboard`,
      test_donation:    `POST /api/test/donation (dev only)`,
    }
  })
})

// ──────────────────────────────────────────────────
// Socket.io — realtime ke dashboard & overlay
// ──────────────────────────────────────────────────
io.on('connection', (socket) => {
  console.log(`🔌 [Socket.io] Client terhubung: ${socket.id}`)
  socket.on('disconnect', () => {
    console.log(`🔌 [Socket.io] Client putus: ${socket.id}`)
  })
})

eventBus.on('donation',       (donation) => { io.emit('donation', donation) })
eventBus.on('test_log',       (log)      => { io.emit('test_log', log) })
eventBus.on('config_updated', ()          => { io.emit('config_updated', {}) })
eventBus.on('ngrok_status',   (status)   => { io.emit('ngrok_status', status) })

// Forward chat ke eventBus agar avatar module bisa update last_seen viewer
// Emit ini dari adapter YouTube polling atau chat handler yang sudah ada
// Format: eventBus.emit('chat_message', { username: 'Clonze', message: 'halo!' })
eventBus.on('chat_message', (chat) => { io.emit('chat_message', chat) })

eventBus.on('effect',   ({ effect, donation }) => {
  io.emit('effect', {
    id:         effect.id,
    name:       effect.name,
    actionKey:  effect.action_key,
    durationMs: effect.duration_ms,
    donation: {
      platform:    donation.platform,
      donatorName: donation.donatorName,
      amount:      donation.amount,
      message:     donation.message,
    }
  })
})

// ──────────────────────────────────────────────────
// Error handler
// ──────────────────────────────────────────────────
app.use((err, req, res, next) => {
  console.error('❌ Server error:', err.message)
  res.status(500).json({ success: false, error: 'Internal server error' })
})

// ──────────────────────────────────────────────────
// Start — dengan deteksi port bentrok yang jelas
// ──────────────────────────────────────────────────
server.listen(PORT, () => {
  const line = '═'.repeat(47)
  console.log(`
╔${line}╗
║         🎮  VIEWER MERUSUH v1.0.0              ║
╠${line}╣
║  Port    : ${String(PORT).padEnd(37)}║
║  Server  : http://localhost:${String(PORT).padEnd(19)}║
║  Overlay : http://localhost:${PORT}/overlay          ║
║  Dashboard: http://localhost:${PORT}/dashboard       ║
║                                               ║
║  Webhook Saweria  : POST /webhook/saweria     ║
║  Webhook Trakteer : POST /webhook/trakteer    ║
║                                               ║
║  ⚙️  Ganti port: edit PORT= di file .env       ║
║  Mode: ${(process.env.NODE_ENV || 'development').padEnd(39)}║
╚${line}╝
  `)

  // ── Ngrok Autostart ────────────────────────────────────
  if (process.env.NGROK_AUTOSTART === 'true' && process.env.NGROK_AUTHTOKEN) {
    ngrokManager.start({ authtoken: process.env.NGROK_AUTHTOKEN, port: PORT })
      .then(({ url }) => console.log(`🌐 [Ngrok] Tunnel aktif: ${url}`))
      .catch(err => console.error(`❌ [Ngrok] Gagal autostart: ${err.message}`))
  }

  // ── Mount Avatar Module ─────────────────────────────────
  if (avatarModule) {
    avatarModule.init({ app, io, eventBus })
    const avatarPort = process.env.AVATAR_PORT || 3500
    console.log(`👾 [Avatar] Module aktif`)
    console.log(`   Dashboard avatar : http://localhost:${PORT}/avatar/dashboard`)
    console.log(`   Overlay OBS      : http://localhost:${PORT}/avatar/overlay`)
    console.log(`   Halaman pick     : http://localhost:${PORT}/avatar/pick`)
  }
})

// Handle port bentrok — tampilkan pesan yang jelas
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`❌ PORT ${PORT} sudah dipakai aplikasi lain!`)
    console.error(`   Ganti PORT di file .env lalu restart.`)
  } else {
    console.error('❌ Server error:', err.message)
  }
  // Emit event agar Electron bisa handle — jangan process.exit di sini
  // karena saat dijalankan dari Electron, exit akan kill seluruh app
  server.emit('vm-error', err)
  if (!process.env.ELECTRON) {
    process.exit(1)
  }
})

module.exports = { app, server, io }
