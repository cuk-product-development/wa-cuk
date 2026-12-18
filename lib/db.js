/**
 * JSON "database" — semua data disimpan di /data/*.json
 * Semua operasi sync dengan fs.readFileSync / writeFileSync
 * supaya bisa dipanggil dari API routes tanpa async file locking.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')

const isVercelFunction = process.cwd().startsWith('/var/task')
const DATA_DIR = isVercelFunction
  ? path.join(os.tmpdir(), 'wa-cuk-data')
  : path.join(process.cwd(), 'data')

function filePath(name) {
  return path.join(DATA_DIR, `${name}.json`)
}

function readAll(name) {
  const fp = filePath(name)
  if (!fs.existsSync(fp)) return []
  try {
    return JSON.parse(fs.readFileSync(fp, 'utf8'))
  } catch {
    return []
  }
}

function writeAll(name, data) {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true })
  fs.writeFileSync(filePath(name), JSON.stringify(data, null, 2), 'utf8')
}

// ---------- campaigns ----------
const Campaign = {
  getAll(sortBy = 'created_at', sortOrder = 'desc') {
    const rows = readAll('campaigns')
    return [...rows].sort((a, b) => {
      const av = a[sortBy] ?? ''
      const bv = b[sortBy] ?? ''
      const cmp = av < bv ? -1 : av > bv ? 1 : 0
      return sortOrder === 'asc' ? cmp : -cmp
    })
  },

  search(keyword, sortBy = 'created_at', sortOrder = 'desc') {
    const kw = keyword.toLowerCase()
    const rows = readAll('campaigns').filter(
      c =>
        (c.name || '').toLowerCase().includes(kw) ||
        (c.message || '').toLowerCase().includes(kw)
    )
    return [...rows].sort((a, b) => {
      const av = a[sortBy] ?? ''
      const bv = b[sortBy] ?? ''
      const cmp = av < bv ? -1 : av > bv ? 1 : 0
      return sortOrder === 'asc' ? cmp : -cmp
    })
  },

  getById(id) {
    return readAll('campaigns').find(c => String(c.id) === String(id)) || null
  },

  create(data) {
    const rows = readAll('campaigns')
    const maxId = rows.reduce((m, c) => Math.max(m, Number(c.id) || 0), 0)
    const now = new Date().toISOString()
    const record = {
      id: maxId + 1,
      name: data.name,
      message: data.message,
      recipients: data.recipients || [],
      status: data.status || 'pending',
      created_at: now,
      updated_at: now,
    }
    rows.push(record)
    writeAll('campaigns', rows)
    return record
  },

  update(id, data) {
    const rows = readAll('campaigns')
    const idx = rows.findIndex(c => String(c.id) === String(id))
    if (idx === -1) return null
    rows[idx] = { ...rows[idx], ...data, updated_at: new Date().toISOString() }
    writeAll('campaigns', rows)
    return rows[idx]
  },

  delete(id) {
    const rows = readAll('campaigns')
    const filtered = rows.filter(c => String(c.id) !== String(id))
    writeAll('campaigns', filtered)
    return true
  },
}

// ---------- messages ----------
const Message = {
  getAll() {
    return readAll('messages')
  },

  getByCampaign(campaignId) {
    return readAll('messages')
      .filter(m => String(m.campaign_id) === String(campaignId))
      .sort((a, b) => (a.created_at > b.created_at ? -1 : 1))
  },

  create(data) {
    const rows = readAll('messages')
    const maxId = rows.reduce((m, r) => Math.max(m, Number(r.id) || 0), 0)
    const now = new Date().toISOString()
    const record = {
      id: maxId + 1,
      campaign_id: data.campaign_id,
      phone_number: data.phone_number,
      message_text: data.message_text,
      status: data.status || 'pending',
      created_at: now,
      updated_at: now,
    }
    rows.push(record)
    writeAll('messages', rows)
    return record
  },

  updateStatus(id, status) {
    const rows = readAll('messages')
    const idx = rows.findIndex(r => String(r.id) === String(id))
    if (idx === -1) return null
    rows[idx].status = status
    rows[idx].updated_at = new Date().toISOString()
    writeAll('messages', rows)
    return rows[idx]
  },

  getStats(campaignId) {
    const rows = readAll('messages').filter(
      m => String(m.campaign_id) === String(campaignId)
    )
    const counts = {}
    for (const r of rows) counts[r.status] = (counts[r.status] || 0) + 1
    return Object.entries(counts).map(([status, count]) => ({ status, count }))
  },
}

module.exports = { Campaign, Message }
