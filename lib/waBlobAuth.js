const fs = require('fs')
const path = require('path')
const { randomUUID } = require('crypto')

const AUTH_BLOB_PATH = 'wa-auth/baileys-auth.json'
const SOCKET_LOCK_PATH = 'wa-auth/socket.lock'
const AUTH_WRITE_LOCK_PATH = 'wa-auth/auth-write.lock'
const SOCKET_LEASE_TTL_MS = 90_000
const AUTH_WRITE_LOCK_TTL_MS = 30_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function isVercelRuntime() {
  return process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV)
}

function assertBlobConfigured() {
  const hasOIDC = process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN
  const hasReadWriteToken = process.env.BLOB_READ_WRITE_TOKEN
  if (!hasOIDC && !hasReadWriteToken) {
    throw new Error(
      'Vercel Blob belum terhubung. Hubungkan private Blob store ke project Vercel dan environment yang dipakai.'
    )
  }
}

let blobSdkPromise
async function getBlobSDK() {
  assertBlobConfigured()
  blobSdkPromise ||= import('@vercel/blob')
  return blobSdkPromise
}

async function readPrivateBlob(pathname) {
  const { get } = await getBlobSDK()
  let result
  try {
    result = await get(pathname, { access: 'private', useCache: false })
  } catch (error) {
    throw new Error(`Vercel Blob read failed for "${pathname}": ${error.message}`, {
      cause: error,
    })
  }
  if (!result) return null
  if (result.statusCode !== 200 || !result.stream) {
    throw new Error(`Tidak bisa membaca Vercel Blob: ${pathname}`)
  }
  return {
    text: await new Response(result.stream).text(),
    etag: result.blob.etag,
  }
}

async function putPrivateBlob(pathname, text, options = {}) {
  const { put } = await getBlobSDK()
  return put(pathname, text, {
    access: 'private',
    addRandomSuffix: false,
    contentType: 'application/json',
    ...options,
  })
}

function isPreconditionFailure(error, sdk) {
  return error instanceof sdk.BlobPreconditionFailedError
    || error?.name === 'BlobPreconditionFailedError'
}

async function acquireBlobLock(pathname, { waitMs, ttlMs, data = {} }) {
  const sdk = await getBlobSDK()
  const owner = randomUUID()
  const deadline = Date.now() + waitMs

  while (Date.now() <= deadline) {
    const record = { ...data, owner, expiresAt: Date.now() + ttlMs }
    try {
      const blob = await putPrivateBlob(pathname, JSON.stringify(record), {
        allowOverwrite: false,
      })
      return createLockHandle(pathname, record, blob.etag, sdk, ttlMs)
    } catch (createError) {
      const current = await readPrivateBlob(pathname)
      if (!current) throw createError

      let existing
      try {
        existing = JSON.parse(current.text)
      } catch (error) {
        throw new Error(`Lock Vercel Blob rusak (${pathname}): ${error.message}`)
      }

      if (existing.expiresAt > Date.now()) {
        if (Date.now() >= deadline) return null
        await sleep(200 + Math.floor(Math.random() * 150))
        continue
      }

      try {
        const blob = await putPrivateBlob(pathname, JSON.stringify(record), {
          allowOverwrite: true,
          ifMatch: current.etag,
        })
        return createLockHandle(pathname, record, blob.etag, sdk, ttlMs)
      } catch (error) {
        if (isPreconditionFailure(error, sdk)) continue
        throw error
      }
    }
  }

  return null
}

function createLockHandle(pathname, initialRecord, initialEtag, sdk, ttlMs) {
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
      const blob = await putPrivateBlob(pathname, JSON.stringify(nextRecord), {
        allowOverwrite: true,
        ifMatch: etag,
      })
      record = nextRecord
      etag = blob.etag
      return true
    } catch (error) {
      if (isPreconditionFailure(error, sdk)) {
        lost = true
        if (heartbeatTimer) clearInterval(heartbeatTimer)
        onLost?.(new Error(`Lock Vercel Blob diambil alih: ${pathname}`))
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
      const { del } = await getBlobSDK()
      try {
        await del(pathname, { ifMatch: etag })
      } catch (error) {
        if (!isPreconditionFailure(error, sdk)) throw error
      }
    },
  }
}

async function readSocketLease() {
  const blob = await readPrivateBlob(SOCKET_LOCK_PATH)
  if (!blob) return null
  const lease = JSON.parse(blob.text)
  return lease.expiresAt > Date.now() ? lease : null
}

async function revokeSocketLease() {
  const blob = await readPrivateBlob(SOCKET_LOCK_PATH)
  if (!blob) return
  const { del } = await getBlobSDK()
  try {
    await del(SOCKET_LOCK_PATH, { ifMatch: blob.etag })
  } catch (error) {
    const sdk = await getBlobSDK()
    if (!isPreconditionFailure(error, sdk)) throw error
  }
}

async function acquireSocketLease() {
  const lease = await acquireBlobLock(SOCKET_LOCK_PATH, {
    waitMs: 1200,
    ttlMs: SOCKET_LEASE_TTL_MS,
    data: { connected: false, qrDataUrl: null, lastError: null },
  })
  return lease
}

async function withAuthWriteLock(work) {
  const lock = await acquireBlobLock(AUTH_WRITE_LOCK_PATH, {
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
  const blob = await readPrivateBlob(AUTH_BLOB_PATH)
  if (!blob) return false

  const document = JSON.parse(blob.text)
  if (!document || document.version !== 1 || !document.files || typeof document.files !== 'object') {
    throw new Error('Format auth Baileys di Vercel Blob tidak valid.')
  }

  await fs.promises.mkdir(folder, { recursive: true })
  const names = await fs.promises.readdir(folder)
  await Promise.all(names
    .filter((name) => name.endsWith('.json'))
    .map((name) => fs.promises.unlink(path.join(folder, name))))

  for (const [name, contents] of Object.entries(document.files)) {
    if (path.basename(name) !== name || !name.endsWith('.json') || typeof contents !== 'string') {
      throw new Error('Nama file auth Baileys di Vercel Blob tidak valid.')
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
    const current = await readPrivateBlob(AUTH_BLOB_PATH)
    const options = current
      ? { allowOverwrite: true, ifMatch: current.etag }
      : { allowOverwrite: false }
    await putPrivateBlob(AUTH_BLOB_PATH, document, options)
  })
}

async function clearPersistentAuth() {
  const { del } = await getBlobSDK()
  await del(AUTH_BLOB_PATH)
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
