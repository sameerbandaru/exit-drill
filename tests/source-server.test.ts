import { afterAll, beforeAll, expect, it } from 'vitest'
import type { AddressInfo } from 'node:net'
import { createSourceServer } from '../server/http'
import { SourceStore } from '../server/source'

let server: ReturnType<typeof createSourceServer>
let base: string
let store: SourceStore

beforeAll(async () => {
  store = new SourceStore()
  server = createSourceServer(store)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  base = `http://127.0.0.1:${port}`
})

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

async function createRun(amountCents = 2500) {
  const res = await fetch(`${base}/api/runs`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ amountCents }),
  })
  expect(res.status).toBe(201)
  return (await res.json()) as { runId: string; token: string }
}

it('serves an attachment while active, with no-store headers', async () => {
  const { runId, token } = await createRun()
  const exp = await (await fetch(`${base}/api/runs/${runId}/export?token=${token}`)).json() as any
  const ref = exp.tickets.find((t: any) => t.id === 4821).attachments[0]
  expect(ref.url).toContain(`/api/runs/${runId}/attachments/A?token=${token}`)
  const res = await fetch(ref.url)
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toContain('no-store')
  const text = await res.text()
  expect(text).toContain('$25.00')
  expect(text).toContain('EXD-' + runId)
})

it('export contains references only, never attachment bytes', async () => {
  const { runId, token } = await createRun()
  const exp = await (await fetch(`${base}/api/runs/${runId}/export?token=${token}`)).json() as any
  const raw = JSON.stringify(exp)
  expect(raw).not.toContain('$25.00')
  expect(raw).not.toContain('REFUND AGREEMENT')
  expect(raw).not.toContain('Signed by')
})

it('cut access makes a fresh request fail with 410 and leaves the export unchanged', async () => {
  const { runId, token } = await createRun()
  const before = await (await fetch(`${base}/api/runs/${runId}/export?token=${token}`)).text()
  const cut = await fetch(`${base}/api/runs/${runId}/cut?token=${token}`, { method: 'POST' })
  expect(cut.status).toBe(200)
  const res = await fetch(`${base}/api/runs/${runId}/attachments/A?token=${token}`)
  expect(res.status).toBe(410)
  const after = await (await fetch(`${base}/api/runs/${runId}/export?token=${token}`)).text()
  expect(after).toBe(before)
})

it('rejects a bad token with 403', async () => {
  const { runId } = await createRun()
  const res = await fetch(`${base}/api/runs/${runId}/attachments/A?token=deadbeef`)
  expect(res.status).toBe(403)
})

it('reset creates a new run with separate credentials and the old link stays dead', async () => {
  const { runId, token } = await createRun(5000)
  await fetch(`${base}/api/runs/${runId}/cut?token=${token}`, { method: 'POST' })
  const resetRes = await fetch(`${base}/api/runs/${runId}/reset?token=${token}`, { method: 'POST' })
  expect(resetRes.status).toBe(201)
  const fresh = await resetRes.json() as { runId: string; token: string }
  expect(fresh.runId).not.toBe(runId)
  expect(fresh.token).not.toBe(token)
  // Old link stays dead.
  expect((await fetch(`${base}/api/runs/${runId}/attachments/A?token=${token}`)).status).toBe(410)
  // New link works and carries the same amount.
  const res = await fetch(`${base}/api/runs/${fresh.runId}/attachments/A?token=${fresh.token}`)
  expect(res.status).toBe(200)
  expect(await res.text()).toContain('$50.00')
})

it('a cut mid-capture leaves the remaining files unresolved', async () => {
  const { runId, token } = await createRun()
  const first = await fetch(`${base}/api/runs/${runId}/attachments/A?token=${token}`)
  expect(first.status).toBe(200)
  await fetch(`${base}/api/runs/${runId}/cut?token=${token}`, { method: 'POST' })
  const second = await fetch(`${base}/api/runs/${runId}/attachments/B?token=${token}`)
  expect(second.status).toBe(410)
  // The run's baseline is still known, so the captured A can still be checked.
  expect(await store.matchesBaseline(runId, 'A', new Uint8Array(await first.arrayBuffer()))).toBe(true)
})

it('two simultaneous runs do not affect each other', async () => {
  const [a, b] = await Promise.all([createRun(2500), createRun(9900)])
  await fetch(`${base}/api/runs/${a.runId}/cut?token=${a.token}`, { method: 'POST' })
  const bRes = await fetch(`${base}/api/runs/${b.runId}/attachments/A?token=${b.token}`)
  expect(bRes.status).toBe(200)
  expect(await bRes.text()).toContain('$99.00')
  expect((await fetch(`${base}/api/runs/${a.runId}/attachments/A?token=${a.token}`)).status).toBe(410)
})
