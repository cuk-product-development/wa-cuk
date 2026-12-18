import { Campaign, Message } from '../../../../lib/db'
import { sendMessage, getWAStatus } from '../../../../lib/waService'

export default async function handler(req, res) {
  if (req.method !== 'POST')
    return res.status(405).json({ success: false, message: 'Method not allowed' })

  const { id } = req.query
  const campaign = Campaign.getById(id)
  if (!campaign) return res.status(404).json({ success: false, message: 'Campaign tidak ditemukan' })

  const waStatus = getWAStatus()
  if (!waStatus.connected) {
    return res.status(503).json({
      success: false,
      message: 'WhatsApp belum terhubung. Silakan scan QR code terlebih dahulu.',
      wa_status: waStatus,
    })
  }

  Campaign.update(id, { status: 'sending' })
  const messages = Message.getByCampaign(id)

  let successCount = 0, failedCount = 0
  for (const msg of messages) {
    const result = await sendMessage(msg.phone_number, msg.message_text)
    Message.updateStatus(msg.id, result.success ? 'sent' : 'failed')
    result.success ? successCount++ : failedCount++
  }

  Campaign.update(id, { status: 'completed' })

  return res.status(200).json({
    success: true,
    message: 'Blast selesai',
    total_sent: successCount,
    total_failed: failedCount,
    total_messages: messages.length,
  })
}
