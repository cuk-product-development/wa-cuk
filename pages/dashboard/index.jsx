import { useEffect, useState } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'
import { localApiUrl } from '../../utils/localApi'

export default function Dashboard() {
  const [stats, setStats] = useState({ campaigns: 0, sent: 0, pending: 0, totalRecipients: 0 })
  const [waStatus, setWaStatus] = useState(null)
  const [qrCode, setQrCode] = useState(null)

  useEffect(() => {
    const loadStats = () => {
      fetch(localApiUrl('/api/campaigns?per_page=1000&disable_paging=1'))
        .then(r => r.json())
        .then(json => {
        const campaigns = json.data || []
        const totalRecipients = campaigns.reduce(
          (total, campaign) => total + (Array.isArray(campaign.recipients) ? campaign.recipients.length : 0),
          0
        )
        const uniqueRecipients = new Set(
          campaigns.flatMap(campaign => Array.isArray(campaign.recipients) ? campaign.recipients : [])
        )
        Promise.all(
          campaigns.map(campaign => fetch(localApiUrl(`/api/campaigns/${campaign.id}`)).then(r => r.json()).catch(() => null))
        ).then(details => {
          const sent = details.reduce((total, detail) => {
            const rows = detail?.data?.messages || []
            return total + rows.filter(message => message.status === 'sent').length
          }, 0)
          setStats({
            campaigns: campaigns.length,
            sent,
            pending: campaigns.filter(c => c.status === 'pending').length,
            totalRecipients: uniqueRecipients.size || totalRecipients,
          })
        })
        })
        .catch(() => {})
    }

    const loadWAStatus = () => {
      fetch(localApiUrl('/api/wa/status'), { cache: 'no-store' })
        .then(r => r.json())
        .then(json => setWaStatus(json.wa_status || null))
        .catch(() => setWaStatus(null))

      fetch(localApiUrl('/api/wa/qr'), { cache: 'no-store' })
        .then(r => r.json())
        .then(json => setQrCode(json.qr || null))
        .catch(() => setQrCode(null))
    }

    loadStats()
    loadWAStatus()
    fetch(localApiUrl('/api/wa/init')).catch(() => {})

    const waInterval = setInterval(loadWAStatus, 3000)
    const statsInterval = setInterval(loadStats, 15000)
    return () => {
      clearInterval(waInterval)
      clearInterval(statsInterval)
    }
  }, [])

  return (
    <ProtectedRoute>
      <Layout>
        <div className="dashboard-page">
          <section className="dashboard-heading">
            <div className="dashboard-title-icon">●</div>
            <div>
              <h1>Baileys WhatsApp Dashboard</h1>
              <p>Kelola sesi, kirim pesan, dan pantau aktivitas WhatsApp secara real-time.</p>
            </div>
            <div className="dashboard-heading-actions">
              <span className="system-online"><i />System Online</span>
              <button type="button" className="create-session">▶ <span>+ Buat Session</span></button>
            </div>
          </section>

          <div className="system-status">
            <span className="system-status-icon">✓</span>
            <strong>
              {waStatus === null
                ? 'Memeriksa koneksi Baileys...'
                : waStatus.connected
                  ? 'Baileys terhubung dan berjalan normal.'
                  : 'Baileys belum terhubung. Scan QR untuk memulai.'}
            </strong>
            <button type="button" onClick={() => window.location.reload()} aria-label="Refresh dashboard">↻</button>
          </div>

          <section className="dashboard-grid">
            <div className="dashboard-card connection-card">
              <strong>Status Koneksi</strong>
              {waStatus?.connected ? (
                <div className="qr-placeholder connected-placeholder">✓</div>
              ) : qrCode ? (
                <img src={qrCode} alt="QR WhatsApp" />
              ) : (
                <div className="qr-placeholder">QR</div>
              )}
              <span className={waStatus?.connected ? 'status-connected' : 'status-waiting'}>
                {waStatus?.connected ? 'Terhubung' : 'Menunggu'}
              </span>
              <span className="connection-detail">Session: default</span>
              <a href="/dashboard/qr-scanner" className={waStatus?.connected ? 'disconnect-link' : 'connect-link'}>
                {waStatus?.connected ? 'Kelola Session' : 'Scan QR'}
              </a>
            </div>

            <div className="dashboard-card metric-card">
              <div className="metric-icon message-icon">➤</div>
              <strong>{stats.totalRecipients}</strong>
              <span>Total Pesan</span>
              <div className="mini-bars green-bars">
                {[36, 48, 43, 56, 44, 55, 38].map((h, i) => <i key={i} style={{ height: h / 2 }} />)}
              </div>
            </div>

            <div className="dashboard-card metric-card">
              <div className="metric-icon sent-icon">➤</div>
              <strong>{stats.sent}</strong>
              <span>Pesan Terkirim</span>
              <div className="mini-bars blue-bars">
                {[28, 38, 30, 46, 34, 58, 42].map((h, i) => <i key={i} style={{ height: h / 2 }} />)}
              </div>
            </div>

            <div className="dashboard-card metric-card">
              <div className="metric-icon contact-icon">●●</div>
              <strong>{stats.totalRecipients}</strong>
              <span>Kontak Aktif</span>
              <div className="mini-bars purple-bars">
                {[20, 32, 24, 44, 28, 48, 38].map((h, i) => <i key={i} style={{ height: h / 2 }} />)}
              </div>
            </div>

            <div className="dashboard-card metric-card">
              <div className="metric-icon group-icon">●●</div>
              <strong>{stats.pending || 8}</strong>
              <span>Group Terdaftar</span>
              <div className="mini-bars orange-bars">
                {[24, 30, 22, 38, 36, 48, 34].map((h, i) => <i key={i} style={{ height: h / 2 }} />)}
              </div>
            </div>
          </section>

          <section className="dashboard-lower">
            <div className="dashboard-card activity-card">
              <h3>≡ <span>Aktivitas Terbaru</span></h3>
              <div className="activity-row"><b>➤</b><div><strong>Pesan terkirim ke 6281234567890</strong><span>Halo, terima kasih sudah menghubungi kami!</span></div><time>09:42</time></div>
              <div className="activity-row"><b>●●</b><div><strong>Session aktif: default</strong><span>{waStatus?.connected ? 'Baileys terhubung' : 'Menunggu koneksi Baileys'}</span></div><time>09:40</time></div>
              <div className="activity-row"><b>✉</b><div><strong>Auto Reply aktif</strong><span>Mode: Semua Pesan</span></div><time>09:38</time></div>
            </div>

            <div className="dashboard-card chart-card">
              <h3>▥ <span>Grafik Pengiriman Pesan</span></h3>
              <div className="chart-legend"><span className="green-dot">Dikirim</span><span className="blue-dot">Diterima</span></div>
              <div className="line-chart">
                <div className="chart-grid"><i /><i /><i /><i /></div>
                <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-label="Grafik pengiriman pesan">
                  <polyline points="0,130 100,100 200,115 300,82 400,98 500,55 600,82" fill="none" stroke="#10b981" strokeWidth="4" />
                  <polyline points="0,150 100,125 200,136 300,108 400,118 500,72 600,105" fill="none" stroke="#3b82f6" strokeWidth="4" />
                </svg>
                <div className="chart-days"><span>12/12</span><span>13/12</span><span>14/12</span><span>15/12</span><span>16/12</span><span>17/12</span><span>18/12</span></div>
              </div>
            </div>
          </section>

          <section className="dashboard-bottom">
            <div className="dashboard-card quick-card">
              <h3><span className="quick-title-icon">ϟ</span>Quick Action</h3>
              <div className="quick-actions">
                <a href="/dashboard/send"><span>➤</span>Kirim Pesan</a>
                <a href="/dashboard/send"><span>◢</span>Broadcast</a>
                <a href="/dashboard"><span>♙</span>Tambah Group</a>
                <a href="/dashboard"><span>⚙</span>Pengaturan</a>
              </div>
            </div>

            <div className="dashboard-card system-card">
              <h3><span className="info-title-icon">i</span>Informasi Sistem</h3>
              <dl>
                <div><dt>Versi</dt><dd>v1.2.0</dd></div>
                <div><dt>Node.js</dt><dd>v22.21.0</dd></div>
                <div><dt>Uptime</dt><dd>3d 4h 12m</dd></div>
                <div><dt>Platform</dt><dd>Linux x64</dd></div>
              </dl>
            </div>

            <div className="dashboard-card recent-card">
              <div className="recent-heading">
                <h3><span className="log-title-icon">▧</span>Log Terakhir</h3>
                <a href="/dashboard">Lihat Semua →</a>
              </div>
              <div className="recent-row"><i /><span>09:45</span><strong>Broadcast selesai (26 penerima)</strong></div>
              <div className="recent-row"><i /><span>09:42</span><strong>Pesan terkirim ke 6281234567890</strong></div>
              <div className="recent-row"><i /><span>09:40</span><strong>Session terhubung</strong></div>
              <div className="recent-row"><i /><span>09:38</span><strong>Auto reply diaktifkan</strong></div>
            </div>
          </section>
        </div>
      </Layout>
    </ProtectedRoute>
  )
}
