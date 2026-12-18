import { useState } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'
import { localApiUrl } from '../../utils/localApi'

export default function Send() {
  const [campaignName, setCampaignName] = useState('')
  const [message, setMessage] = useState('')
  const [phones, setPhones] = useState([''])
  const [response, setResponse] = useState(null)
  const [loading, setLoading] = useState(false)

  function addPhone() { setPhones([...phones, '']) }
  function removePhone(idx) { if (phones.length > 1) setPhones(phones.filter((_, i) => i !== idx)) }
  function updatePhone(idx, val) { const p = [...phones]; p[idx] = val; setPhones(p) }

  async function send(e) {
    e.preventDefault()
    const validPhones = phones.filter(p => p.trim())
    if (!campaignName || !message || !validPhones.length) {
      setResponse({ ok: false, error: 'Lengkapi campaign name, pesan, dan minimal 1 nomor' })
      return
    }
    setLoading(true)
    setResponse(null)
    try {
      const res = await fetch(localApiUrl('/api/campaigns'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: campaignName, message, target_numbers: validPhones.join(','), auto_send: true }),
      })
      const json = await res.json()
      setResponse({ ok: res.ok, status: res.status, body: json })
      if (res.ok) { setCampaignName(''); setMessage(''); setPhones(['']) }
    } catch (err) {
      setResponse({ ok: false, error: err.message })
    } finally {
      setLoading(false)
    }
  }

  const inp = { width: '100%', padding: 10, borderRadius: 8, border: '1px solid #eef2f7', background: 'transparent', color: 'var(--text)', fontSize: 14, boxSizing: 'border-box' }

  return (
    <ProtectedRoute>
      <Layout>
        <div className="send-page">
          <h2>Kirim Pesan</h2>
          <form onSubmit={send} className="card send-card">
          <div className="send-field">
            <label>Campaign Name</label>
            <input value={campaignName} onChange={e => setCampaignName(e.target.value)} placeholder="Nama campaign" style={inp} />
          </div>
          <div className="send-field">
            <label>Pesan</label>
            <textarea value={message} onChange={e => setMessage(e.target.value)} placeholder="Ketik pesan..." rows={5} style={{ ...inp, resize: 'vertical' }} />
          </div>
          <div className="send-field send-recipients">
            <div className="recipient-heading">
              <label>Nomor Tujuan</label>
              <button type="button" onClick={addPhone} className="cta">+ Tambah</button>
            </div>
            <div className="recipient-list">
              {phones.map((phone, idx) => (
                <div className="recipient-row" key={idx}>
                  <input value={phone} onChange={e => updatePhone(idx, e.target.value)} placeholder={`Nomor ${idx + 1} (628xxx)`} style={{ ...inp, flex: 1 }} />
                  {phones.length > 1 && (
                    <button type="button" className="remove-recipient" onClick={() => removePhone(idx)}>Hapus</button>
                  )}
                </div>
              ))}
            </div>
          </div>
          <button className="cta send-submit" type="submit" disabled={loading}>
            {loading ? 'Mengirim...' : 'Kirim'}
          </button>

          {response && (
            <div style={{ marginTop: 14, background: '#f8fafb', padding: 14, borderRadius: 8, border: '1px solid #eef2f7' }}>
              <div style={{ fontWeight: 700, color: response.error ? '#dc2626' : response.ok ? '#059669' : '#f97316' }}>
                {response.error ? 'Error' : response.ok ? '✅ Sukses' : '❌ Gagal'} {response.status ? `(${response.status})` : ''}
              </div>
              <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, margin: '8px 0 0', color: 'var(--text)' }}>
                {response.error ? response.error : JSON.stringify(response.body, null, 2)}
              </pre>
            </div>
          )}
          </form>
        </div>
      </Layout>
    </ProtectedRoute>
  )
}
