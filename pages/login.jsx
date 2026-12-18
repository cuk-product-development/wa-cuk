import { useState } from 'react'
import { useRouter } from 'next/router'

const BG_IMAGE = 'https://oc.octopoda.id/assets/img/bg-login.jpg'

export default function Login() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  async function handleSubmit(e) {
    e.preventDefault()
    setLoading(true)
    setError('')

    // generate a stable device_id per browser session
    let device_id = ''
    try {
      device_id = localStorage.getItem('ff_device_id') || ''
      if (!device_id) {
        device_id = 'web-' + Math.random().toString(36).slice(2) + '-' + Date.now()
        localStorage.setItem('ff_device_id', device_id)
      }
    } catch (_) {
      device_id = 'web-' + Date.now()
    }

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, device_id }),
      })

      const data = await res.json()

      if (!res.ok || data.authenticated === false || data.error) {
        setError(data.message || data.error || 'Email atau password salah.')
        return
      }

      // persist session for Next.js client-side auth checks
      const maxAge = 86400
      document.cookie = `ff_auth=1; path=/; max-age=${maxAge}; samesite=Lax`
      document.cookie = `ff_user=${encodeURIComponent(JSON.stringify({
        user_id: data.user_id,
        name: data.name,
        email: data.email,
        role: data.role,
        role_name: data.role_name,
        role_id: data.role_id,
        landing_page: data.landing_page,
      }))}; path=/; max-age=${maxAge}; samesite=Lax`

      try {
        localStorage.setItem('ff_session', JSON.stringify(data))
      } catch (_) {}

      router.push('/dashboard')
    } catch (err) {
      setError('Gagal terhubung ke server. Periksa koneksi internet.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="ff-wrapper">
      <div className="ff-bg-fallback" />
      <div className="ff-bg" style={{ backgroundImage: `url('${BG_IMAGE}')` }} />

      <div className="ff-card">
        <div className="ff-logo">
          <img src="/logo.svg" alt="Fresh Factory" style={{ width: 180, height: 'auto', marginBottom: 2 }} />
        </div>
        <p className="ff-tagline">Operation Control Center</p>
        <p className="ff-sub">Masuk untuk melanjutkan</p>

        <form onSubmit={handleSubmit}>
          <div className="ff-field">
            <label className="ff-label" htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="ff-input"
              placeholder="email@mail.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              disabled={loading}
              required
              autoComplete="email"
            />
          </div>

          <div className="ff-field">
            <label className="ff-label" htmlFor="password">Password</label>
            <div className="ff-pass-wrap">
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                className="ff-input"
                placeholder="Masukkan password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                disabled={loading}
                required
                autoComplete="current-password"
              />
              <button
                type="button"
                className="ff-eye"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
              >
                {showPassword ? (
                  <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/>
                    <path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/>
                    <line x1="1" y1="1" x2="23" y2="23"/>
                  </svg>
                ) : (
                  <svg width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                    <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                    <circle cx="12" cy="12" r="3"/>
                  </svg>
                )}
              </button>
            </div>
            <a href="#" className="ff-forgot" onClick={e => e.preventDefault()}>Lupa password?</a>
          </div>

          {error && (
            <div className="ff-error">
              <span>⚠️</span> {error}
            </div>
          )}

          <button type="submit" className="ff-btn" disabled={loading}>
            {loading ? 'Memproses...' : 'MASUK'}
          </button>
        </form>

        <div className="ff-footer">© 2026 Fresh Factory. All Rights Reserved.</div>
      </div>
    </div>
  )
}
