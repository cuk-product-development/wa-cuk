/**
 * Dipanggil sekali saat server start via _app.jsx (server-side only trick)
 * Atau bisa di-hit manual: GET /api/wa/init
 */
import { initializeWA, getWAStatus } from '../../../lib/waService'

const initState = globalThis.__waInitState || (globalThis.__waInitState = {
  started: false,
})

export default async function handler(req, res) {
  if (req.method !== 'GET')
    return res.status(405).json({ success: false, message: 'Method not allowed' })

  if (!initState.started) {
    initState.started = true
    // fire and forget — jangan await supaya response cepat
    initializeWA().catch((err) => {
      initState.started = false
      console.error(err)
    })
  }

  res.status(200).json({ success: true, message: 'WA init triggered', wa_status: getWAStatus() })
}
