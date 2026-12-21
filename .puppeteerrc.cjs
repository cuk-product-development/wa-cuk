module.exports = {
  skipDownload: process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV),
}
