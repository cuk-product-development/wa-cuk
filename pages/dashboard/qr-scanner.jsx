import { useState, useEffect, useRef } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'

export default function QRScanner() {
  const [qrCode, setQrCode] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [waStatus, setWaStatus] = useState(null)
  const [isConnected, setIsConnected] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)
  const statusInterval = useRef(null)
  const qrInterval = useRef(null)
  const qrRequestInFlight = useRef(false)

  const fetchQR = async () => {
    if (qrRequestInFlight.current) return
    qrRequestInFlight.current = true
    try {
      const res = await fetch('/api/wa/qr')
      const json = await res.json()
      if (json.qr) { setQrCode(json.qr); setError('') }
      else setError(json.message || 'QR belum tersedia')
    } catch (err) { setError('Gagal ambil QR: ' + err.message) }
    finally {
      qrRequestInFlight.current = false
      setLoading(false)
    }
  }

  const fetchStatus = async () => {
    try {
      const res = await fetch('/api/wa/status')
      const json = await res.json()
      setWaStatus(json.wa_status)
    } catch (_) {}
  }

  const startWA = async () => {
    try {
      const res = await fetch('/api/wa/init')
      const json = await res.json()
      if (!res.ok) setError(json.message || 'Gagal memulai WhatsApp')
    } catch (err) {
      setError('Gagal memulai WhatsApp: ' + err.message)
    }
    await fetchQR()
  }

  useEffect(() => {
    startWA()
    fetchStatus()
    statusInterval.current = setInterval(fetchStatus, 8000)
    qrInterval.current = setInterval(fetchQR, 3000)
    return () => {
      clearInterval(qrInterval.current)
      clearInterval(statusInterval.current)
    }
  }, [])

  useEffect(() => {
    const connected = waStatus?.connected === true
    if (connected && !isConnected) setIsConnected(true)
    if (!connected && isConnected) {
      setIsConnected(false)
      setQrCode(null)
      setError('WhatsApp terputus. Scan QR lagi.')
    }
  }, [waStatus?.connected])

  const handleLogoutWA = async () => {
    setLoggingOut(true)
    clearInterval(statusInterval.current)
    clearInterval(qrInterval.current)
    setIsConnected(false)
    setQrCode(null)
    setError('')
    setLoading(true)

    try {
      await fetch('/api/wa/logout', { method: 'POST' })
    } catch (_) {}

    await new Promise(r => setTimeout(r, 2500))
    await startWA()
    setLoggingOut(false)

    statusInterval.current = setInterval(fetchStatus, 8000)
    qrInterval.current = setInterval(fetchQR, 3000)
  }

  return (
    <ProtectedRoute requiredRole="1,2">
      <Layout>
        <main className="qr-page">
          <section className="qr-card">

            {!isConnected && (
              <div className="qr-card-heading">
                <span className="qr-heading-icon">🔗</span>
                <div>
                  <h2>Scan QR WhatsApp</h2>
                  <p>Scan dengan ponsel untuk terhubung</p>
                </div>
              </div>
            )}

            {/* Status */}
            <div className="qr-status">
              <strong>Status:</strong>
              <span className={waStatus?.connected ? 'connected' : 'waiting'}>
                {waStatus === null ? '⏳ Memuat...' : waStatus.connected ? '✅ Terhubung' : '⏳ Menunggu...'}
              </span>
            </div>

            {/* QR Section */}
            {!isConnected && (
              <div className="qr-section">
                {loading && <div className="qr-loading">⏳ Memuat QR Code...</div>}
                {!loading && error && !qrCode && (
                  <div className="qr-error">
                    <p>⚠️ {error}</p>
                    <button onClick={fetchQR}>Coba Lagi</button>
                  </div>
                )}
                {qrCode && (
                  <div className="qr-result">
                    <img src={qrCode} alt="QR Code" />
                    <p>👆 Arahkan kamera ke QR code ini</p>
                  </div>
                )}
              </div>
            )}

            {/* Connected State */}
            {isConnected && (
              <div style={{ textAlign: 'center', paddingTop: 10 }}>
                <div style={{ width: 100, height: 100, borderRadius: '50%', background: 'linear-gradient(135deg,#10b981,#059669)', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 20px', boxShadow: '0 10px 30px rgba(16,185,129,0.3)' }}>
                  <span style={{ fontSize: 48 }}>💬</span>
                </div>
                <h2 style={{ color: '#1f2937' }}>WhatsApp Connected</h2>
                <p style={{ color: 'var(--muted)', fontSize: 14 }}>Perangkat Anda berhasil terhubung</p>
                <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, padding: '10px 16px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 20 }}>
                  <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
                  <span style={{ fontSize: 14, fontWeight: 600, color: '#059669' }}>Connected & Ready</span>
                </div>
                <button onClick={handleLogoutWA} disabled={loggingOut} style={{ width: '100%', padding: '13px 20px', background: '#ef4444', color: 'white', border: 'none', borderRadius: 8, fontSize: 15, fontWeight: 600, cursor: loggingOut ? 'not-allowed' : 'pointer', opacity: loggingOut ? 0.7 : 1 }}>
                  {loggingOut ? '⏳ Logging out...' : 'Logout WhatsApp'}
                </button>
              </div>
            )}

            {!isConnected && (
              <div className="qr-instructions">
                <strong>Cara Scan:</strong>
                <ol style={{ margin: '8px 0 0', paddingLeft: 18 }}>
                  <li>Buka WhatsApp di ponsel</li>
                  <li>Pengaturan → Perangkat Tertaut</li>
                  <li>Tambah Perangkat → Scan QR</li>
                </ol>
              </div>
            )}
          </section>
        </main>
      </Layout>
    </ProtectedRoute>
  )
}
