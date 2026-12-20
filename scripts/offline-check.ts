// Local reproducible command for the fixed offline reader check.
// Builds an edge-case synthetic artifact, then runs the same Playwright script
// that the Daytona remote check uploads to a sandbox.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { OFFLINE_CHECK_SCRIPT } from '../convex/offlineCheckScript'
import { createFixture, formatUsd, inspect, secondAmount, sha256, type AttachmentId } from '../src/fixture'
import { buildReader } from '../src/reader'

const outDir = 'test-results'
mkdirSync(outDir, { recursive: true })

const runId = 'OFFLINE1'
const amountCents = 2500
const fixture: any = await createFixture(runId, amountCents)
const longFilename = 'договор-возврата-длинное-имя-для-проверки.txt'
const longFileText = 'LONG-FILE-MARKER: synthetic agreement for the offline edge fixture.\n'
const longFileBytes = new TextEncoder().encode(longFileText)
const longTicketText = ('LONG-TEXT-MARKER: synthetic conversation about a refund. ' + 'The customer repeated the request. '.repeat(80)).trim()

fixture.attachments.G = {
  id: 'G',
  filename: longFilename,
  source: null,
  local: longFileBytes,
  baseline: await sha256(longFileBytes),
}
fixture.tickets.push({
  id: 4829,
  subject: 'Long conversation with non-Latin filename',
  text: longTicketText,
  attachments: ['G'],
})

// A, B captured; D left altered; E absent; F present without baseline; G local.
const available: Partial<Record<AttachmentId, Uint8Array>> = {
  A: fixture.attachments.A.source!,
  B: fixture.attachments.B.source!,
  C: fixture.attachments.C.local!,
  D: fixture.attachments.D.local!,
  F: fixture.attachments.F.local!,
}
;(available as any).G = longFileBytes

const inspection = await inspect(fixture, available)
const reader = await buildReader(fixture, available, inspection)
const artifactPath = join(outDir, 'offline-edge.html')
const expectedPath = join(outDir, 'offline-expected.json')
const resultDir = join(outDir, 'offline-out')
writeFileSync(artifactPath, reader.html, 'utf8')

const amountA = formatUsd(amountCents)
const amountB = formatUsd(secondAmount(amountCents))
writeFileSync(expectedPath, JSON.stringify({
  digest: reader.digest,
  amounts: { '4821': amountA, '4822': amountB },
  tickets: {
    '4821': { filename: 'refund-agreement.txt', amount: amountA, otherAmount: amountB },
    '4822': { filename: 'refund-agreement.txt', amount: amountB, otherAmount: amountA },
  },
  missing: { ticketId: '4825', filename: 'statement-4825.txt' },
  altered: { ticketId: '4824', filename: 'receipt-4824.txt' },
  longText: { ticketId: '4829', filename: longFilename, contains: 'LONG-TEXT-MARKER', fileContains: 'LONG-FILE-MARKER' },
}, null, 2))

const scriptPath = join(outDir, 'offline-check.cjs')
writeFileSync(scriptPath, OFFLINE_CHECK_SCRIPT, 'utf8')

const run = spawnSync(process.execPath, [scriptPath, artifactPath, expectedPath, resultDir], {
  stdio: 'inherit',
  env: { ...process.env, PLAYWRIGHT_CHANNEL: process.env.PLAYWRIGHT_CHANNEL || 'chrome' },
})
process.exit(run.status ?? 1)
