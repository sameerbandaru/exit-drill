import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { ExportParseSession, inspectExport, parseExport, type LocalFile, type PriorManifest } from '../src/export-inspector'

const fixtures = join(process.cwd(), 'tests', 'fixtures')
const read = (name: string) => readFileSync(join(fixtures, name), 'utf8')
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

function fixtureLocalFiles(): LocalFile[] {
  return ['9001-refund-agreement.txt', '9002-refund-agreement.txt', '9003-invoice-4823.txt'].map(name => {
    const bytes = readFileSync(join(fixtures, 'attachments', name))
    return { name, size: bytes.byteLength, hash: hash(bytes) }
  })
}

it('parses a Zendesk NDJSON ticket export with comment and top-level attachments', () => {
  const parsed = parseExport(read('zendesk-export.ndjson'))
  expect(parsed.format).toBe('ndjson')
  expect(parsed.tickets.map(t => t.id)).toEqual([4821, 4822, 4823, 4824, 4826])
  expect(parsed.malformedLines).toBe(0)
  expect(parsed.unknownRecords).toBe(0)
  expect(parsed.omittedComments).toBe(2)
  expect(parsed.tickets[0]!.attachments[0]).toMatchObject({
    attachmentId: '9001',
    filename: 'refund-agreement.txt',
    contentUrl: 'https://support.invalid/attachments/9001',
  })
  expect(parsed.tickets[2]!.attachments[0]).toMatchObject({ attachmentId: '9003', contentUrl: null })
})

it('associates fixture attachments by attachment ID and separates match, differs, missing and link-only', () => {
  const parsed = parseExport(read('zendesk-export.ndjson'))
  const manifest = JSON.parse(read('prior-manifest.json')) as PriorManifest
  const report = inspectExport(parsed, fixtureLocalFiles(), manifest)
  const refs = report.tickets.flatMap(t => t.refs)
  expect(refs.find(r => r.ticketId === 4821)).toMatchObject({ status: 'matched', association: 'id', localFile: '9001-refund-agreement.txt' })
  expect(refs.find(r => r.ticketId === 4822)).toMatchObject({ status: 'differs', association: 'id', localFile: '9002-refund-agreement.txt' })
  expect(refs.find(r => r.ticketId === 4823)).toMatchObject({ status: 'unverified', association: 'id' })
  expect(refs.find(r => r.ticketId === 4824)).toMatchObject({ status: 'link-only', association: 'none' })
  expect(refs.find(r => r.ticketId === 4826)).toMatchObject({ status: 'missing', association: 'none' })
  expect(report.counts).toMatchObject({ tickets: 5, references: 5, uniqueAttachments: 5, matched: 1, differs: 1, unverified: 1, missing: 1, linkOnly: 1 })
  expect(report.rescue.map(r => r.ticketId)).toEqual([4822, 4823, 4824, 4826])
})

it('parses the Zendesk JSON tickets object form and reports omitted comments', () => {
  const parsed = parseExport(read('zendesk-export.json'))
  expect(parsed.format).toBe('json')
  expect(parsed.tickets.map(t => t.id)).toEqual([4821, 4822])
  expect(parsed.omittedComments).toBe(1)
  expect(parsed.tickets[0]!.attachments[0]).toMatchObject({ attachmentId: '9001', filename: 'refund-agreement.txt' })
  expect(parsed.tickets[1]!.attachments[0]).toMatchObject({ attachmentId: '9003', contentUrl: null })
})

it('parses wrapped ticket envelopes with comment attachments', () => {
  const parsed = parseExport(read('zendesk-envelope.ndjson'))
  expect(parsed.tickets).toHaveLength(1)
  expect(parsed.tickets[0]).toMatchObject({ id: 4825, subject: 'Statement follow-up' })
  expect(parsed.tickets[0]!.attachments[0]).toMatchObject({ attachmentId: '9005', filename: 'statement-4825.txt' })
})

it('parses fixture NDJSON incrementally in small chunks', () => {
  const text = read('zendesk-export.ndjson')
  const session = new ExportParseSession()
  for (let i = 0; i < text.length; i += 37) session.push(text.slice(i, i + 37))
  const parsed = session.finish()
  expect(parsed.tickets.map(t => t.id)).toEqual([4821, 4822, 4823, 4824, 4826])
  expect(parsed.malformedLines).toBe(0)
})
