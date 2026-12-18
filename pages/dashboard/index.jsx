import { useEffect, useState } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'

function chartPoints(days, key, maxValue) {
  return days.map((day, index) => {
    const x = days.length === 1 ? 300 : (index * 600) / (days.length - 1)
    const y = 150 - (day[key] / maxValue) * 110
    return `${x},${y}`
  }).join(' ')
}

export default function Dashboard() {
  const [stats, setStats] = useState({
    campaigns: 0,
    sent: 0,
    pending: 0,
    totalRecipients: 0,
    chartDays: [],
  })
  const [statsError, setStatsError] = useState('')
  const [statsLoading, setStatsLoading] = useState(true)
  const [waStatus, setWaStatus] = useState(null)
  const [qrCode, setQrCode] = useState(null)

  useEffect(() => {
    const loadStats = async () => {
      try {
        const response = await fetch('/api/dashboard/stats', { cache: 'no-store' })
        const json = await response.json()
        if (!response.ok || !json.success) {
          throw new Error(json.message || 'Gagal memuat statistik dashboard')
        }
        setStats(json.data)
        setStatsError('')
        setStatsLoading(false)
      } catch (error) {
        setStatsError(error.message)
        setStatsLoading(false)
      }
    }

    const loadWAStatus = () => {
      fetch('/api/wa/status', { cache: 'no-store' })
        .then(r => r.json())
        .then(json => setWaStatus(json.wa_status || null))
        .catch(() => setWaStatus(null))

      fetch('/api/wa/qr', { cache: 'no-store' })
        .then(r => r.json())
        .then(json => setQrCode(json.qr || null))
        .catch(() => setQrCode(null))
    }

    loadStats()
    loadWAStatus()
    fetch('/api/wa/init').catch(() => {})

    const waInterval = setInterval(loadWAStatus, 3000)
    const statsInterval = setInterval(loadStats, 15000)
    return () => {
      clearInterval(waInterval)
      clearInterval(statsInterval)
    }
  }, [])

  const chartDays = stats.chartDays || []
  const chartMaxValue = Math.max(
    1,
    ...chartDays.map((day) => Math.max(day.sent, day.failed))
  )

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
              <strong>{stats.pending}</strong>
              <span>Campaign Pending</span>
              <div className="mini-bars orange-bars">
                {[24, 30, 22, 38, 36, 48, 34].map((h, i) => <i key={i} style={{ height: h / 2 }} />)}
              </div>
            </div>
          </section>

          <section className="dashboard-lower">
            <div className="dashboard-card chart-card">
              <h3>▥ <span>Grafik Pengiriman Pesan</span></h3>
              <div className="chart-legend"><span className="green-dot">Dikirim</span><span className="blue-dot">Gagal</span></div>
              <div className="line-chart">
                <div className="chart-grid"><i /><i /><i /><i /></div>
                <svg viewBox="0 0 600 180" preserveAspectRatio="none" aria-label="Grafik pengiriman pesan">
                  <polyline points={chartPoints(chartDays, 'sent', chartMaxValue)} fill="none" stroke="#10b981" strokeWidth="4" />
                  <polyline points={chartPoints(chartDays, 'failed', chartMaxValue)} fill="none" stroke="#3b82f6" strokeWidth="4" />
                </svg>
                <div className="chart-days">
                  {chartDays.map((day) => (
                    <span key={day.date}>
                      {new Date(`${day.date}T00:00:00Z`).toLocaleDateString('id-ID', {
                        day: '2-digit',
                        month: '2-digit',
                        timeZone: 'UTC',
                      })}
                    </span>
                  ))}
                </div>
              </div>
              {statsError
                ? <p className="chart-message chart-error">Gagal memuat data: {statsError}</p>
                : statsLoading
                  ? <p className="chart-message">Memuat data pengiriman...</p>
                  : chartDays.every((day) => day.sent === 0 && day.failed === 0)
                    ? <p className="chart-message">Belum ada data pengiriman dalam 7 hari terakhir.</p>
                  : null}
            </div>
          </section>
        </div>
      </Layout>
    </ProtectedRoute>
  )
}
