/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: false,
  outputFileTracingIncludes: {
    '/api/[...path]': ['./node_modules/@sparticuz/chromium/bin/**'],
  },
}

module.exports = nextConfig
