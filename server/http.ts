// Minimal HTTP surface for the controlled demo source.
// Routes:
//   POST /api/runs                 { amountCents }  -> { runId, token }
//   GET  /api/runs/:runId/export   ?token=          -> ticket export (references only)
//   GET  /api/runs/:runId/attachments/:id ?token=   -> attachment bytes (no-store)
//   POST /api/runs/:runId/cut      ?token=          -> cut access
//   POST /api/runs/:runId/reset    ?token=          -> new run, same parameters

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { SourceStore } from './source'

function send(res: ServerResponse, status: number, headers: Record<string, string>, body: Uint8Array | string) {
  // The demo page is served from a different port during development.
  res.writeHead(status, { 'access-control-allow-origin': '*', ...headers })
  res.end(body)
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let raw = ''
    req.on('data', chunk => { raw += chunk; if (raw.length > 10_000) reject(new Error('Body too large')) })
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}) } catch { reject(new Error('Invalid JSON')) }
    })
    req.on('error', reject)
  })
}

export function createSourceServer(store = new SourceStore()) {
  return createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const token = url.searchParams.get('token')
    const parts = url.pathname.split('/').filter(Boolean)

    try {
      if (req.method === 'OPTIONS') {
        return send(res, 204, {
          'access-control-allow-methods': 'GET, POST, OPTIONS',
          'access-control-allow-headers': 'content-type',
        }, '')
      }

      if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'runs' && parts.length === 2) {
        const body = await readJson(req)
        const amount = Number(body.amountCents)
        if (!Number.isInteger(amount)) {
          return send(res, 400, { 'content-type': 'application/json' }, JSON.stringify({ error: 'amountCents must be an integer' }))
        }
        const run = await store.createRun(amount)
        return send(res, 201, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify({ runId: run.runId, token: run.token }))
      }

      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'runs' && parts[3] === 'export') {
        const runId = parts[2]!
        const run = store.get(runId)
        if (!run) return send(res, 404, { 'content-type': 'application/json' }, JSON.stringify({ error: 'No such run' }))
        if (token !== run.token) return send(res, 403, { 'content-type': 'application/json' }, JSON.stringify({ error: 'Bad token' }))
        const base = `http://${req.headers.host ?? url.host}`
        const exp = store.exportFor(runId, base)
        return send(res, 200, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify(exp))
      }

      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'runs' && parts[3] === 'manifest') {
        const run = store.get(parts[2]!)
        if (!run) return send(res, 404, { 'content-type': 'application/json' }, JSON.stringify({ error: 'No such run' }))
        if (token !== run.token) return send(res, 403, { 'content-type': 'application/json' }, JSON.stringify({ error: 'Bad token' }))
        return send(res, 200, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify(store.manifest(parts[2]!)))
      }

      if (req.method === 'GET' && parts[0] === 'api' && parts[1] === 'runs' && parts[3] === 'attachments' && parts[4]) {
        const r = store.attachment(parts[2]!, parts[4], token)
        return send(res, r.status, r.headers, r.body)
      }

      if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'runs' && parts[3] === 'cut') {
        const r = store.cut(parts[2]!, token)
        return send(res, r.status, r.headers, r.body)
      }

      if (req.method === 'POST' && parts[0] === 'api' && parts[1] === 'runs' && parts[3] === 'reset') {
        const run = await store.reset(parts[2]!, token)
        if (!run) return send(res, 404, { 'content-type': 'application/json' }, JSON.stringify({ error: 'No such run or bad token' }))
        return send(res, 201, { 'content-type': 'application/json', 'cache-control': 'no-store' }, JSON.stringify({ runId: run.runId, token: run.token }))
      }

      send(res, 404, { 'content-type': 'application/json' }, JSON.stringify({ error: 'Not found' }))
    } catch (err) {
      send(res, 400, { 'content-type': 'application/json' }, JSON.stringify({ error: err instanceof Error ? err.message : 'Bad request' }))
    }
  })
}

if (process.argv[1] && /http\.(ts|mjs|js)$/.test(process.argv[1])) {
  const port = Number(process.env.PORT ?? 8470)
  createSourceServer().listen(port, '127.0.0.1', () => {
    console.log(`Controlled source on http://127.0.0.1:${port}`)
  })
}
