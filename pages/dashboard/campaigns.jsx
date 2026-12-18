import { useState, useEffect } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'
import { localApiUrl } from '../../utils/localApi'

export default function Campaigns() {
  const [campaigns, setCampaigns] = useState([])
  const [pagination, setPagination] = useState(null)
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState(10)
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState('desc')
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  useEffect(() => {
    setLoading(true)
    const url = new URL(localApiUrl('/api/campaigns'))
    url.searchParams.set('page', page)
    url.searchParams.set('per_page', perPage)
    url.searchParams.set('sort_by', sortBy)
    url.searchParams.set('sort_order', sortOrder)
    if (search) url.searchParams.set('search', search)
    fetch(url.toString())
      .then(r => r.json())
      .then(json => { setCampaigns(json.data || []); setPagination(json.pagination || null) })
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [page, perPage, search, sortBy, sortOrder])

  function handleSort(field) {
    if (sortBy === field) setSortOrder(o => o === 'asc' ? 'desc' : 'asc')
    else { setSortBy(field); setSortOrder('desc') }
    setPage(1)
  }

  async function handleDetail(id) {
    setDetailLoading(true)
    const res = await fetch(localApiUrl(`/api/campaigns/${id}`))
    const json = await res.json()
    setSelected(json.data || null)
    setDetailLoading(false)
  }

  async function handleDelete(id) {
    if (!confirm('Hapus campaign ini?')) return
    await fetch(localApiUrl(`/api/campaigns/${id}`), { method: 'DELETE' })
    setCampaigns(c => c.filter(x => String(x.id) !== String(id)))
  }

  const formatDate = (d) => { try { return new Date(d).toLocaleString('id-ID') } catch { return '-' } }
  const SortIcon = ({ field }) => sortBy !== field
    ? <span style={{ marginLeft: 4, opacity: 0.3 }}>↕</span>
    : <span style={{ marginLeft: 4, color: 'var(--accent)' }}>{sortOrder === 'asc' ? '↑' : '↓'}</span>

  const statusBadge = (status) => ({
    padding: '2px 8px', borderRadius: 4, fontSize: 12,
    background: status === 'completed' ? '#d1fae5' : status === 'sending' ? '#dbeafe' : '#fef3c7',
    color: status === 'completed' ? '#065f46' : status === 'sending' ? '#1e40af' : '#92400e',
  })

  const campaign = selected?.campaign

  return (
    <ProtectedRoute>
      <Layout>
        {/* Modal Detail */}
        {selected && (
          <>
            <div onClick={() => setSelected(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', zIndex: 998 }} />
            <div style={{ position: 'fixed', top: '50%', left: '50%', transform: 'translate(-50%,-50%)', background: 'var(--bg)', borderRadius: 12, border: '1px solid #eef2f7', width: '90%', maxWidth: 700, maxHeight: '85vh', overflow: 'auto', zIndex: 999, padding: 24 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
                <h3 style={{ margin: 0 }}>{campaign?.name}</h3>
                <button onClick={() => setSelected(null)} style={{ background: 'none', border: 'none', fontSize: 24, cursor: 'pointer', color: 'var(--muted)' }}>×</button>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20, marginBottom: 20 }}>
                <div>
                  <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 4 }}>Status</div>
                  <span style={statusBadge(campaign?.status)}>{campaign?.status}</span>
                  <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12, marginBottom: 4 }}>Created At</div>
                  <div style={{ fontSize: 13 }}>{formatDate(campaign?.created_at)}</div>
                  <div style={{ color: 'var(--muted)', fontSize: 12, marginTop: 12, marginBottom: 4 }}>Stats</div>
                  {(selected.stats || []).map((s, i) => (
                    <div key={i} style={{ fontSize: 13 }}>{s.status}: <strong>{s.count}</strong></div>
                  ))}
                </div>
                <div>
                  <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 4 }}>Recipients ({(campaign?.recipients || []).length})</div>
                  <div style={{ background: '#f9fbfc', border: '1px solid #eef2f7', borderRadius: 6, padding: 10, maxHeight: 200, overflow: 'auto' }}>
                    {(campaign?.recipients || []).map((p, i) => (
                      <div key={i} style={{ padding: '5px 0', fontSize: 13, borderBottom: '1px solid #eef2f7' }}>{p}</div>
                    ))}
                  </div>
                </div>
              </div>
              <div style={{ background: '#f9fbfc', border: '1px solid #eef2f7', borderRadius: 6, padding: 12 }}>
                <div style={{ color: 'var(--muted)', fontSize: 12, marginBottom: 6 }}>Pesan</div>
                <div style={{ fontSize: 13, whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>{campaign?.message}</div>
              </div>
            </div>
          </>
        )}

        <h3>Daftar Campaign</h3>
        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, gap: 12, flexWrap: 'wrap' }}>
            <div className="small">{pagination ? `Total: ${pagination.total}` : '...'}</div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <select value={perPage} onChange={e => { setPerPage(Number(e.target.value)); setPage(1) }} style={{ padding: 8, borderRadius: 8, border: '1px solid #eef2f7', background: 'transparent', fontSize: 13 }}>
                {[10, 20, 50, 100].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
              <input placeholder="Cari campaign..." value={search} onChange={e => { setSearch(e.target.value); setPage(1) }} style={{ padding: 8, borderRadius: 8, border: '1px solid #eef2f7', background: 'transparent', fontSize: 13, width: 200 }} />
            </div>
          </div>

          {loading ? (
            <div style={{ textAlign: 'center', padding: 30, color: 'var(--muted)' }}>Loading...</div>
          ) : campaigns.length === 0 ? (
            <div style={{ textAlign: 'center', padding: 30, color: 'var(--muted)' }}>Tidak ada campaign</div>
          ) : (
            <>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid #eef2f7', textAlign: 'left', opacity: 0.7 }}>
                    <th style={{ padding: 10 }}>NO</th>
                    <th style={{ padding: 10, cursor: 'pointer' }} onClick={() => handleSort('name')}>Nama <SortIcon field="name" /></th>
                    <th style={{ padding: 10, cursor: 'pointer' }} onClick={() => handleSort('status')}>Status <SortIcon field="status" /></th>
                    <th style={{ padding: 10, cursor: 'pointer' }} onClick={() => handleSort('created_at')}>Created <SortIcon field="created_at" /></th>
                    <th style={{ padding: 10 }}>Recipients</th>
                    <th style={{ padding: 10 }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c, idx) => (
                    <tr key={c.id} style={{ borderBottom: '1px solid #eef2f7' }}>
                      <td style={{ padding: 10 }}>{(page - 1) * perPage + idx + 1}</td>
                      <td style={{ padding: 10 }}>{c.name}</td>
                      <td style={{ padding: 10 }}><span style={statusBadge(c.status)}>{c.status}</span></td>
                      <td style={{ padding: 10, fontSize: 12 }}>{formatDate(c.created_at)}</td>
                      <td style={{ padding: 10, fontSize: 12 }}>{(c.recipients || []).length} nomor</td>
                      <td style={{ padding: 10, display: 'flex', gap: 6 }}>
                        <button onClick={() => handleDetail(c.id)} disabled={detailLoading} style={{ padding: '4px 10px', fontSize: 12, background: 'var(--accent)', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer' }}>Detail</button>
                        <button onClick={() => handleDelete(c.id)} style={{ padding: '4px 10px', fontSize: 12, background: '#ef4444', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer' }}>Hapus</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {pagination && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, fontSize: 12, color: 'var(--muted)', flexWrap: 'wrap', gap: 12 }}>
                  <div>Showing {pagination.from}–{pagination.to} of {pagination.total}</div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {pagination.links?.map((link, i) => {
                      const isActive = typeof link.page === 'number' && link.page === pagination.page
                      const disabled = !link.page || isActive
                      return (
                        <button key={i} onClick={() => !disabled && setPage(link.page)} disabled={disabled}
                          style={{ padding: '5px 9px', borderRadius: 4, border: '1px solid #eef2f7', background: isActive ? 'var(--accent)' : 'transparent', color: isActive ? 'white' : disabled ? 'var(--muted)' : 'var(--text)', cursor: disabled ? 'not-allowed' : 'pointer', fontSize: 12, fontWeight: isActive ? 600 : 400 }}>
                          {String(link.label).replace(/&[a-z]+;/g, '').replace('laquo', '«').replace('raquo', '»').replace('lsaquo', '‹').replace('rsaquo', '›')}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Layout>
    </ProtectedRoute>
  )
}
