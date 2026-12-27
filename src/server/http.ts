import http from 'node:http'
import { Worker } from 'node:worker_threads'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzip } from 'node:zlib'
import { promisify } from 'node:util'

const compress = promisify(gzip)
const headers = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'",
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
}

type Reply = { status: number; body: string }
export type Connection = { port: number; key: string; pid: number }
export function createService(root: string, home: string, demo: boolean, idleMinutes: number) {
  const assets = new Map<string, [string, Buffer]>()
  for (const [name, type] of [
    ['index.html', 'text/html'],
    ['app.js', 'text/javascript'],
    ['app.css', 'text/css'],
    ['icon.svg', 'image/svg+xml'],
  ]) {
    assets.set(name === 'index.html' ? '/' : '/' + name, [type, readFileSync(join(root, name))])
  }
  const key = randomBytes(32).toString('base64url')
  const worker = new Worker(join(root, 'worker.cjs'), { workerData: { home, demo } })
  let id = 0,
    workerFailed = false
  const pending = new Map<number, (reply: Reply) => void>()
  worker.on('message', (reply) => {
    pending.get(reply.id)?.(reply)
    pending.delete(reply.id)
  })
  worker.on('error', () => {
    workerFailed = true
  })
  worker.on('exit', () => {
    workerFailed = true
    for (const done of pending.values()) done({ status: 503, body: '{"error":"unavailable"}' })
    pending.clear()
  })
  let touched = Date.now(),
    port = 0
  const server = http.createServer(async (req, res) => {
    const send = async (status: number, data: string | Buffer, type = 'application/json') => {
      const compressed = data.length > 4096 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')
      const body = compressed ? await compress(data, { level: 3 }) : data
      if (res.destroyed) return
      res.writeHead(status, {
        ...headers,
        'Content-Type': type + '; charset=utf-8',
        ...(compressed ? { 'Content-Encoding': 'gzip' } : {}),
      })
      res.end(body)
    }
    try {
      const host = '127.0.0.1:' + port
      if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
        return await send(403, '{"error":"forbidden"}')
      const url = new URL(req.url || '/', 'http://' + host)
      if (url.host !== host) return await send(403, '{}')
      const asset = assets.get(url.pathname)
      if (asset && req.method === 'GET') return await send(200, asset[1], asset[0])
      const actual = Buffer.from(req.headers.authorization || '')
      const expected = Buffer.from('Bearer ' + key)
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
        return await send(401, '{"error":"unauthorized"}')
      touched = Date.now()
      if (url.pathname === '/api/stop' && req.method === 'POST') {
        await send(200, '{}')
        close()
        return
      }
      if (req.method !== 'GET') return await send(405, '{}')
      if (url.pathname === '/api/ping') return await send(200, '{"ok":true}')
      if (workerFailed || pending.size >= 128) return await send(503, '{"error":"unavailable"}')
      const reply = await new Promise<Reply>((done) => {
        pending.set(++id, done)
        worker.postMessage({ id, path: url.pathname, search: url.search })
      })
      await send(reply.status, reply.body)
    } catch {
      if (!res.headersSent) await send(500, '{"error":"readError"}')
    }
  })
  let timer: NodeJS.Timeout | undefined
  function close() {
    clearInterval(timer)
    server.close()
    server.closeIdleConnections()
    void worker.terminate()
  }
  async function listen(preferred: number, fallback: boolean): Promise<Connection> {
    const bind = (port: number) =>
      new Promise<void>((ok, fail) => {
        server.once('error', fail)
        server.listen(port, '127.0.0.1', () => {
          server.off('error', fail)
          ok()
        })
      })
    try {
      try {
        await bind(preferred)
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE' || !fallback) throw e
        await bind(0)
      }
      const addr = server.address()
      if (!addr || typeof addr === 'string') throw Error('No TCP listener')
      port = addr.port
      if (idleMinutes > 0)
        timer = setInterval(() => {
          if (Date.now() - touched > idleMinutes * 60000) close()
        }, 10000)
      return { port, key, pid: process.pid }
    } catch (e) {
      close()
      throw e
    }
  }
  return { listen, close, server }
}
