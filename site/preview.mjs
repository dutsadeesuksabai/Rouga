import { readFile, realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./dist/', import.meta.url))
const host = '127.0.0.1'
const port = Number(process.env.PORT ?? 4173)
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.xml': 'application/xml',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webp': 'image/webp',
}

// Resolve symlinks before serving files, including the custom error page.
async function load(path) {
  const file = await realpath(join(root, path))
  const local = relative(root, file)
  if (isAbsolute(local) || local.startsWith('..') || !(await stat(file)).isFile()) {
    throw new Error('Not a public file')
  }
  return readFile(file)
}

createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end()
    return
  }
  try {
    const url = new URL(req.url, 'http://127.0.0.1')
    const path = decodeURIComponent(url.pathname)
    if (!/^\/[a-z0-9_./-]*$/i.test(path) || path.startsWith('//') || path.includes('..')) {
      throw new Error('Invalid path')
    }
    const file = path.endsWith('/') ? path + 'index.html' : path
    const type = types[extname(file)]
    if (!type && !extname(file)) {
      await load(path + '/index.html')
      res.writeHead(308, { Location: path + '/' + url.search }).end()
      return
    }
    if (!type) throw new Error('Unsupported file type')
    const body = await load(file)
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length }).end(body)
  } catch {
    const body = await load('404.html').catch(() => 'Page not found')
    res.writeHead(404, { 'Content-Type': types['.html'] }).end(body)
  }
}).listen(port, host, () => console.log(`Previewing Rouga at http://${host}:${port}/`))
