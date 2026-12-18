import { Campaign, Message } from '../../lib/db'
import { pagination } from '../../lib/pagination'
import {
  disconnectWA,
  ensureWAConnected,
  getQRDataUrl,
  getWAStatus,
  initializeWA,
  sendMessage,
} from '../../lib/waService'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function methodNotAllowed(res) {
  return res.status(405).json({ success: false, message: 'Method not allowed' })
}

async function handleWhatsApp(req, res, action) {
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
      return res.status(503).json({
        success: false,
        message: err.message,
        wa_status: getWAStatus(),
      })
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
      return res.status(503).json({
        success: false,
        qr: null,
        message: err.message,
        wa_status: getWAStatus(),
      })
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

  return methodNotAllowed(res)
}

async function handleCampaigns(req, res, segments) {
  if (segments.length === 1) {
    if (req.method === 'GET') {
      const {
        search,
        sort_by = 'created_at',
        sort_order = 'desc',
        page = 1,
        per_page = 10,
      } = req.query
      const rows = search
        ? Campaign.search(search, sort_by, sort_order)
        : Campaign.getAll(sort_by, sort_order)
      const parsed = rows.map((campaign) => ({
        ...campaign,
        recipients: typeof campaign.recipients === 'string'
          ? JSON.parse(campaign.recipients)
          : campaign.recipients,
      }))
      return res.status(200).json({
        success: true,
        ...pagination({ page, per_page }, parsed),
      })
    }

    if (req.method === 'POST') {
      let { name, message, recipients, target_numbers, auto_send = false } = req.body

      if (!recipients && target_numbers) {
        recipients = typeof target_numbers === 'string'
          ? target_numbers.split(',').map((number) => number.trim())
          : target_numbers
      }

      if (!name || !message || !recipients || recipients.length === 0) {
        return res.status(400).json({
          success: false,
          message: 'name, message, dan recipients wajib diisi',
        })
      }

      if (auto_send && !(await ensureWAConnected())) {
        return res.status(503).json({
          success: false,
          message: 'WhatsApp belum terhubung. Scan QR code dulu.',
          wa_status: getWAStatus(),
          qr: getQRDataUrl(),
        })
      }

      const campaign = Campaign.create({
        name,
        message,
        recipients,
        status: auto_send ? 'sending' : 'pending',
      })

      for (const phone of recipients) {
        Message.create({
          campaign_id: campaign.id,
          phone_number: phone,
          message_text: message,
          status: 'pending',
        })
      }

      if (!auto_send) {
        return res.status(201).json({
          success: true,
          message: 'Campaign dibuat',
          data: {
            id: campaign.id,
            name,
            total_recipients: recipients.length,
            status: 'pending',
          },
        })
      }

      const messages = Message.getByCampaign(campaign.id)
      let successCount = 0
      let failedCount = 0
      for (const msg of messages) {
        const result = await sendMessage(msg.phone_number, msg.message_text)
        Message.updateStatus(msg.id, result.success ? 'sent' : 'failed')
        result.success ? successCount++ : failedCount++
      }
      Campaign.update(campaign.id, { status: 'completed' })

      return res.status(201).json({
        success: true,
        message: 'Campaign dibuat dan dikirim',
        data: {
          id: campaign.id,
          name,
          total_recipients: recipients.length,
          total_sent: successCount,
          total_failed: failedCount,
          status: 'completed',
        },
      })
    }

    return methodNotAllowed(res)
  }

  const id = segments[1]
  if (segments.length === 2) {
    if (req.method === 'GET') {
      const campaign = Campaign.getById(id)
      if (!campaign) {
        return res.status(404).json({ success: false, message: 'Campaign tidak ditemukan' })
      }
      return res.status(200).json({
        success: true,
        data: {
          campaign,
          messages: Message.getByCampaign(id),
          stats: Message.getStats(id),
        },
      })
    }

    if (req.method === 'DELETE') {
      const campaign = Campaign.getById(id)
      if (!campaign) {
        return res.status(404).json({ success: false, message: 'Campaign tidak ditemukan' })
      }
      Campaign.delete(id)
      return res.status(200).json({ success: true, message: 'Campaign dihapus' })
    }

    return methodNotAllowed(res)
  }

  if (segments.length === 3 && segments[2] === 'send' && req.method === 'POST') {
    const campaign = Campaign.getById(id)
    if (!campaign) {
      return res.status(404).json({ success: false, message: 'Campaign tidak ditemukan' })
    }

    if (!(await ensureWAConnected())) {
      return res.status(503).json({
        success: false,
        message: 'WhatsApp belum terhubung. Silakan scan QR code terlebih dahulu.',
        wa_status: getWAStatus(),
        qr: getQRDataUrl(),
      })
    }

    Campaign.update(id, { status: 'sending' })
    const messages = Message.getByCampaign(id)
    let successCount = 0
    let failedCount = 0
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

  return res.status(404).json({ success: false, message: 'Route tidak ditemukan' })
}

export default async function handler(req, res) {
  const segments = Array.isArray(req.query.path) ? req.query.path : []

  try {
    if (segments[0] === 'wa' && segments.length === 2) {
      return await handleWhatsApp(req, res, segments[1])
    }
    if (segments[0] === 'campaigns') {
      return await handleCampaigns(req, res, segments)
    }
    return res.status(404).json({ success: false, message: 'Route tidak ditemukan' })
  } catch (err) {
    console.error('[API ERROR]', err)
    return res.status(500).json({ success: false, message: 'Request gagal diproses' })
  }
}
