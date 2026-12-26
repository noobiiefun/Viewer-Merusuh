// server/webhookServer.js
// Server kecil khusus webhook. HANYA port ini yang boleh dibuka lewat ngrok,
// sehingga dashboard, /api, dan .env tidak bisa diakses dari internet.
const express = require('express')
const { saweriаWebhookHandler } = require('./adapters/saweria')
const { trakteerWebhookHandler } = require('./adapters/trakteer')

const port = parseInt(process.env.WEBHOOK_PORT) || (parseInt(process.env.PORT) || 3000) + 10
const app = express()
const keepRaw = (req, res, buf) => { req.rawBody = buf.toString() }

app.disable('x-powered-by')
app.use(express.json({ limit: '100kb', verify: keepRaw }))
app.use(express.urlencoded({ extended: true, limit: '100kb', verify: keepRaw }))

app.post('/webhook/saweria', saweriаWebhookHandler)
app.post('/webhook/trakteer', trakteerWebhookHandler)
app.get('/api/ngrok/ping-target', (req, res) => res.json({ ok: true })) // tombol Test tunnel
app.use((req, res) => res.status(404).end())
app.use((err, req, res, next) => res.status(err.status || 500).end())

app.listen(port, '127.0.0.1', () => console.log(`🔒 [Webhook] Aktif di 127.0.0.1:${port}`))
  .on('error', err => console.error(`❌ [Webhook] Port ${port} gagal: ${err.message}`))

module.exports = { port, addr: `127.0.0.1:${port}` }
