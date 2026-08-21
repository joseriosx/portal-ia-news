/**
 * next.config.js — Portal de Notícias IA
 * Configuração básica do Next.js 14+ App Router.
 */

const next = require('next')
const path = require('path')

const isDev = process.env.NODE_ENV !== 'production'
const config = {
  reactStrictMode: true,
  swcMinify: true,
  images: {
    domains: ['localhost', '127.0.0.1'],
    remotePatterns: [
      {
        protocol: 'http',
        hostname: 'localhost',
        port: '8000',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/api/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, max-age=0' },
        ],
      },
    ]
  },
}

module.exports = next(config)