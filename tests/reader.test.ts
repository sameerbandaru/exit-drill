import { expect, it } from 'vitest'
import { applyCapture, createFixture, inspect, type AttachmentId } from '../src/fixture'
import { buildReader, buildReaderData, escapeJsonForScript } from '../src/reader'

const RUN = 'READER01'
const AMOUNT = 2500
const ALL: { fetch: AttachmentId[]; replace: AttachmentId[] } = { fetch: ['A', 'B'], replace: ['D'] }

it('produces a single self-contained HTML file with no remote references', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const available = applyCapture(f, ALL)
  const r = await buildReader(f, available, await inspect(f, available))
  expect(r.html.startsWith('<!DOCTYPE html>')).toBe(true)
  expect(r.filename).toBe('exit-drill-READER01.html')
  expect(r.digest).toMatch(/^[0-9a-f]{64}$/)
  // No external scripts, styles, images, fonts or fetch calls.
  expect(r.html).not.toMatch(/<script[^>]+src=/i)
  expect(r.html).not.toMatch(/<link[^>]+href=/i)
  expect(r.html).not.toMatch(/https?:\/\//i)
  expect(r.html).not.toMatch(/fetch\(|XMLHttpRequest|import\(/i)
})

it('embeds the case id and digest in the document', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const available = applyCapture(f, ALL)
  const r = await buildReader(f, available, await inspect(f, available))
  expect(r.html).toContain('Case READER01')
  expect(r.html).toContain('Digest ' + r.digest)
  expect(r.html).toContain('Synthetic workspace')
})

it('embeds data matching the answer key', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const available = applyCapture(f, ALL)
  const inspection = await inspect(f, available)
  const data = await buildReaderData(f, available, inspection)
  expect(data.counts).toEqual({
    readableTickets: 8,
    attachmentReferences: 7,
    uniqueAttachments: 6,
    matched: 4,
    differs: 0,
    missing: 1,
    unverified: 1,
    linkOnly: 0,
  })
  const a = data.files.find(x => x.id === 'A')!
  expect(a.status).toBe('matched')
  expect(a.text).toContain('$25.00')
  expect(a.sha256).toBe(f.attachments.A.baseline)
  const b = data.files.find(x => x.id === 'B')!
  expect(b.filename).toBe(a.filename)
  expect(b.text).not.toContain('$25.00')
  const e = data.files.find(x => x.id === 'E')!
  expect(e.status).toBe('missing')
  expect(e.text).toBeNull()
  expect(e.bytes).toBeNull()
})

it('escapes script-breaking characters in embedded JSON', () => {
  const json = JSON.stringify({ text: '</script><script>alert(1)</script>', amp: 'a&b', sep: '\u2028' })
  const escaped = escapeJsonForScript(json)
  expect(escaped).not.toContain('</script>')
  expect(escaped).not.toContain('<')
  expect(escaped).not.toContain('>')
  expect(escaped).not.toContain('&')
  expect(JSON.parse(escaped)).toEqual(JSON.parse(json))
})

it('keeps hostile ticket text inert', async () => {
  const f = await createFixture(RUN, AMOUNT)
  f.tickets[0]!.text = '<img src=x onerror=alert(1)> </script><script>alert(2)</script>'
  const available = applyCapture(f, ALL)
  const r = await buildReader(f, available, await inspect(f, available))
  // The raw payload must not contain an unescaped closing script tag or the img tag.
  expect(r.html).not.toContain('<img src=x')
  expect(r.html).not.toContain('</script><script>alert(2)')
})

it('is deterministic for the same fixture and availability', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const available = applyCapture(f, ALL)
  const a = await buildReader(f, available, await inspect(f, available))
  const b = await buildReader(f, available, await inspect(f, available))
  expect(a.digest).toBe(b.digest)
  expect(a.html).toBe(b.html)
})
