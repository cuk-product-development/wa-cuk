const { randomUUID } = require('crypto')

const STORAGE_TABLE = 'wa_session_storage'
const SOCKET_LOCK_PATH = 'wa-auth/socket.lock'
const SOCKET_LEASE_TTL_MS = 90_000
const MAX_FETCH_ATTEMPTS = 3

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function isVercelRuntime() {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)
}

function getSupabaseConfig() {
  const url = process.env.SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !supabaseKey) {
    throw new Error(
      'Supabase WA storage belum dikonfigurasi. Atur SUPABASE_URL dan SUPABASE_SECRET_KEY.'
    )
  }
  return { url, supabaseKey }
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
  const { supabaseKey } = getSupabaseConfig()
  const headers = {
    apikey: supabaseKey,
    Accept: 'application/json',
    Prefer: prefer,
  }
  if (!supabaseKey.startsWith('sb_secret_') && !supabaseKey.startsWith('sb_publishable_')) {
    headers.Authorization = `Bearer ${supabaseKey}`
  }
  if (body !== undefined) headers['Content-Type'] = 'application/json'

  let response
  for (let attempt = 0; attempt < MAX_FETCH_ATTEMPTS; attempt += 1) {
    try {
      response = await fetch(endpoint, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      break
    } catch (error) {
      if (attempt === MAX_FETCH_ATTEMPTS - 1) {
        const causeCode = error.cause && error.cause.code
        const detail = causeCode ? `${error.message} (${causeCode})` : error.message
        throw new Error(`Supabase WA storage network request failed: ${detail}`, {
          cause: error,
        })
      }
      await sleep(250 * (2 ** attempt))
    }
  }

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

module.exports = {
  acquireSocketLease,
  isVercelRuntime,
  readSocketLease,
  revokeSocketLease,
}
