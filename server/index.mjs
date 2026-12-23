import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { handleApi } from './api.mjs'

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'dist')
const port = Number(process.env.PORT ?? 4180)
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.json': 'application/json',
}

createServer(async (req, res) => {
  const send = (status, type, body, cache) => {
    const zip = /json|text|svg/.test(type) && body.length > 1000 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')
    res.writeHead(status, {
      'content-type': type, 'cache-control': cache, 'x-content-type-options': 'nosniff', vary: 'accept-encoding',
      ...(zip && { 'content-encoding': 'gzip' }),
    })
    res.end(zip ? gzipSync(body) : body)
  }
  try {
    const url = new URL(req.url ?? '/', 'http://x')
    const api = await handleApi(url)
    if (api) return send(api[0], 'application/json', Buffer.from(JSON.stringify(api[1])), 'no-store')
    let file = normalize(join(root, decodeURIComponent(url.pathname)))
    if (!file.startsWith(root + sep) || !extname(file)) file = join(root, 'index.html')
    const body = await readFile(file)
    send(200, types[extname(file)] ?? 'application/octet-stream', body,
      url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  } catch (e) {
    send(e.code === 'ENOENT' ? 404 : 400, 'text/plain; charset=utf-8', Buffer.from('Nicht gefunden'), 'no-store')
  }
}).listen(port, () => console.log(`Aktien läuft auf http://localhost:${port}`))
