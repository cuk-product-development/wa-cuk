import { Campaign, Message } from '../../../lib/db'
import { pagination } from '../../../lib/pagination'
import { sendMessage, getWAStatus } from '../../../lib/waService'

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const { search, sort_by = 'created_at', sort_order = 'desc', page = 1, per_page = 10 } = req.query
    const rows = search
      ? Campaign.search(search, sort_by, sort_order)
      : Campaign.getAll(sort_by, sort_order)

    // Parse recipients JSON string kalau perlu
    const parsed = rows.map(c => ({
      ...c,
      recipients: typeof c.recipients === 'string' ? JSON.parse(c.recipients) : c.recipients,
    }))

    const result = pagination({ page, per_page }, parsed)
    return res.status(200).json({ success: true, ...result })
  }

  if (req.method === 'POST') {
    let { name, message, recipients, target_numbers, auto_send = false } = req.body

    if (!recipients && target_numbers) {
      recipients = typeof target_numbers === 'string'
        ? target_numbers.split(',').map(n => n.trim())
        : target_numbers
    }

    if (!name || !message || !recipients || recipients.length === 0) {
      return res.status(400).json({ success: false, message: 'name, message, dan recipients wajib diisi' })
    }

    const campaign = Campaign.create({
      name, message, recipients,
      status: auto_send ? 'sending' : 'pending',
    })

    for (const phone of recipients) {
      Message.create({ campaign_id: campaign.id, phone_number: phone, message_text: message, status: 'pending' })
    }

    if (auto_send) {
      const waStatus = getWAStatus()
      if (!waStatus.connected) {
        Campaign.update(campaign.id, { status: 'failed' })
        return res.status(503).json({ success: false, message: 'WhatsApp belum terhubung. Scan QR code dulu.' })
      }

      const messages = Message.getByCampaign(campaign.id)
      let successCount = 0, failedCount = 0
      for (const msg of messages) {
        const result = await sendMessage(msg.phone_number, msg.message_text)
        Message.updateStatus(msg.id, result.success ? 'sent' : 'failed')
        result.success ? successCount++ : failedCount++
      }
      Campaign.update(campaign.id, { status: 'completed' })

      return res.status(201).json({
        success: true,
        message: 'Campaign dibuat dan dikirim',
        data: { id: campaign.id, name, total_recipients: recipients.length, total_sent: successCount, total_failed: failedCount, status: 'completed' },
      })
    }

    return res.status(201).json({
      success: true,
      message: 'Campaign dibuat',
      data: { id: campaign.id, name, total_recipients: recipients.length, status: 'pending' },
    })
  }

  res.status(405).json({ success: false, message: 'Method not allowed' })
}
