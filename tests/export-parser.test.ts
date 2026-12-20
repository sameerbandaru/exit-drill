import { afterEach, expect, it, vi } from 'vitest'
import {
  EXPORT_LIMITS,
  ExportCancelledError,
  ExportParseSession,
  inspectExport,
  parseExport,
  type LocalFile,
} from '../src/export-inspector'

afterEach(() => {
  vi.unstubAllGlobals()
})

function collect(chunks: string[], options = {}) {
  const session = new ExportParseSession(options)
  for (const chunk of chunks) session.push(chunk)
  return session.finish()
}

it('parses NDJSON incrementally across chunk and line boundaries', () => {
  const line1 = JSON.stringify({ id: 1, subject: 'one', description: 'first', attachments: [] })
  const line2 = JSON.stringify({ id: 2, subject: 'two', description: 'second', attachments: [{ id: 10, file_name: 'a.txt', content_url: 'https://x/10' }] })
  const result = collect([line1.slice(0, 17), line1.slice(17) + '\n' + line2.slice(0, 25), line2.slice(25) + '\n'])
  expect(result.format).toBe('ndjson')
  expect(result.tickets.map(t => t.id)).toEqual([1, 2])
  expect(result.tickets[1]!.attachments[0]).toMatchObject({ attachmentId: '10', filename: 'a.txt' })
})

it('parses pretty-printed JSON ticket objects and arrays across chunks', () => {
  const pretty = JSON.stringify({ tickets: [{ id: 7, subject: 's', description: 'd', comments: [] }] }, null, 2)
  const result = collect([pretty.slice(0, 10), pretty.slice(10, 40), pretty.slice(40)])
  expect(result.format).toBe('json')
  expect(result.tickets.map(t => t.id)).toEqual([7])
  expect(result.omittedComments).toBe(0)

  const array = JSON.stringify([{ id: 8, subject: 'a', description: 'b', comments: [] }])
  expect(collect([array.slice(0, 5), array.slice(5)]).tickets.map(t => t.id)).toEqual([8])
})

it('supports wrapped ticket envelopes with comment attachments', () => {
  const line = JSON.stringify({
    ticket: { id: 4821, subject: 'Refund', description: 'Agreement attached' },
    comments: [{ attachments: [{ id: 9001, file_name: 'refund-agreement.txt', content_url: 'https://x/9001' }] }],
  })
  const result = parseExport(line)
  expect(result.tickets).toHaveLength(1)
  expect(result.tickets[0]!.attachments[0]).toMatchObject({ attachmentId: '9001', filename: 'refund-agreement.txt' })
})

it('cancels parsing without returning a partial result', () => {
  const session = new ExportParseSession()
  session.push('{"id":1,"subject":"a","description":"b","comments":[]}\n')
  session.cancel()
  expect(() => session.push('{"id":2}\n')).toThrow(ExportCancelledError)
  expect(() => session.finish()).toThrow(ExportCancelledError)
})

it('enforces byte, line, ticket and line-length bounds with clear errors', () => {
  expect(() => collect(['x'.repeat(20)], { maxBytes: 10 })).toThrow(/larger than 50 MB/)
  expect(() => collect(['{"id":1}\n{"id":2}\n'], { maxLines: 1 })).toThrow(/more than 1 lines/)
  expect(() => collect(['{"id":1}\n{"id":2}\n'], { maxTickets: 1 })).toThrow(/more than 1 tickets/)
  expect(() => collect(['{"id":1,"description":"' + 'a'.repeat(200) + '"}\n'], { maxLineLength: 100 })).toThrow(/line is too long/)
  expect(EXPORT_LIMITS.maxBytes).toBe(50_000_000)
})

it('keeps private sentinel data out of every network API', () => {
  const sentinel = 'SENTINEL-PRIVATE-7f3c9a'
  const fetchSpy = vi.fn(async () => { throw new Error('network disabled') })
  const beaconSpy = vi.fn(() => true)
  const wsSpy = vi.fn()
  vi.stubGlobal('fetch', fetchSpy)
  vi.stubGlobal('WebSocket', wsSpy)
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { sendBeacon: beaconSpy },
  })

  const exportText = JSON.stringify({
    tickets: [{
      id: 4821,
      subject: sentinel,
      description: 'Customer sentinel text ' + sentinel,
      comments: [{ attachments: [{ id: 9001, file_name: sentinel + '.txt', content_url: 'https://support.example/' + sentinel }] }],
    }],
  })
  const parsed = parseExport(exportText)
  const local: LocalFile[] = [{ name: '9001-' + sentinel + '.txt', size: 12, hash: 'a'.repeat(64) }]
  const report = inspectExport(parsed, local, { '9001': 'a'.repeat(64) })
  expect(report.tickets[0]!.refs[0]).toMatchObject({ status: 'matched', association: 'id' })
  expect(fetchSpy).not.toHaveBeenCalled()
  expect(beaconSpy).not.toHaveBeenCalled()
  expect(wsSpy).not.toHaveBeenCalled()
  expect(JSON.stringify(fetchSpy.mock.calls)).not.toContain(sentinel)
})
