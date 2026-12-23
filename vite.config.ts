import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
// @ts-expect-error reines JS-Modul, auch vom Produktionsserver genutzt
import { handleApi } from './server/api.mjs'

const api = (): Plugin => ({
  name: 'api',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      const r = await handleApi(new URL(req.url ?? '/', 'http://x'))
      if (!r) return next()
      res.writeHead(r[0], { 'content-type': 'application/json' })
      res.end(JSON.stringify(r[1]))
    })
  },
})

// Auf GitHub Pages liegt die App unter /aktien/
const base = process.env.BASE_PATH ?? '/'

export default defineConfig({
  base,
  plugins: [
    react(),
    api(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Aktien – Börsensimulator', short_name: 'Aktien', lang: 'de', id: base, start_url: base, scope: base,
        description: 'Handeln üben mit Spielgeld, echten Kursen und Zeitreisen in die Vergangenheit.',
        display: 'standalone', background_color: '#eef2f3', theme_color: '#eef2f3', categories: ['finance', 'education'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
        // Nur Historie wird offline vorgehalten, aktuelle Kurse nie.
        runtimeCaching: [{
          urlPattern: ({ url }) => url.pathname === '/api/chart' && url.searchParams.get('interval') === '1d',
          handler: 'NetworkFirst',
          options: { cacheName: 'historie', expiration: { maxEntries: 80, maxAgeSeconds: 30 * 86400 } },
        }],
      },
    }),
  ],
})
