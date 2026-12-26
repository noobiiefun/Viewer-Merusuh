// server/originGuard.js
// Menolak request browser dari situs lain (termasuk form POST lintas situs).
// Yang lolos: tanpa Origin (bukan browser / same-origin GET), localhost,
// dan halaman yang dibuka dari server ini sendiri (mis. http://IP-PC:3000).
function isAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    const url = new URL(origin)
    return ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || url.host === req.headers.host
  } catch {
    return false
  }
}

module.exports = {
  isAllowed,
  guard: (req, res, next) => isAllowed(req) ? next() : res.status(403).json({ error: 'Origin ditolak' }),
}
