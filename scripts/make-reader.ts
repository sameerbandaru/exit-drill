// Generates a portable reader artifact for a synthetic run.
// Usage: node scripts/make-reader.mjs [amountCents] [runId] [outDir]
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { applyCapture, createFixture, inspect, type AttachmentId } from '../src/fixture'
import { buildReader } from '../src/reader'

const amount = Number(process.argv[2] ?? 2500)
const runId = process.argv[3] ?? 'DEMO01'
const outDir = process.argv[4] ?? 'artifacts'

const fixture = await createFixture(runId, amount)
const plan: { fetch: AttachmentId[]; replace: AttachmentId[] } = { fetch: ['A', 'B'], replace: ['D'] }
const available = applyCapture(fixture, plan)
const inspection = await inspect(fixture, available)
const reader = await buildReader(fixture, available, inspection)

mkdirSync(outDir, { recursive: true })
const outPath = join(outDir, reader.filename)
writeFileSync(outPath, reader.html, 'utf8')

console.log(JSON.stringify({
  outPath,
  caseId: reader.caseId,
  digest: reader.digest,
  counts: inspection.counts,
}, null, 2))
