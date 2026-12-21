const fs = require('fs')
const { RemoteAuth } = require('whatsapp-web.js')

class SupabaseRemoteAuth extends RemoteAuth {
  async disconnect() {
    await this.destroy()
  }

  async logout() {
    await this.deleteRemoteSession()
    await this.destroy()
    if (await this.isValidPath(this.userDataDir)) {
      await fs.promises.rm(this.userDataDir, {
        recursive: true,
        force: true,
        maxRetries: this.rmMaxRetries,
      })
    }
  }

  async storeRemoteSession(options) {
    try {
      await super.storeRemoteSession(options)
    } catch (error) {
      this.client?.emit('remote_session_error', error)
    }
  }
}

module.exports = { SupabaseRemoteAuth }
