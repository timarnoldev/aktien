// Kurs-Proxy als Vercel-Function für die auf GitHub Pages gehostete App.
import { handleApi } from './api.mjs'

const ORIGIN = 'https://timarnoldev.github.io'

export default async function handler(req, res) {
  const url = new URL(req.url ?? '/', 'http://x')
  res.setHeader('access-control-allow-origin', ORIGIN)
  res.setHeader('x-content-type-options', 'nosniff')
  if (req.method !== 'GET') return res.writeHead(405).end()
  const [status, body] = (await handleApi(url)) ?? [404, { error: 'Unbekannt' }]
  const ttl = { '/api/quotes': 4, '/api/chart': 15, '/api/search': 3600 }[url.pathname] ?? 0
  // Gleiche Anfragen am Edge bündeln, der Browser selbst speichert nichts
  res.setHeader('cache-control', status === 200 ? `public, max-age=0, s-maxage=${ttl}` : 'no-store')
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}
