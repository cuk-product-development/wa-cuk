import { Campaign, Message } from '../../lib/db'
import { pagination } from '../../lib/pagination'
import {
  ensureWAConnected,
  getQRDataUrl,
  getWAStatus,
  initializeWA,
  sendMessage,
  stopWA,
} from '../../lib/waService'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function methodNotAllowed(res) {
  return res.status(405).json({ success: false, message: 'Method not allowed' })
}

function whatsappUnavailableMessage(status) {
  return status.connected
    ? 'WhatsApp terhubung di instance Vercel lain; pengiriman tidak tersedia dari instance ini.'
    : 'WhatsApp belum terhubung. Scan QR code dulu.'
}

async function handleWhatsApp(req, res, action) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate')

  if (action === 'init' && req.method === 'GET') {
    try {
      await initializeWA()
      return res.status(200).json({
        success: true,
        message: 'WA init triggered',
        wa_status: await getWAStatus(),
      })
    } catch (err) {
      return res.status(503).json({
        success: false,
        message: err.message,
        wa_status: await getWAStatus(),
      })
    }
  }

  if (action === 'qr' && req.method === 'GET') {
    try {
      await initializeWA()
      const deadline = Date.now() + 6000
      while (!(await getQRDataUrl()) && !(await getWAStatus()).connected && Date.now() < deadline) {
        await wait(250)
      }

      const qr = await getQRDataUrl()
      return res.status(200).json({
        success: true,
        qr,
        wa_status: await getWAStatus(),
        message: qr ? undefined : 'QR code belum tersedia. Tunggu sebentar...',
      })
    } catch (err) {
      return res.status(503).json({
        success: false,
        qr: null,
        message: err.message,
        wa_status: await getWAStatus(),
      })
    }
  }

  if (action === 'status' && req.method === 'GET') {
    return res.status(200).json({ success: true, wa_status: await getWAStatus() })
  }

  if (action === 'send' && req.method === 'POST') {
    const body = req.body || {}
    const phoneNumber = body.phone_number || body.phone
    const message = body.message
    if (!phoneNumber || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({
        success: false,
        message: 'phone_number dan message wajib diisi',
      })
    }

    if (!(await ensureWAConnected())) {
      const waStatus = await getWAStatus()
      return res.status(503).json({
        success: false,
        message: whatsappUnavailableMessage(waStatus),
        wa_status: waStatus,
        qr: await getQRDataUrl(),
      })
    }

    const result = await sendMessage(phoneNumber, message)
    if (!result.success) {
      return res.status(502).json({ success: false, message: result.error })
    }
    return res.status(200).json({ success: true, messageId: result.messageId })
  }

  if (action === 'logout' && req.method === 'POST') {
    try {
      await stopWA()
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
        const waStatus = await getWAStatus()
        return res.status(503).json({
          success: false,
          message: whatsappUnavailableMessage(waStatus),
          wa_status: waStatus,
          qr: await getQRDataUrl(),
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
      const waStatus = await getWAStatus()
      return res.status(503).json({
        success: false,
        message: whatsappUnavailableMessage(waStatus),
        wa_status: waStatus,
        qr: await getQRDataUrl(),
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

async function handleDashboardStats(req, res) {
  if (req.method !== 'GET') return methodNotAllowed(res)

  const campaigns = Campaign.getAll()
  const messages = Message.getAll()
  const recipients = campaigns.flatMap((campaign) => {
    const list = typeof campaign.recipients === 'string'
      ? JSON.parse(campaign.recipients)
      : campaign.recipients
    return Array.isArray(list) ? list : []
  })

  const today = new Date()
  today.setUTCHours(0, 0, 0, 0)
  const chartDays = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today.getTime() - (6 - index) * 24 * 60 * 60 * 1000)
    return {
      date: date.toISOString().slice(0, 10),
      sent: 0,
      failed: 0,
    }
  })
  const daysByDate = new Map(chartDays.map((day) => [day.date, day]))

  for (const message of messages) {
    const timestamp = Date.parse(message.updated_at || message.created_at)
    if (!Number.isFinite(timestamp)) continue

    const day = daysByDate.get(new Date(timestamp).toISOString().slice(0, 10))
    if (!day) continue
    if (message.status === 'sent') day.sent += 1
    if (message.status === 'failed') day.failed += 1
  }

  return res.status(200).json({
    success: true,
    data: {
      campaigns: campaigns.length,
      sent: messages.filter((message) => message.status === 'sent').length,
      pending: campaigns.filter((campaign) => campaign.status === 'pending').length,
      totalRecipients: new Set(recipients).size,
      chartDays,
    },
  })
}

export default async function handler(req, res) {
  const segments = Array.isArray(req.query.path) ? req.query.path : []

  try {
    if (segments[0] === 'wa' && segments.length === 2) {
      return await handleWhatsApp(req, res, segments[1])
    }
    if (segments[0] === 'dashboard' && segments[1] === 'stats' && segments.length === 2) {
      return await handleDashboardStats(req, res)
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
