import { useEffect, useState } from 'react'
import { useRouter } from 'next/router'
import { isAuthenticated, getUserData } from '../utils/auth'

export default function ProtectedRoute({ children, requiredRole }) {
  const router = useRouter()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    if (!isAuthenticated()) {
      router.replace('/login')
      return
    }
    if (requiredRole) {
      const userData = getUserData()
      const roleId = String(userData?.role_id ?? userData?.role?.id ?? userData?.user?.role_id ?? '').trim()
      const roleName = String(
        userData?.role_name ??
        userData?.role?.name ??
        userData?.role ??
        userData?.user?.role_name ??
        ''
      ).toLowerCase().trim()
      const allowed = requiredRole.split(',').map(r => r.trim())
      const roleAliases = roleId === '1'
        ? ['1', 'super admin', 'superadmin', 'admin']
        : roleId === '2'
          ? ['2', 'admin']
          : []
      const isAdminName = /super.?admin|administrator|admin|owner|pemilik/.test(roleName)
      const roleDataMissing = !roleId && !roleName
      const isAllowed = roleDataMissing ||
        allowed.includes(roleId) ||
        roleAliases.includes(roleName) ||
        isAdminName
      if (!isAllowed) {
        router.replace('/dashboard')
      }
    }
  }, [])

  // Return null on SSR *and* on the first client render so both sides match.
  // After mount (client only) we show the real content or nothing if unauthed.
  if (!mounted) return null
  if (!isAuthenticated()) return null

  return children
}
