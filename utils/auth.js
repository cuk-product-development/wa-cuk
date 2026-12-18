export function getCookie(name) {
  if (typeof document === 'undefined') return null
  const value = `; ${document.cookie}`
  const parts = value.split(`; ${name}=`)
  if (parts.length === 2) return parts.pop().split(';').shift()
  return null
}

/** True when the ff_auth cookie is present (set after successful login) */
export function isAuthenticated() {
  return getCookie('ff_auth') !== null
}

/** Full user object stored from auth-check response */
export function getUserData() {
  const raw = getCookie('ff_user')
  if (!raw) {
    // fallback: localStorage (set during login)
    try {
      const ls = localStorage.getItem('ff_session')
      if (ls) {
        const parsed = JSON.parse(ls)
        const user = parsed.user || parsed.data || parsed
        return {
          user_id: parsed.user_id,
          name: parsed.name,
          email: parsed.email,
          role: parsed.role,
          role_name: parsed.role_name,
          role_id: parsed.role_id,
          landing_page: parsed.landing_page,
          ...user,
        }
      }
    } catch (_) {}
    return null
  }
  try {
    return JSON.parse(decodeURIComponent(raw))
  } catch {
    return null
  }
}

/** Full session data including menu, pages, etc. */
export function getFullSession() {
  try {
    const ls = localStorage.getItem('ff_session')
    return ls ? JSON.parse(ls) : null
  } catch {
    return null
  }
}

export function clearAuth() {
  document.cookie = 'ff_auth=; path=/; max-age=0'
  document.cookie = 'ff_user=; path=/; max-age=0'
  // legacy cookie cleanup
  document.cookie = 'auth_token=; path=/; max-age=0'
  document.cookie = 'user_data=; path=/; max-age=0'
  try {
    localStorage.removeItem('ff_session')
    localStorage.removeItem('wa_blast_user_full_data')
  } catch (_) {}
}

/**
 * Call the server-side auth-check endpoint.
 * Useful for verifying the session is still valid.
 * Returns the full auth object or null.
 */
export async function checkAuth() {
  try {
    const res = await fetch('https://oc.octopoda.id/api/auth-check.php', {
      credentials: 'include',
    })
    if (!res.ok) return null
    const data = await res.json()
    return data.authenticated ? data : null
  } catch {
    return null
  }
}
