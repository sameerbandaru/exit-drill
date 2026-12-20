import { expect, it } from 'vitest'
import { inspectExport, parseExport, type LocalFile } from '../src/export-inspector'

const ndjson = [
  JSON.stringify({ id: 4821, subject: 'Refund', description: 'Agreement attached', attachments: [{ id: 9001, file_name: 'refund-agreement.txt', content_url: 'https://x/9001' }] }),
  JSON.stringify({ id: 4822, subject: 'Refund 2', description: 'Different', attachments: [{ id: 9002, file_name: 'refund-agreement.txt', content_url: 'https://x/9002' }] }),
  JSON.stringify({ id: 4823, subject: 'Invoice', description: 'Invoice', attachments: [{ id: 9003, file_name: 'invoice.txt', content_url: null }] }),
].join('\n')

const file = (name: string, hash: string): LocalFile => ({ name, size: 10, hash })

it('parses NDJSON and counts malformed lines and unknown records', () => {
  const input = ndjson + '\nnot json\n' + JSON.stringify({ nope: true })
  const r = parseExport(input)
  expect(r.format).toBe('ndjson')
  expect(r.tickets.map(t => t.id)).toEqual([4821, 4822, 4823])
  expect(r.malformedLines).toBe(1)
  expect(r.unknownRecords).toBe(1)
})

it('parses the JSON object form and flags omitted comments', () => {
  const r = parseExport(JSON.stringify({ tickets: [{ id: 1, subject: 's', description: 'd', attachments: [] }] }))
  expect(r.format).toBe('json')
  expect(r.tickets).toHaveLength(1)
  expect(r.omittedComments).toBe(1)
})

it('associates by attachment ID, never by filename alone', () => {
  const parsed = parseExport(ndjson)
  const files = [file('9001-refund-agreement.txt', 'aaa'), file('9002-refund-agreement.txt', 'bbb')]
  const report = inspectExport(parsed, files)
  const refs = report.tickets.flatMap(t => t.refs)
  expect(refs[0]).toMatchObject({ attachmentId: '9001', association: 'id', localFile: '9001-refund-agreement.txt' })
  expect(refs[1]).toMatchObject({ attachmentId: '9002', association: 'id', localFile: '9002-refund-agreement.txt' })
})

it('flags ambiguous filenames instead of joining by name', () => {
  const parsed = parseExport(ndjson)
  // No id-encoded local files; two references share a filename.
  const report = inspectExport(parsed, [file('refund-agreement.txt', 'aaa')])
  const refs = report.tickets.flatMap(t => t.refs)
  expect(refs[0]!.association).toBe('ambiguous')
  expect(refs[1]!.association).toBe('ambiguous')
  expect(report.counts.ambiguous).toBe(2)
})

it('separates availability from integrity with a prior manifest', () => {
  const parsed = parseExport(ndjson)
  const files = [file('9001-refund-agreement.txt', 'aaa'), file('9002-refund-agreement.txt', 'bbb')]
  const report = inspectExport(parsed, files, { '9001': 'aaa', '9002': 'zzz' })
  const refs = report.tickets.flatMap(t => t.refs)
  expect(refs[0]!.status).toBe('matched')
  expect(refs[1]!.status).toBe('differs')
  expect(refs[2]!.status).toBe('missing') // 9003 has no local file and no content_url
})

it('computes a baseline when no prior fingerprint exists, marked unverified', () => {
  const parsed = parseExport(ndjson)
  const report = inspectExport(parsed, [file('9001-refund-agreement.txt', 'aaa')])
  const ref = report.tickets[0]!.refs[0]!
  expect(ref.status).toBe('unverified')
  expect(ref.baselineSource).toBe('computed')
  expect(ref.baseline).toBe('aaa')
})

it('treats a remote reference with no local copy as link-only', () => {
  const parsed = parseExport(ndjson)
  const report = inspectExport(parsed, [])
  const refs = report.tickets.flatMap(t => t.refs)
  expect(refs[0]!.status).toBe('link-only')
  expect(refs[2]!.status).toBe('missing')
})

it('builds a rescue list of everything not matched', () => {
  const parsed = parseExport(ndjson)
  const report = inspectExport(parsed, [file('9001-refund-agreement.txt', 'aaa')], { '9001': 'aaa' })
  expect(report.rescue.map(r => r.filename)).toEqual(['refund-agreement.txt', 'invoice.txt'])
})

it('reports an empty export as an error rather than zero missing', () => {
  const r = parseExport('   ')
  expect(r.errors.length).toBeGreaterThan(0)
  expect(r.tickets).toHaveLength(0)
})
