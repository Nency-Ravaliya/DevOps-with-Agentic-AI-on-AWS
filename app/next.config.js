/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  env: {
    REDIS_URL: process.env.REDIS_URL || 'redis://redis:6379',
    APP_SECRET_KEY: process.env.APP_SECRET_KEY || 'dev-secret',
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
  },
}

module.exports = nextConfig
