import { useMemo, useState } from 'react'
import Layout from '../../components/Layout'
import ProtectedRoute from '../../components/ProtectedRoute'

const projectsSeed = [
  { id: 1, title: 'OCC. LATE REASON INPUT SYSTEM & VALIDATION', status: 'plan', schedule: 'Mulai: 13 Des 2025', target: 'Target: 19 Des 2025', assignee: 'Muhammad Eko', note: 'Reason input analisa wh late not late' },
  { id: 2, title: 'IOC DASHBOARD', status: 'plan', schedule: 'Schedule so/occ', assignee: 'Muhammad Eko', note: 'Belum dikembangkan' },
  { id: 3, title: 'PEMINDAHAN REDASH TO OCC', status: 'develop', schedule: 'Mulai: 14 Des 2025', target: 'Target: 14 Des 2025', assignee: 'Muhammad Eko', note: 'Penjelasan singkat pekerjaan' },
  { id: 4, title: 'OCC DASHBOARD SO/OCC', status: 'develop', schedule: 'Mulai: 14 Des 2025', assignee: 'Muhammad Eko', note: 'Sedang dikerjakan' },
  { id: 5, title: 'Root Cause Analysis', status: 'review', schedule: 'Mulai: 17 Des 2025', target: 'Target: 18 Des 2025', assignee: 'Muhammad Eko', note: 'Menunggu persetujuan' },
  { id: 6, title: 'Capacity Record', status: 'review', schedule: 'Mulai: 18 Des 2025', assignee: 'Muhammad Eko', note: 'Mohammad Eko Prasetyo' },
  { id: 7, title: 'OPTIMASI REPORT INVENTORY', status: 'done', schedule: 'Mulai: 17 Des 2025', assignee: 'Muhammad Eko', note: 'Dikerjakan: muhammad.taufan@...' },
  { id: 8, title: 'FIXING INVENTORY REPORT', status: 'done', schedule: 'Mulai: 12 Des 2025', assignee: 'Muhammad Eko', note: 'Bisa filter data' },
]

const columns = [
  { id: 'plan', label: 'PLAN', icon: '▧', color: '#3b82f6', count: 4 },
  { id: 'develop', label: 'DEVELOP', icon: '</>', color: '#8b5cf6', count: 4 },
  { id: 'review', label: 'REVIEW', icon: '◉', color: '#f59e0b', count: 11 },
  { id: 'done', label: 'DONE', icon: '✓', color: '#10b981', count: 13 },
]

export default function Timeline() {
  const [projects, setProjects] = useState(projectsSeed)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('all')

  const filteredProjects = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return projects.filter(project => {
      const matchesStatus = status === 'all' || project.status === status
      const matchesQuery = !needle ||
        project.title.toLowerCase().includes(needle) ||
        project.assignee.toLowerCase().includes(needle) ||
        (project.note || '').toLowerCase().includes(needle)
      return matchesStatus && matchesQuery
    })
  }, [projects, query, status])

  const resetFilters = () => {
    setQuery('')
    setStatus('all')
  }

  const addProject = () => {
    setProjects(current => [
      ...current,
      {
        id: Date.now(),
        title: 'PROYEK BARU',
        status: 'plan',
        schedule: 'Mulai: belum ditentukan',
        target: 'Target: belum ditentukan',
        assignee: 'Belum ditentukan',
        note: 'Proyek baru',
      },
    ])
  }

  return (
    <ProtectedRoute>
      <Layout variant="timeline">
        <div className="timeline-page">
          <section className="timeline-header">
            <div className="timeline-heading">
              <div>
                <span className="workspace-label">WORKSPACE</span>
                <h1>Project Progress</h1>
                <p>Pantau proyek, PIC, lampiran, dan perubahan status dalam satu board.</p>
              </div>
            </div>
            <button type="button" className="new-project-button" onClick={addProject}>+ Proyek Baru</button>
          </section>

          <div className="timeline-alert">
            Urutan dan status proyek berhasil disimpan.
          </div>

          <section className="timeline-board">
            <div className="timeline-filter-panel">
              <div className="timeline-toolbar">
              <label className="timeline-search">
                <span>⌕</span>
                <input
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder="Cari judul, keterang, atau PIC"
                />
              </label>
              <label className="timeline-status-filter">
                <span>Status</span>
                <select value={status} onChange={event => setStatus(event.target.value)}>
                  <option value="all">Semua status</option>
                  {columns.map(column => (
                    <option key={column.id} value={column.id}>{column.label}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="timeline-reset" onClick={resetFilters}>↻ Reset</button>
              <span className="timeline-total">{filteredProjects.length} dari {projects.length} proyek</span>
              </div>
            </div>

            <p className="timeline-helper">Geser kartu untuk mengubah status. Perubahan disimpan otomatis.</p>

            <div className="timeline-summary">
              <div className="timeline-summary-card total-project-card">
                <span className="timeline-summary-icon" style={{ color: '#2563eb', background: '#dbeafe' }}>▣</span>
                <div>
                  <strong>Total Proyek</strong>
                  <b>32</b>
                  <small>Semua status</small>
                </div>
                <button type="button" aria-label="Reset semua proyek">↗</button>
              </div>
              {columns.map(column => (
                <div className="timeline-summary-card" key={column.id}>
                  <span className="timeline-summary-icon" style={{ color: column.color, background: `${column.color}18` }}>{column.icon}</span>
                  <div>
                    <strong>{column.label.charAt(0) + column.label.slice(1).toLowerCase()}</strong>
                    <b>{column.count}</b>
                    <small>{column.label === 'PLAN' ? 'Belum dikembangkan' : column.label === 'DONE' ? 'Proyek selesai' : column.label === 'REVIEW' ? 'Menunggu persetujuan' : 'Sedang dikerjakan'}</small>
                  </div>
                  <button type="button" aria-label={`Reset ${column.label}`}>↗</button>
                </div>
              ))}
            </div>

            <div className="timeline-columns">
              {columns.map(column => {
                const columnProjects = filteredProjects.filter(project => project.status === column.id)
                return (
                  <section className="timeline-column" key={column.id}>
                    <header>
                      <span className="timeline-column-name"><i style={{ background: column.color }} />{column.label}</span>
                      <b>{columnProjects.length}</b>
                    </header>
                    <div className="timeline-project-list">
                      {columnProjects.map(project => (
                        <article className="timeline-project-card" key={project.id}>
                          <h3>{project.title}</h3>
                          {project.schedule && <p>{project.schedule}</p>}
                          {project.target && <p>{project.target}</p>}
                          {project.note && <p className="timeline-project-note">{project.note}</p>}
                          <div className="timeline-assignee">
                            <span>Dikerjakan:</span>
                            <b>{project.assignee}</b>
                          </div>
                        </article>
                      ))}
                    </div>
                  </section>
                )
              })}
            </div>
          </section>
        </div>
      </Layout>
    </ProtectedRoute>
  )
}
