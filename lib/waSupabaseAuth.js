const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')

const STORAGE_TABLE = 'wa_session_storage'
const AUTH_STORAGE_PATH = 'wa-auth/baileys-auth.json'
const SOCKET_LOCK_PATH = 'wa-auth/socket.lock'
const AUTH_WRITE_LOCK_PATH = 'wa-auth/auth-write.lock'
const SOCKET_LEASE_TTL_MS = 90_000
const AUTH_WRITE_LOCK_TTL_MS = 30_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function isVercelRuntime() {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !serviceRoleKey) {
    throw new Error(
      'Supabase WA storage belum dikonfigurasi. Atur SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.'
    )
  }
  return { url, serviceRoleKey }
}

function storageURL(filters = {}) {
  const { url } = getSupabaseConfig()
  const endpoint = new URL(`/rest/v1/${STORAGE_TABLE}`, url)
  for (const [key, value] of Object.entries(filters)) {
    endpoint.searchParams.set(key, value)
  }
  return endpoint
}

async function requestStorage(method, endpoint, body, prefer = 'return=representation') {
  const { serviceRoleKey } = getSupabaseConfig()
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    Accept: 'application/json',
    Prefer: prefer,
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  const response = await fetch(endpoint, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const responseText = await response.text()
  let result = null
  if (responseText) {
    try {
      result = JSON.parse(responseText)
    } catch (error) {
      throw new Error(`Supabase WA storage returned invalid JSON: ${error.message}`, {
        cause: error,
      })
    }
  }

  if (!response.ok) {
    const detail = result && typeof result === 'object'
      ? result.message || result.details || result.hint || result.code
      : null
    throw new Error(
      `Supabase WA storage request failed (${response.status}): ${detail || response.statusText}`
    )
  }

  return Array.isArray(result) ? result : []
}

class StoragePreconditionFailedError extends Error {
  constructor() {
    super('Supabase WA storage record changed before the operation completed.')
    this.name = 'StoragePreconditionFailedError'
  }
}

function isPreconditionFailure(error) {
  return error instanceof StoragePreconditionFailedError
}

async function readStorageRecord(pathname) {
  let rows
  try {
    rows = await requestStorage(
      'GET',
      storageURL({
        pathname: `eq.${pathname}`,
        select: 'content,etag',
      }),
      undefined,
      'return=representation'
    )
  } catch (error) {
    throw new Error(`Supabase WA storage read failed for "${pathname}": ${error.message}`, {
      cause: error,
    })
  }

  if (rows.length === 0) return null
  return { text: rows[0].content, etag: rows[0].etag }
}

async function writeStorageRecord(pathname, text, options = {}) {
  const etag = randomUUID()

  if (options.ifMatch) {
    const rows = await requestStorage(
      'PATCH',
      storageURL({
        pathname: `eq.${pathname}`,
        etag: `eq.${options.ifMatch}`,
      }),
      { content: text, etag },
      'return=representation'
    )
    if (rows.length === 0) throw new StoragePreconditionFailedError()
    return { etag: rows[0].etag }
  }

  const endpoint = storageURL()
  const prefer = options.allowOverwrite === false
    ? 'return=representation'
    : 'resolution=merge-duplicates,return=representation'
  const rows = await requestStorage(
    'POST',
    endpoint,
    { pathname, content: text, etag },
    prefer
  )
  return { etag: rows[0].etag }
}

async function deleteStorageRecord(pathname, etag) {
  const filters = { pathname: `eq.${pathname}` }
  if (etag) filters.etag = `eq.${etag}`
  const rows = await requestStorage(
    'DELETE',
    storageURL(filters),
    undefined,
    'return=representation'
  )
  if (etag && rows.length === 0) throw new StoragePreconditionFailedError()
}

async function acquireStorageLock(pathname, { waitMs, ttlMs, data = {} }) {
  const owner = randomUUID()
  const deadline = Date.now() + waitMs

  while (Date.now() <= deadline) {
    const record = { ...data, owner, expiresAt: Date.now() + ttlMs }
    try {
      const written = await writeStorageRecord(pathname, JSON.stringify(record), {
        allowOverwrite: false,
      })
      return createLockHandle(pathname, record, written.etag, ttlMs)
    } catch (createError) {
      const current = await readStorageRecord(pathname)
      if (!current) throw createError

      let existing
      try {
        existing = JSON.parse(current.text)
      } catch (error) {
        throw new Error(`Lock Supabase rusak (${pathname}): ${error.message}`)
      }

      if (existing.expiresAt > Date.now()) {
        if (Date.now() >= deadline) return null
        await sleep(200 + Math.floor(Math.random() * 150))
        continue
      }

      try {
        const written = await writeStorageRecord(pathname, JSON.stringify(record), {
          allowOverwrite: true,
          ifMatch: current.etag,
        })
        return createLockHandle(pathname, record, written.etag, ttlMs)
      } catch (error) {
        if (isPreconditionFailure(error)) continue
        throw error
      }
    }
  }

  return null
}

function createLockHandle(pathname, initialRecord, initialEtag, ttlMs) {
  let record = initialRecord
  let etag = initialEtag
  let released = false
  let lost = false
  let heartbeatTimer = null
  let heartbeatInProgress = false
  let onLost = null
  let updateQueue = Promise.resolve()

  const writeUpdate = async (changes) => {
    if (released || lost) return false
    const nextRecord = {
      ...record,
      ...changes,
      owner: record.owner,
      expiresAt: Date.now() + ttlMs,
    }
    try {
      const written = await writeStorageRecord(pathname, JSON.stringify(nextRecord), {
        allowOverwrite: true,
        ifMatch: etag,
      })
      record = nextRecord
      etag = written.etag
      return true
    } catch (error) {
      if (isPreconditionFailure(error)) {
        lost = true
        if (heartbeatTimer) clearInterval(heartbeatTimer)
        onLost?.(new Error(`Lock Supabase diambil alih: ${pathname}`))
        return false
      }
      throw error
    }
  }

  const update = (changes = {}) => {
    const pending = updateQueue.then(() => writeUpdate(changes))
    updateQueue = pending.catch(() => {})
    return pending
  }

  return {
    owner: record.owner,
    get record() {
      return record
    },
    get lost() {
      return lost
    },
    update,
    startHeartbeat(callback) {
      onLost = callback
      heartbeatTimer = setInterval(async () => {
        if (heartbeatInProgress || released || lost) return
        heartbeatInProgress = true
        try {
          await update()
        } catch (error) {
          callback?.(error)
        } finally {
          heartbeatInProgress = false
        }
      }, Math.floor(ttlMs / 3))
    },
    async release() {
      if (released) return
      released = true
      if (heartbeatTimer) clearInterval(heartbeatTimer)
      await updateQueue
      if (lost) return
      try {
        await deleteStorageRecord(pathname, etag)
      } catch (error) {
        if (!isPreconditionFailure(error)) throw error
      }
    },
  }
}

async function readSocketLease() {
  const stored = await readStorageRecord(SOCKET_LOCK_PATH)
  if (!stored) return null
  const lease = JSON.parse(stored.text)
  return lease.expiresAt > Date.now() ? lease : null
}

async function revokeSocketLease() {
  const stored = await readStorageRecord(SOCKET_LOCK_PATH)
  if (!stored) return
  try {
    await deleteStorageRecord(SOCKET_LOCK_PATH, stored.etag)
  } catch (error) {
    if (!isPreconditionFailure(error)) throw error
  }
}

async function acquireSocketLease() {
  return acquireStorageLock(SOCKET_LOCK_PATH, {
    waitMs: 1200,
    ttlMs: SOCKET_LEASE_TTL_MS,
    data: { connected: false, qrDataUrl: null, lastError: null },
  })
}

async function withAuthWriteLock(work) {
  const lock = await acquireStorageLock(AUTH_WRITE_LOCK_PATH, {
    waitMs: 10_000,
    ttlMs: AUTH_WRITE_LOCK_TTL_MS,
  })
  if (!lock) throw new Error('Auth storage sedang dipakai proses lain; coba lagi.')
  lock.startHeartbeat((error) => {
    if (error) console.error('[WA] Auth write lock renewal failed:', error.message)
  })
  try {
    return await work()
  } finally {
    await lock.release()
  }
}

async function restoreAuthDirectory(folder) {
  const stored = await readStorageRecord(AUTH_STORAGE_PATH)
  if (!stored) return false

  const document = JSON.parse(stored.text)
  if (!document || document.version !== 1 || !document.files || typeof document.files !== 'object') {
    throw new Error('Format auth Baileys di Supabase tidak valid.')
  }

  await fs.promises.mkdir(folder, { recursive: true })
  const names = await fs.promises.readdir(folder)
  await Promise.all(names
    .filter((name) => name.endsWith('.json'))
    .map((name) => fs.promises.unlink(path.join(folder, name))))

  for (const [name, contents] of Object.entries(document.files)) {
    if (path.basename(name) !== name || !name.endsWith('.json') || typeof contents !== 'string') {
      throw new Error('Nama file auth Baileys di Supabase tidak valid.')
    }
    await fs.promises.writeFile(path.join(folder, name), contents, 'utf8')
  }

  return true
}

async function persistAuthDirectory(folder) {
  const names = await fs.promises.readdir(folder)
  const files = {}
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const filePath = path.join(folder, name)
    const stat = await fs.promises.stat(filePath)
    if (stat.isFile()) files[name] = await fs.promises.readFile(filePath, 'utf8')
  }

  const document = JSON.stringify({ version: 1, files })
  await withAuthWriteLock(async () => {
    const current = await readStorageRecord(AUTH_STORAGE_PATH)
    const options = current
      ? { allowOverwrite: true, ifMatch: current.etag }
      : { allowOverwrite: false }
    await writeStorageRecord(AUTH_STORAGE_PATH, document, options)
  })
}

async function clearPersistentAuth() {
  await deleteStorageRecord(AUTH_STORAGE_PATH)
}

module.exports = {
  acquireSocketLease,
  clearPersistentAuth,
  isVercelRuntime,
  persistAuthDirectory,
  readSocketLease,
  revokeSocketLease,
  restoreAuthDirectory,
}
