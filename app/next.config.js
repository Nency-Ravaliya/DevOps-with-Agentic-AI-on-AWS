/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  serverExternalPackages: ['ioredis'],
  experimental: {
    outputFileTracingIncludes: {
      '/**': [
        './node_modules/ioredis/**',
        './node_modules/@ioredis/**',
        './node_modules/cluster-key-slot/**',
        './node_modules/denque/**',
      ],
    },
  },
  env: {
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
  },
}

module.exports = nextConfig
