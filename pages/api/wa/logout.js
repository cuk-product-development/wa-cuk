import { disconnectWA } from '../../../lib/waService'

export default async function handler(req, res) {
  if (req.method !== 'POST')
    return res.status(405).json({ success: false, message: 'Method not allowed' })

  try {
    await disconnectWA()
    await new Promise(r => setTimeout(r, 500))
    res.status(200).json({ success: true, message: 'WhatsApp disconnected' })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
}
