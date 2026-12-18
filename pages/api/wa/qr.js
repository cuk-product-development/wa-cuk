import { getQRDataUrl } from '../../../lib/waService'

export default function handler(req, res) {
  if (req.method !== 'GET')
    return res.status(405).json({ success: false, message: 'Method not allowed' })

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')
  const qr = getQRDataUrl()
  if (!qr) {
    return res.status(200).json({ success: true, qr: null, message: 'QR code belum tersedia. Tunggu sebentar...' })
  }
  res.status(200).json({ success: true, qr })
}
