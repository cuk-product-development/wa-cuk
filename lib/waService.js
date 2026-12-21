/**
 * Baileys WhatsApp service. Runtime state is process-local; on Vercel the
 * authentication files and socket lease are persisted in Supabase.
 */
const QRCode = require('qrcode')
const pino = require('pino')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  acquireSocketLease,
  clearPersistentAuth,
  isVercelRuntime,
  persistAuthDirectory,
  readSocketLease,
  revokeSocketLease,
  restoreAuthDirectory,
} = require('./waSupabaseAuth')

const state = globalThis.__waBaileysServiceState || (globalThis.__waBaileysServiceState = {
  connected: false,
  useWAWeb: false,
  client: null,
  currentQR: null,
  qrDataUrl: null,
  initializing: false,
  initPromise: null,
  enabled: true,
  stopping: false,
  reconnectTimer: null,
  reconnectAttempt: 0,
  lease: null,
  authWriteQueue: Promise.resolve(),
  authWritesEnabled: true,
  lastError: null,
  lastMessageAt: null,
})

for (const [key, value] of Object.entries({
  initPromise: null,
  reconnectAttempt: 0,
  lease: null,
  authWriteQueue: Promise.resolve(),
  authWritesEnabled: true,
  lastMessageAt: null,
})) {
  if (typeof state[key] === 'undefined') state[key] = value
}

const isVercelFunction = isVercelRuntime()
const authFolder = isVercelFunction
  ? path.join(os.tmpdir(), 'wa-cuk-baileys-auth')
  : path.join(process.cwd(), '.baileys_auth')

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`)
}

function enqueueAuthWrite(work) {
  if (!state.authWritesEnabled) return Promise.resolve(false)
  const pending = state.authWriteQueue.then(work)
  state.authWriteQueue = pending.catch((error) => {
    state.lastError = `Auth persistence failed: ${error.message}`
    log(`[WA ERROR] ${state.lastError}`)
  })
  return pending
}

async function updateLease(lease, changes) {
  if (!lease) return
  const updated = await lease.update(changes)
  if (!updated && lease.lost && state.client) {
    state.lastError = 'WhatsApp socket lease was lost; closing this socket.'
    state.client.end(new Error(state.lastError))
  }
}

function scheduleReconnect(DisconnectReason, statusCode) {
  if (state.stopping || state.reconnectTimer) return

  const attempt = state.reconnectAttempt++
  const delay = statusCode === DisconnectReason.restartRequired
    ? 0
    : Math.min(30_000, 1_000 * (2 ** Math.min(attempt, 5)))

  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null
    initializeWA().catch((error) => {
      state.lastError = error.message
      log(`[WA ERROR] Reconnect failed: ${error.message}`)
    })
  }, delay)
}

async function releaseSocketLease(lease, status) {
  if (!lease) return
  await updateLease(lease, status)
  await lease.release()
}

const initializeWA = async () => {
  if (!state.enabled) {
    log('[WA] WhatsApp disabled')
    return false
  }
  if (state.client) return true
  if (state.initPromise) return state.initPromise

  state.initializing = true
  state.stopping = false
  state.authWritesEnabled = true
  state.lastError = null
  log('[WA] Initializing Baileys...')

  const pending = (async () => {
    let lease = null
    try {
      if (isVercelFunction) {
        lease = await acquireSocketLease()
        if (!lease) {
          state.lastError = 'WhatsApp socket is active on another Vercel instance.'
          return false
        }
        state.lease = lease
        lease.startHeartbeat((error) => {
          if (lease.lost) {
            state.lastError = error ? error.message : 'WhatsApp socket lease was lost.'
            if (state.client) state.client.end(new Error(state.lastError))
          } else if (error) {
            log(`[WA ERROR] Socket lease renewal failed: ${error.message}`)
          }
        })
      }

      await fs.promises.mkdir(authFolder, { recursive: true })
      if (isVercelFunction) await restoreAuthDirectory(authFolder)

      const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } =
        await import('@whiskeysockets/baileys')
      const { state: authState, saveCreds } = await useMultiFileAuthState(authFolder)
      const originalKeySet = authState.keys.set.bind(authState.keys)

      authState.keys.set = (data) => {
        if (!state.authWritesEnabled) return Promise.resolve()
        return enqueueAuthWrite(async () => {
          await originalKeySet(data)
          if (isVercelFunction) await persistAuthDirectory(authFolder)
        })
      }

      if (isVercelFunction) await persistAuthDirectory(authFolder)

      const socket = makeWASocket({
        auth: authState,
        logger: pino({ level: 'silent' }),
      })
      state.client = socket

      socket.ev.on('creds.update', () => {
        if (!state.authWritesEnabled) return
        enqueueAuthWrite(async () => {
          await saveCreds()
          if (isVercelFunction) await persistAuthDirectory(authFolder)
        }).catch(() => {})
      })

      socket.ev.on('messages.upsert', ({ messages }) => {
        if (messages && messages.length) state.lastMessageAt = Date.now()
      })

      socket.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
        if (qr) {
          state.currentQR = qr
          state.qrDataUrl = null
          QRCode.toDataURL(qr)
            .then(async (url) => {
              if (state.client !== socket) return
              state.qrDataUrl = url
              await updateLease(lease, { qrDataUrl: url, connected: false, lastError: null })
            })
            .catch((error) => {
              state.lastError = `QR generation failed: ${error.message}`
              log(`[WA ERROR] ${state.lastError}`)
            })
          log('[WA] QR code generated')
        }

        if (connection === 'open') {
          state.connected = true
          state.useWAWeb = true
          state.initializing = false
          state.currentQR = null
          state.qrDataUrl = null
          state.lastError = null
          state.reconnectAttempt = 0
          updateLease(lease, { connected: true, qrDataUrl: null, lastError: null })
            .catch((error) => log(`[WA ERROR] Socket status persistence failed: ${error.message}`))
          log('[WA] Connected')
        }

        if (connection === 'close') {
          if (state.client !== socket) return

          state.authWritesEnabled = false
          const error = lastDisconnect && lastDisconnect.error
          const statusCode = error && error.output && error.output.statusCode
          const loggedOut = statusCode === DisconnectReason.loggedOut
          const shouldReconnect = !loggedOut && !state.stopping
          state.connected = false
          state.useWAWeb = false
          state.initializing = false
          state.currentQR = null
          state.qrDataUrl = null
          state.client = null
          state.lastError = error ? error.message : 'WhatsApp connection closed'
          if (state.lease === lease) state.lease = null
          log(`[WA] Connection closed: ${state.lastError}`)

          const cleanup = async () => {
            await state.authWriteQueue
            if (state.stopping) return
            if (loggedOut) {
              await fs.promises.rm(authFolder, { recursive: true, force: true })
              if (isVercelFunction) await clearPersistentAuth()
            }
            await releaseSocketLease(lease, {
              connected: false,
              qrDataUrl: null,
              lastError: state.lastError,
            })
          }

          cleanup()
            .then(() => {
              if (loggedOut) state.lastError = null
              else if (shouldReconnect) scheduleReconnect(DisconnectReason, statusCode)
            })
            .catch((cleanupError) => {
              state.lastError = `Session cleanup failed: ${cleanupError.message}`
              log(`[WA ERROR] ${state.lastError}`)
              if (shouldReconnect) scheduleReconnect(DisconnectReason, statusCode)
            })
        }
      })

      return true
    } catch (error) {
      state.connected = false
      state.useWAWeb = false
      state.client = null
      state.lastError = error.message
      if (state.lease === lease) state.lease = null
      if (lease) {
        try {
          await lease.release()
        } catch (releaseError) {
          log(`[WA ERROR] Socket lease cleanup failed: ${releaseError.message}`)
        }
      }
      log(`[WA ERROR] Init failed: ${error.message}`)
      throw error
    }
  })()

  state.initPromise = pending
  try {
    return await pending
  } finally {
    if (state.initPromise === pending) state.initPromise = null
    state.initializing = false
  }
}

const ensureWAConnected = async (timeoutMs = 7000) => {
  if (state.connected && state.client) return true

  const initialized = await initializeWA()
  if (!initialized && !state.client) return false
  const deadline = Date.now() + timeoutMs
  while (!state.connected && !state.currentQR && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  return state.connected && Boolean(state.client)
}

const stopWA = async () => {
  state.stopping = true
  state.authWritesEnabled = false
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer)
    state.reconnectTimer = null
  }

  if (state.initPromise) {
    try {
      await state.initPromise
    } catch (_) {
      // Initialization errors are reported by initializeWA and retained in state.
    }
  }

  const socket = state.client
  const lease = state.lease
  let stopError = null

  if (socket) {
    try {
      await socket.logout()
    } catch (error) {
      stopError = error
      log(`[WA ERROR] Logout failed: ${error.message}`)
      try {
        socket.end(error)
      } catch (endError) {
        log(`[WA ERROR] Socket cleanup failed: ${endError.message}`)
      }
    }
  }

  await state.authWriteQueue
  await fs.promises.rm(authFolder, { recursive: true, force: true })
  if (isVercelFunction) await clearPersistentAuth()

  if (lease) {
    try {
      await releaseSocketLease(lease, { connected: false, qrDataUrl: null, lastError: null })
    } catch (error) {
      stopError = stopError || error
      log(`[WA ERROR] Socket lease cleanup failed: ${error.message}`)
    }
  } else if (isVercelFunction) {
    try {
      await revokeSocketLease()
    } catch (error) {
      stopError = stopError || error
      log(`[WA ERROR] Remote socket lease cleanup failed: ${error.message}`)
    }
  }

  state.client = null
  state.connected = false
  state.useWAWeb = false
  state.currentQR = null
  state.qrDataUrl = null
  state.lease = null
  state.lastError = stopError ? stopError.message : null
  log('[WA] Stopped')

  if (stopError) throw stopError
}

const sendMessage = async (phoneNumber, message) => {
  if (!state.connected || !state.client) {
    return { success: false, error: 'WhatsApp belum terhubung. Scan QR code dulu.' }
  }

  let number = String(phoneNumber).replace(/\D/g, '')
  if (number.startsWith('0')) number = `62${number.slice(1)}`
  else if (!number.startsWith('62')) number = `62${number}`

  try {
    const result = await state.client.sendMessage(`${number}@s.whatsapp.net`, { text: message })
    log(`[WA] Sent to ${number}`)
    return { success: true, messageId: result.key.id || Date.now() }
  } catch (error) {
    log(`[WA ERROR] Send to ${number}: ${error.message}`)
    return { success: false, error: error.message }
  }
}

const getWAStatus = async () => {
  if (state.client || !isVercelFunction) {
    return {
      connected: state.connected,
      status: state.connected ? 'Terhubung' : 'Tidak terhubung',
      mode: state.useWAWeb ? 'Baileys' : 'Not Connected',
      error: state.lastError,
    }
  }

  let lease
  try {
    lease = await readSocketLease()
  } catch (error) {
    return {
      connected: false,
      status: 'Tidak terhubung',
      mode: 'Not Connected',
      error: error.message,
    }
  }
  if (!lease) {
    return {
      connected: false,
      status: 'Tidak terhubung',
      mode: 'Not Connected',
      error: state.lastError,
    }
  }

  return {
    connected: lease.connected === true,
    status: lease.connected ? 'Terhubung' : 'Tidak terhubung',
    mode: lease.connected ? 'Baileys' : 'Menunggu',
    error: lease.lastError || null,
  }
}

const getQRDataUrl = async () => {
  if (state.qrDataUrl) return state.qrDataUrl
  if (!isVercelFunction) return null
  const lease = await readSocketLease()
  return lease ? lease.qrDataUrl || null : null
}

module.exports = {
  initializeWA,
  stopWA,
  ensureWAConnected,
  sendMessage,
  getWAStatus,
  getQRDataUrl,
}
