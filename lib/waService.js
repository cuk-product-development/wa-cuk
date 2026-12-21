/**
 * WhatsApp Web.js service. Runtime state is process-local; on Vercel the
 * browser session is backed up to Supabase Storage and a DB lease limits
 * concurrent clients.
 */
const QRCode = require('qrcode')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('whatsapp-web.js')
const {
  acquireSocketLease,
  isVercelRuntime,
  readSocketLease,
  revokeSocketLease,
} = require('./waSupabaseAuth')
const { createSupabaseRemoteStore } = require('./waSupabaseRemoteStore')
const { SupabaseRemoteAuth } = require('./waSupabaseRemoteAuth')

const CLIENT_ID = 'wa-main'
const SESSION_NAME = `RemoteAuth-${CLIENT_ID}`
const BACKUP_SYNC_INTERVAL_MS = 60_000

const state = globalThis.__waWebJSServiceState || (globalThis.__waWebJSServiceState = {
  connected: false,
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
  remoteStore: null,
  lastError: null,
})

for (const [key, value] of Object.entries({
  initPromise: null,
  reconnectAttempt: 0,
  lease: null,
  remoteStore: null,
})) {
  if (typeof state[key] === 'undefined') state[key] = value
}

const isVercelFunction = isVercelRuntime()
const authFolder = isVercelFunction
  ? path.join(os.tmpdir(), 'wa-cuk-wwebjs-auth')
  : path.join(process.cwd(), '.wwebjs_auth')

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`)
}

async function getPuppeteerOptions() {
  if (!isVercelFunction) {
    const options = {
      headless: true,
      args: process.platform === 'win32'
        ? []
        : ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    }
    if (process.env.PUPPETEER_EXECUTABLE_PATH) {
      options.executablePath = process.env.PUPPETEER_EXECUTABLE_PATH
    }
    return options
  }

  const chromium = require('@sparticuz/chromium')
  return {
    args: chromium.args,
    defaultViewport: chromium.defaultViewport,
    executablePath: await chromium.executablePath(),
    headless: 'shell',
  }
}

async function updateLease(lease, changes) {
  if (!lease) return
  const updated = await lease.update(changes)
  if (!updated && lease.lost && state.client) {
    state.lastError = 'WhatsApp socket lease was lost; closing this browser.'
    await state.client.destroy()
  }
}

function scheduleReconnect() {
  if (state.stopping || state.reconnectTimer) return

  const delay = Math.min(30_000, 1_000 * (2 ** Math.min(state.reconnectAttempt++, 5)))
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
  state.lastError = null
  log('[WA] Initializing whatsapp-web.js...')

  const pending = (async () => {
    let lease = null
    let client = null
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
            if (state.client) {
              state.client.destroy().catch((destroyError) => {
                log(`[WA ERROR] Browser cleanup failed: ${destroyError.message}`)
              })
            }
          } else if (error) {
            log(`[WA ERROR] Socket lease renewal failed: ${error.message}`)
          }
        })
      }

      const remoteStore = createSupabaseRemoteStore(authFolder)
      state.remoteStore = remoteStore
      const authStrategy = new SupabaseRemoteAuth({
        store: remoteStore,
        clientId: CLIENT_ID,
        dataPath: authFolder,
        backupSyncIntervalMs: BACKUP_SYNC_INTERVAL_MS,
      })
      client = new Client({
        authStrategy,
        puppeteer: await getPuppeteerOptions(),
        authTimeoutMs: isVercelFunction ? 45_000 : 30_000,
      })
      state.client = client

      client.on('qr', (qr) => {
        state.currentQR = qr
        state.qrDataUrl = null
        QRCode.toDataURL(qr)
          .then(async (url) => {
            if (state.client !== client) return
            state.qrDataUrl = url
            try {
              await updateLease(lease, { qrDataUrl: url, connected: false, lastError: null })
            } catch (error) {
              state.lastError = `QR persistence failed: ${error.message}`
              log(`[WA ERROR] ${state.lastError}`)
            }
          })
          .catch((error) => {
            state.lastError = `QR encoding failed: ${error.message}`
            log(`[WA ERROR] ${state.lastError}`)
          })
        log('[WA] QR code generated')
      })

      client.on('authenticated', () => log('[WA] Browser authenticated'))
      client.on('remote_session_saved', () => log('[WA] Remote session saved'))
      client.on('remote_session_error', (error) => {
        state.lastError = `Remote session backup failed: ${error.message}`
        log(`[WA ERROR] ${state.lastError}`)
      })
      client.on('auth_failure', (message) => {
        state.lastError = `WhatsApp auth failed: ${message}`
        log(`[WA ERROR] ${state.lastError}`)
      })

      client.on('ready', () => {
        state.connected = true
        state.initializing = false
        state.currentQR = null
        state.qrDataUrl = null
        state.lastError = null
        state.reconnectAttempt = 0
        updateLease(lease, { connected: true, qrDataUrl: null, lastError: null })
          .catch((error) => log(`[WA ERROR] Socket status persistence failed: ${error.message}`))
        log('[WA] Connected')
      })

      client.on('disconnected', (reason) => {
        if (state.client !== client) return

        const loggedOut = reason === 'LOGOUT' || reason === 'UNPAIRED'
        const shouldReconnect = !loggedOut && !state.stopping
        state.connected = false
        state.initializing = false
        state.currentQR = null
        state.qrDataUrl = null
        state.client = null
        state.lastError = loggedOut ? null : String(reason || 'WhatsApp connection closed')
        if (state.lease === lease) state.lease = null
        log(`[WA] Connection closed: ${reason || 'unknown reason'}`)

        const cleanup = async () => {
          if (state.stopping) return
          if (reason === 'UNPAIRED') {
            await remoteStore.delete({ session: SESSION_NAME })
          }
          await releaseSocketLease(lease, {
            connected: false,
            qrDataUrl: null,
            lastError: state.lastError,
          })
        }

        cleanup()
          .then(() => {
            if (shouldReconnect) scheduleReconnect()
          })
          .catch((error) => {
            state.lastError = `Session cleanup failed: ${error.message}`
            log(`[WA ERROR] ${state.lastError}`)
            if (shouldReconnect) scheduleReconnect()
          })
      })

      await client.initialize()
      return true
    } catch (error) {
      state.connected = false
      state.initializing = false
      if (state.client === client) state.client = null
      state.lastError = error.message
      if (state.lease === lease) state.lease = null
      if (client) {
        try {
          await client.destroy()
        } catch (destroyError) {
          log(`[WA ERROR] Browser cleanup failed: ${destroyError.message}`)
        }
      }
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

  const client = state.client
  const lease = state.lease
  let stopError = null

  if (client) {
    try {
      await client.logout()
    } catch (error) {
      stopError = error
      log(`[WA ERROR] Logout failed: ${error.message}`)
      try {
        await client.destroy()
      } catch (destroyError) {
        log(`[WA ERROR] Browser cleanup failed: ${destroyError.message}`)
      }
    }
  }

  try {
    const remoteStore = state.remoteStore || createSupabaseRemoteStore(authFolder)
    await remoteStore.delete({ session: SESSION_NAME })
  } catch (error) {
    stopError = stopError || error
    log(`[WA ERROR] Remote session cleanup failed: ${error.message}`)
  }
  await fs.promises.rm(authFolder, { recursive: true, force: true })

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
  state.currentQR = null
  state.qrDataUrl = null
  state.lease = null
  state.remoteStore = null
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
    const result = await state.client.sendMessage(`${number}@c.us`, message)
    const messageId = result.id?._serialized || result.id?.id || Date.now()
    log(`[WA] Sent to ${number}`)
    return { success: true, messageId }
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
      mode: state.connected ? 'whatsapp-web.js' : 'Not Connected',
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
    mode: lease.connected ? 'whatsapp-web.js' : 'Menunggu',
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
