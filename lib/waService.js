/**
 * WhatsApp Web service — singleton, jalan di server side Next.js
 * State disimpan di module-level variable (persist selama proses hidup)
 */
const { Client, LocalAuth } = require('whatsapp-web.js')
const qrcode = require('qrcode-terminal')
const QRCode = require('qrcode')
const fs = require('fs')
const path = require('path')

const state = globalThis.__waServiceState || (globalThis.__waServiceState = {
  connected: false,
  useWAWeb: false,
  client: null,
  currentQR: null,
  qrDataUrl: null,
  initializing: false,
  enabled: process.env.ENABLE_WA_WEB !== 'false',
  lastError: null,
})

function log(msg) {
  const ts = new Date().toISOString()
  console.log(`[${ts}] ${msg}`)
}

const initializeWA = async () => {
  if (!state.enabled) {
    log('[WA] WhatsApp Web disabled (ENABLE_WA_WEB=false)')
    return true
  }
  if (state.connected && state.client) {
    log('[WA] WhatsApp already connected, skip reinitialize')
    return true
  }
  if (state.initializing) {
    log('[WA] Already initializing, skip')
    return true
  }
  if (state.client) {
    try { await state.client.destroy() } catch (err) {
      log(`[WA] Previous client cleanup: ${err.message}`)
    }
    state.client = null
  }

  state.initializing = true
  state.lastError = null
  log('[WA] Initializing WhatsApp Web...')

  return new Promise((resolve) => {
    try {
      const CHROME_PATH = process.env.CHROME_PATH ||
        (fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
          ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
          : fs.existsSync('C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe')
            ? 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'
            : null)

      if (!CHROME_PATH) {
        throw new Error('Google Chrome tidak ditemukan di Windows')
      }

      state.client = new Client({
        authStrategy: new LocalAuth(),
        puppeteer: {
          headless: true,
          executablePath: CHROME_PATH,
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-gpu'],
        },
      })

      state.client.on('qr', (qr) => {
        state.currentQR = qr
        qrcode.generate(qr, { small: true })
        log('[WA] QR Code generated')
        QRCode.toDataURL(qr)
          .then((url) => { state.qrDataUrl = url })
          .catch((err) => log(`[WA ERROR] QR toDataURL: ${err.message}`))
      })

      state.client.on('ready', () => {
        log('[WA] Connected!')
        state.connected = true
        state.useWAWeb = true
        state.initializing = false
        state.lastError = null
        resolve(true)
      })

      state.client.on('disconnected', () => {
        log('[WA] Disconnected')
        state.connected = false
        state.useWAWeb = false
        state.initializing = false
      })

      state.client.on('auth_failure', () => {
        log('[WA ERROR] Auth failure')
        state.lastError = 'Autentikasi WhatsApp gagal'
        state.connected = false
        state.useWAWeb = false
        state.initializing = false
      })

      state.client.initialize().catch((err) => {
        log(`[WA ERROR] Init failed: ${err.message}`)
        state.lastError = err.message
        state.useWAWeb = false
        state.connected = false
        state.initializing = false
        resolve(true)
      })

      setTimeout(() => {
        if (!state.connected) {
          log('[WA] Init timeout — API continues without WA')
          state.lastError = 'WhatsApp belum siap. Tunggu QR atau koneksi WhatsApp.'
          resolve(true)
        }
      }, 30000)
    } catch (err) {
      log(`[WA ERROR] Outer: ${err.message}`)
      state.enabled = false
      state.connected = false
      state.initializing = false
      state.lastError = err.message
      setTimeout(() => resolve(true), 1000)
    }
  })
}

const stopWA = async () => {
  state.initializing = false
  if (state.client) {
    try { await state.client.logout() } catch (_) {}
    try { await state.client.destroy() } catch (_) {}
  }
  // Hapus LocalAuth agar QR fresh
  try {
    const authFolder = path.join(process.cwd(), '.wwebjs_auth')
    if (fs.existsSync(authFolder))
      fs.rmSync(authFolder, { recursive: true, force: true })
  } catch (_) {}
  state.client = null
  state.connected = false
  state.useWAWeb = false
  state.currentQR = null
  state.qrDataUrl = null
  log('[WA] Stopped')
}

const disconnectWA = async () => {
  log('[WA] Disconnecting...')
  await stopWA()
  if (state.enabled) {
    log('[WA] Reinitializing for new QR...')
    await new Promise((r) => setTimeout(r, 1500))
    await initializeWA()
  }
}

const sendMessage = async (phoneNumber, message) => {
  if (!state.connected || !state.useWAWeb || !state.client) {
    return { success: false, error: 'WhatsApp belum terhubung. Scan QR code dulu.' }
  }
  let num = phoneNumber.replace(/\D/g, '')
  if (!num.startsWith('62')) num = '62' + num.slice(-10)
  try {
    await state.client.sendMessage(num + '@c.us', message)
    log(`[WA] Sent to ${num}`)
    return { success: true, messageId: Date.now() }
  } catch (err) {
    log(`[WA ERROR] Send to ${num}: ${err.message}`)
    return { success: false, error: err.message }
  }
}

const getWAStatus = () => ({
  connected: state.connected,
  status: state.connected ? 'Terhubung' : 'Tidak terhubung',
  mode: state.useWAWeb ? 'WhatsApp Web' : 'Not Connected',
  error: state.lastError,
})

const getCurrentQR = () => state.currentQR
const getQRDataUrl = () => state.qrDataUrl

module.exports = {
  initializeWA,
  stopWA,
  disconnectWA,
  sendMessage,
  getWAStatus,
  getCurrentQR,
  getQRDataUrl,
}
