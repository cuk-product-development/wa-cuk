/**
 * Baileys WhatsApp service — singleton for a warm Node.js process.
 * Authentication keys are stored in .baileys_auth and must not be committed.
 */
const QRCode = require('qrcode')
const pino = require('pino')
const fs = require('fs')
const os = require('os')
const path = require('path')

const state = globalThis.__waBaileysServiceState || (globalThis.__waBaileysServiceState = {
  connected: false,
  useWAWeb: false,
  client: null,
  currentQR: null,
  qrDataUrl: null,
  initializing: false,
  enabled: true,
  stopping: false,
  reconnectTimer: null,
  lastError: null,
})

const isVercelFunction = process.cwd().startsWith('/var/task')
const authFolder = isVercelFunction
  ? path.join(os.tmpdir(), 'wa-cuk-baileys-auth')
  : path.join(process.cwd(), '.baileys_auth')

const ensureWAConnected = async (timeoutMs = 7000) => {
  if (state.connected && state.client) return true

  await initializeWA()
  const deadline = Date.now() + timeoutMs
  while (!state.connected && !state.currentQR && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 200))
  }

  return state.connected && Boolean(state.client)
}

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`)
}

const initializeWA = async () => {
  if (!state.enabled) {
    log('[WA] WhatsApp disabled')
    return false
  }
  if (state.connected || state.client || state.initializing) {
    return true
  }

  state.initializing = true
  state.stopping = false
  state.lastError = null
  log('[WA] Initializing Baileys...')

  try {
    const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } =
      await import('@whiskeysockets/baileys')
    const { state: authState, saveCreds } = await useMultiFileAuthState(authFolder)
    const socket = makeWASocket({
      auth: authState,
      logger: pino({ level: 'silent' }),
    })

    state.client = socket
    socket.ev.on('creds.update', saveCreds)
    socket.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
      if (qr) {
        state.currentQR = qr
        state.qrDataUrl = null
        QRCode.toDataURL(qr)
          .then((url) => { state.qrDataUrl = url })
          .catch((err) => {
            state.lastError = `QR generation failed: ${err.message}`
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
        log('[WA] Connected')
      }

      if (connection === 'close') {
        const error = lastDisconnect && lastDisconnect.error
        const statusCode = error && error.output && error.output.statusCode
        state.connected = false
        state.useWAWeb = false
        state.initializing = false
        state.currentQR = null
        state.qrDataUrl = null
        state.client = null
        state.lastError = error ? error.message : 'WhatsApp connection closed'
        log(`[WA] Connection closed: ${state.lastError}`)

        if (statusCode === DisconnectReason.loggedOut) {
          try {
            fs.rmSync(authFolder, { recursive: true, force: true })
          } catch (err) {
            state.lastError = `Could not clear logged-out session: ${err.message}`
            log(`[WA ERROR] ${state.lastError}`)
          }
        } else if (!state.stopping && !state.reconnectTimer) {
          const delay = statusCode === DisconnectReason.restartRequired ? 0 : 3000
          state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null
            initializeWA().catch((err) => {
              state.lastError = err.message
              log(`[WA ERROR] Reconnect failed: ${err.message}`)
            })
          }, delay)
        }
      }
    })

    state.initializing = false
    return true
  } catch (err) {
    state.initializing = false
    state.connected = false
    state.useWAWeb = false
    state.client = null
    state.lastError = err.message
    log(`[WA ERROR] Init failed: ${err.message}`)
    throw err
  }
}

const stopWA = async () => {
  state.stopping = true
  state.initializing = false
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer)
    state.reconnectTimer = null
  }

  let stopError = null
  if (state.client) {
    try {
      await state.client.logout()
    } catch (err) {
      stopError = err
      log(`[WA ERROR] Logout failed: ${err.message}`)
      try {
        state.client.end(err)
      } catch (endError) {
        log(`[WA ERROR] Socket cleanup failed: ${endError.message}`)
      }
    }
  }

  try {
    fs.rmSync(authFolder, { recursive: true, force: true })
  } catch (err) {
    stopError = stopError || err
    log(`[WA ERROR] Session cleanup failed: ${err.message}`)
  }

  state.client = null
  state.connected = false
  state.useWAWeb = false
  state.currentQR = null
  state.qrDataUrl = null
  state.lastError = stopError ? stopError.message : null
  log('[WA] Stopped')

  if (stopError) throw stopError
}

const disconnectWA = async () => {
  await stopWA()
  await new Promise((resolve) => setTimeout(resolve, 1500))
  state.stopping = false
  await initializeWA()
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
  } catch (err) {
    log(`[WA ERROR] Send to ${number}: ${err.message}`)
    return { success: false, error: err.message }
  }
}

const getWAStatus = () => ({
  connected: state.connected,
  status: state.connected ? 'Terhubung' : 'Tidak terhubung',
  mode: state.useWAWeb ? 'Baileys' : 'Not Connected',
  error: state.lastError,
})

const getQRDataUrl = () => state.qrDataUrl

module.exports = {
  initializeWA,
  stopWA,
  disconnectWA,
  ensureWAConnected,
  sendMessage,
  getWAStatus,
  getQRDataUrl,
}
