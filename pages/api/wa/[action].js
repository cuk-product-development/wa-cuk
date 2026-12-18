import { disconnectWA, getQRDataUrl, getWAStatus, initializeWA } from '../../../lib/waService'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export default async function handler(req, res) {
  const { action } = req.query
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')

  if (action === 'init' && req.method === 'GET') {
    try {
      await initializeWA()
      return res.status(200).json({
        success: true,
        message: 'WA init triggered',
        wa_status: getWAStatus(),
      })
    } catch (err) {
      return res.status(503).json({ success: false, message: err.message, wa_status: getWAStatus() })
    }
  }

  if (action === 'qr' && req.method === 'GET') {
    try {
      await initializeWA()
      const deadline = Date.now() + 6000
      while (!getQRDataUrl() && !getWAStatus().connected && Date.now() < deadline) {
        await wait(250)
      }

      const qr = getQRDataUrl()
      return res.status(200).json({
        success: true,
        qr,
        wa_status: getWAStatus(),
        message: qr ? undefined : 'QR code belum tersedia. Tunggu sebentar...',
      })
    } catch (err) {
      return res.status(503).json({ success: false, qr: null, message: err.message, wa_status: getWAStatus() })
    }
  }

  if (action === 'status' && req.method === 'GET') {
    return res.status(200).json({ success: true, wa_status: getWAStatus() })
  }

  if (action === 'logout' && req.method === 'POST') {
    try {
      await disconnectWA()
      return res.status(200).json({ success: true, message: 'WhatsApp disconnected' })
    } catch (err) {
      return res.status(500).json({ success: false, error: err.message })
    }
  }

  return res.status(405).json({ success: false, message: 'Method not allowed or unknown action' })
}
