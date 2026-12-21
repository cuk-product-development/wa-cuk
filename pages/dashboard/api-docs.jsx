import { useState } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'

const endpoints = [
  {
    method: 'POST',
    path: '/api/auth/login',
    description: 'Autentikasi pengguna.',
    request: `{
  "email": "admin@example.com",
  "password": "password",
  "device_id": "external-system"
}`,
    response: `{
  "authenticated": true,
  "user_id": 1,
  "name": "Administrator",
  "role_id": 1
}`,
  },
  {
    method: 'GET',
    path: '/api/wa/init',
    description: 'Memulai koneksi WhatsApp jika belum berjalan.',
    request: null,
    response: `{
  "success": true,
  "wa_status": {
    "connected": false,
    "status": "Tidak terhubung"
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/wa/status',
    description: 'Melihat status koneksi WhatsApp.',
    request: null,
    response: `{
  "success": true,
  "wa_status": {
    "connected": true,
    "status": "Terhubung"
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/wa/qr',
    description: 'Mengambil QR code WhatsApp dalam format data URL.',
    request: null,
    response: `{
  "success": true,
  "qr": "data:image/png;base64,..."
}`,
  },
  {
    method: 'POST',
    path: '/api/wa/send',
    description: 'Mengirim satu pesan WhatsApp.',
    request: `{
  "phone_number": "6281234567890",
  "message": "Halo"
}`,
    response: `{
  "success": true,
  "messageId": "MESSAGE_ID"
}`,
  },
  {
    method: 'POST',
    path: '/api/wa/logout',
    description: 'Logout WhatsApp dan menghapus kredensial sesi tersimpan.',
    request: null,
    response: `{
  "success": true,
  "message": "WhatsApp disconnected"
}`,
  },
  {
    method: 'GET',
    path: '/api/campaigns',
    description: 'Mengambil daftar campaign dengan pencarian dan pagination.',
    request: null,
    response: `{
  "success": true,
  "data": [],
  "pagination": {
    "page": 1,
    "per_page": 10,
    "total": 0
  }
}`,
  },
  {
    method: 'POST',
    path: '/api/campaigns',
    description: 'Membuat campaign dan mengirim pesan WhatsApp.',
    request: `{
  "name": "Promo Desember",
  "message": "Halo, ini pesan promo terbaru.",
  "target_numbers": "6281234567890,6289876543210",
  "auto_send": true
}`,
    response: `{
  "success": true,
  "message": "Campaign dibuat dan dikirim",
  "data": {
    "total_recipients": 2,
    "total_sent": 2,
    "total_failed": 0
  }
}`,
  },
  {
    method: 'GET',
    path: '/api/campaigns/{id}',
    description: 'Mengambil detail campaign beserta statistik pengiriman.',
    request: null,
    response: `{
  "success": true,
  "data": {
    "campaign": {},
    "messages": [],
    "stats": []
  }
}`,
  },
  {
    method: 'POST',
    path: '/api/campaigns/{id}/send',
    description: 'Mengirim semua pesan yang ada pada campaign.',
    request: null,
    response: `{
  "success": true,
  "message": "Blast selesai",
  "total_sent": 2,
  "total_failed": 0
}`,
  },
  {
    method: 'DELETE',
    path: '/api/campaigns/{id}',
    description: 'Menghapus campaign beserta isinya.',
    request: null,
    response: `{
  "success": true,
  "message": "Campaign dihapus"
}`,
  },
]

export default function ApiDocs() {
  const [copied, setCopied] = useState('')

  const copyText = async (text, key) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      setTimeout(() => setCopied(''), 1500)
    } catch (_) {}
  }

  return (
    <ProtectedRoute>
      <Layout>
        <div className="api-docs-page">
          <section className="api-docs-header">
            <div>
              <h1>Dokumentasi API</h1>
              <p>Endpoint REST yang dapat digunakan oleh sistem atau aplikasi eksternal.</p>
            </div>
            <div className="api-base-url">
              <span>Base URL</span>
              <code>{typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3007'}</code>
            </div>
          </section>

          <div className="api-notice">
            <strong>Format request:</strong> gunakan header <code>Content-Type: application/json</code>.
            Semua endpoint mengembalikan JSON.
          </div>

          <section className="api-endpoint-list">
            {endpoints.map((endpoint, index) => (
              <article className="api-endpoint" key={endpoint.path + endpoint.method}>
                <div className="api-endpoint-title">
                  <span className={`api-method method-${endpoint.method.toLowerCase()}`}>{endpoint.method}</span>
                  <code>{endpoint.path}</code>
                  <button
                    type="button"
                    onClick={() => copyText(
                      `${typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3007'}${endpoint.path}`,
                      `path-${index}`
                    )}
                  >
                    {copied === `path-${index}` ? 'Tersalin' : 'Copy'}
                  </button>
                </div>
                <p>{endpoint.description}</p>

                {endpoint.request && (
                  <div className="api-code-block">
                    <div className="api-code-heading">
                      <strong>Request Body</strong>
                      <button type="button" onClick={() => copyText(endpoint.request, `request-${index}`)}>
                        {copied === `request-${index}` ? 'Tersalin' : 'Copy'}
                      </button>
                    </div>
                    <pre>{endpoint.request}</pre>
                  </div>
                )}

                <div className="api-code-block">
                  <div className="api-code-heading">
                    <strong>Contoh Response</strong>
                    <button type="button" onClick={() => copyText(endpoint.response, `response-${index}`)}>
                      {copied === `response-${index}` ? 'Tersalin' : 'Copy'}
                    </button>
                  </div>
                  <pre>{endpoint.response}</pre>
                </div>
              </article>
            ))}
          </section>
        </div>
      </Layout>
    </ProtectedRoute>
  )
}
