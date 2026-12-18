import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { clearAuth, getUserData } from '../utils/auth'

function NavLink({ href, children, onClick, active }) {
  const router = useRouter()
  const isActive = typeof active === 'boolean' ? active : router.pathname === href
  return (
    <Link href={href} className={isActive ? 'active' : ''} onClick={onClick}>
      {children}
    </Link>
  )
}

function Sidebar({ onClose, variant }) {
  const router = useRouter()
  const menuItems = [
    {
      href: '/dashboard',
      label: 'Dashboard',
      icon: (
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m3.5 10 8.5-6.5 8.5 6.5" />
          <path d="M5.5 9v11h13V9" />
          <path d="M9.5 20v-6h5v6" />
        </svg>
      ),
    },
    { href: '/dashboard/qr-scanner', label: 'Session', icon: '▱' },
    { href: '/dashboard/send', label: 'Messages', icon: '➤' },
    { href: '/dashboard/api-docs', label: 'API Docs', icon: '{}' },
  ]

  return (
    <nav className="menu">
      {menuItems.map(({ href, label, icon }) => (
        <NavLink
          key={label}
          href={href}
          active={router.pathname === href}
          onClick={onClose}
        >
          <span className="nav-icon">{icon}</span>{label}
        </NavLink>
      ))}
    </nav>
  )
}

export default function Layout({ children, variant }) {
  const [mobileOpen, setMobileOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const userData = getUserData()
  const router = useRouter()

  const toggleSidebar = () => {
    if (window.innerWidth <= 980) {
      setMobileOpen(value => !value)
      return
    }
    setSidebarCollapsed(value => !value)
  }

  const handleLogout = () => {
    clearAuth()
    router.push('/login')
  }

  return (
    <div className={`app-shell${variant === 'timeline' ? ' timeline-shell' : ''}${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="brand">
          <img src="/logo.svg" alt="Fresh Factory" style={{ height: 40, width: 'auto' }} />
        </div>
        <Sidebar variant={variant} onClose={() => setMobileOpen(false)} />
        <div className="sidebar-footer">
          <div className="profile-avatar">M</div>
          <div className="profile-meta">
            <strong>{userData?.name || 'Mohamad Eko Prasetyo'}</strong>
            <span>{userData?.role_name || 'Super Admin'}</span>
          </div>
          <button type="button" onClick={handleLogout} aria-label="Logout">⇥</button>
        </div>
      </aside>
      <button
        type="button"
        className="sidebar-toggle"
        onClick={toggleSidebar}
        aria-label="Toggle sidebar"
        aria-expanded={mobileOpen || !sidebarCollapsed}
      >
        ☰
      </button>

      <div className="main">
        <header className="topbar">
          <div style={{ flex: 1 }} />
        </header>
        <main className="content">
          {children}
        </main>
      </div>
    </div>
  )
}
