import { Campaign, Message } from '../../../lib/db'
import { sendMessage, getWAStatus } from '../../../lib/waService'

export default async function handler(req, res) {
  const { id } = req.query

  if (req.method === 'GET') {
    const campaign = Campaign.getById(id)
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign tidak ditemukan' })

    const messages = Message.getByCampaign(id)
    const stats = Message.getStats(id)
    return res.status(200).json({ success: true, data: { campaign, messages, stats } })
  }

  if (req.method === 'DELETE') {
    const campaign = Campaign.getById(id)
    if (!campaign) return res.status(404).json({ success: false, message: 'Campaign tidak ditemukan' })
    Campaign.delete(id)
    return res.status(200).json({ success: true, message: 'Campaign dihapus' })
  }

  res.status(405).json({ success: false, message: 'Method not allowed' })
}
