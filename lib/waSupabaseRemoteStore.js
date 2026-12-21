const fs = require('fs')
const path = require('path')
const { createClient } = require('@supabase/supabase-js')

const DEFAULT_BUCKET = 'wa-wwebjs-auth'

function createSupabaseRemoteStore(dataPath) {
  const url = process.env.SUPABASE_URL
  const supabaseKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !supabaseKey) {
    throw new Error(
      'Supabase RemoteAuth belum dikonfigurasi. Atur SUPABASE_URL dan SUPABASE_SECRET_KEY.'
    )
  }

  const supabase = createClient(url, supabaseKey, {
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  })
  const bucket = supabase.storage.from(
    process.env.SUPABASE_WA_AUTH_BUCKET || DEFAULT_BUCKET
  )

  const throwStorageError = (action, session, error) => {
    throw new Error(
      `Supabase RemoteAuth ${action} gagal untuk "${session}": ${error.message}`,
      { cause: error }
    )
  }

  return {
    async sessionExists({ session }) {
      const { data, error } = await bucket.exists(`${session}.zip`)
      if (error) {
        if (error.code === 'NoSuchKey' || (error.status === 404 && !error.code)) {
          return false
        }
        throwStorageError('cek sesi', session, error)
      }
      return data
    },
    async save({ session }) {
      const file = path.join(dataPath, `${session}.zip`)
      const archive = await fs.promises.readFile(file)
      const { error } = await bucket.upload(`${session}.zip`, archive, {
        contentType: 'application/zip',
        upsert: true,
      })
      if (error) throwStorageError('simpan sesi', session, error)
    },
    async extract({ session, path: file }) {
      const { data, error } = await bucket.download(`${session}.zip`)
      if (error) throwStorageError('pulihkan sesi', session, error)
      await fs.promises.mkdir(path.dirname(file), { recursive: true })
      await fs.promises.writeFile(file, Buffer.from(await data.arrayBuffer()))
    },
    async delete({ session }) {
      const { error } = await bucket.remove([`${session}.zip`])
      if (error) throwStorageError('hapus sesi', session, error)
    },
  }
}

module.exports = { createSupabaseRemoteStore }
