import { expect, it } from 'vitest'
import {
  alterOneByte,
  applyCapture,
  createFixture,
  formatUsd,
  inspect,
  PRESET_AMOUNTS,
  secondAmount,
  sha256,
  type AttachmentId,
} from '../src/fixture'

const RUN = 'TESTRUN1'
const AMOUNT = 2500

// Expected answers live here, separate from the implementation.
const ALL_REPAIRS = { fetch: ['A', 'B'] as AttachmentId[], replace: ['D'] as AttachmentId[] }

it('builds eight tickets, seven references and six unique attachments', async () => {
  const f = await createFixture(RUN, AMOUNT)
  expect(f.tickets.map(t => t.id)).toEqual([4821, 4822, 4823, 4824, 4825, 4826, 4827, 4828])
  const refs = f.tickets.flatMap(t => t.attachments)
  expect(refs).toHaveLength(7)
  expect(new Set(refs).size).toBe(6)
  expect(f.attachments.A.filename).toBe(f.attachments.B.filename)
  expect(f.attachments.A.filename).toBe('refund-agreement.txt')
})

it('keeps the chosen amount out of ticket text and filenames, and gives B a different amount', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const chosen = formatUsd(AMOUNT)
  for (const t of f.tickets) {
    expect(t.text).not.toContain(chosen)
    expect(t.subject).not.toContain(chosen)
  }
  for (const a of Object.values(f.attachments)) expect(a.filename).not.toContain(chosen)
  const aText = new TextDecoder().decode(f.attachments.A.source!)
  const bText = new TextDecoder().decode(f.attachments.B.source!)
  expect(aText).toContain(chosen)
  expect(bText).not.toContain(chosen)
  expect(bText).toContain(formatUsd(secondAmount(AMOUNT)))
  expect(aText).toContain('EXD-' + RUN)
  expect(bText).toContain('EXD-' + RUN)
})

it('first offline pass: link only for A and B, C matches, D differs, E missing, F unverified', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const r = await inspect(f, applyCapture(f, { fetch: [], replace: [] }))
  expect(r.counts).toEqual({
    readableTickets: 8,
    attachmentReferences: 7,
    uniqueAttachments: 6,
    matched: 1,
    differs: 1,
    missing: 1,
    unverified: 1,
    linkOnly: 2,
  })
  const byTicket = Object.fromEntries(r.references.map(x => [x.ticketId, x]))
  expect(byTicket[4821]).toMatchObject({ status: 'link-only', kind: 'remote', opened: false })
  expect(byTicket[4822]).toMatchObject({ status: 'link-only', kind: 'remote', opened: false })
  expect(byTicket[4823]).toMatchObject({ status: 'matched', kind: 'local', opened: true })
  expect(byTicket[4824]).toMatchObject({ status: 'differs', kind: 'local', opened: true })
  expect(byTicket[4825]).toMatchObject({ status: 'missing', kind: 'remote', opened: false })
  expect(byTicket[4826]).toMatchObject({ status: 'unverified', kind: 'local', opened: true })
  expect(byTicket[4827]).toMatchObject({ status: 'link-only', kind: 'remote', opened: false })
  expect(r.references.some(x => x.ticketId === 4828)).toBe(false)
})

it('after capture with all repairs: four of six match, E missing, F unverified', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const r = await inspect(f, applyCapture(f, ALL_REPAIRS))
  expect(r.counts).toEqual({
    readableTickets: 8,
    attachmentReferences: 7,
    uniqueAttachments: 6,
    matched: 4,
    differs: 0,
    missing: 1,
    unverified: 1,
    linkOnly: 0,
  })
  const byTicket = Object.fromEntries(r.references.map(x => [x.ticketId, x]))
  expect(byTicket[4821]).toMatchObject({ status: 'matched', opened: true })
  expect(byTicket[4827]).toMatchObject({ status: 'matched', opened: true })
  expect(byTicket[4822]).toMatchObject({ status: 'matched', opened: true })
  expect(byTicket[4824]).toMatchObject({ status: 'matched', opened: true })
  expect(byTicket[4825]).toMatchObject({ status: 'missing', opened: false })
  expect(byTicket[4826]).toMatchObject({ status: 'unverified', opened: true })
})

it('A counts once and affects both #4821 and #4827', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const r = await inspect(f, applyCapture(f, ALL_REPAIRS))
  const aRefs = r.references.filter(x => x.attachmentId === 'A')
  expect(aRefs.map(x => x.ticketId)).toEqual([4821, 4827])
  expect(r.counts.uniqueAttachments).toBe(6)
})

it('leaving A behind affects both tickets at once while B stays correct', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const r = await inspect(f, applyCapture(f, { fetch: ['B'], replace: ['D'] }))
  const byTicket = Object.fromEntries(r.references.map(x => [x.ticketId, x]))
  expect(byTicket[4821]).toMatchObject({ status: 'link-only', opened: false })
  expect(byTicket[4827]).toMatchObject({ status: 'link-only', opened: false })
  expect(byTicket[4822]).toMatchObject({ status: 'matched', opened: true })
  expect(r.counts.matched).toBe(3)
  expect(r.counts.linkOnly).toBe(1)
})

it('altering a copy of A by one byte makes it differ and preserves the original', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const original = f.attachments.A.source!
  const copy = new TextEncoder().encode(alterOneByte(new TextDecoder().decode(original)))
  expect(await sha256(copy)).not.toBe(f.attachments.A.baseline)
  expect(await sha256(original)).toBe(f.attachments.A.baseline)

  const available = applyCapture(f, ALL_REPAIRS)
  const r = await inspect(f, { ...available, A: copy })
  const byTicket = Object.fromEntries(r.references.map(x => [x.ticketId, x]))
  expect(byTicket[4821]).toMatchObject({ status: 'differs', opened: true })
  expect(byTicket[4827]).toMatchObject({ status: 'differs', opened: true })
  expect(r.counts.matched).toBe(3)
  expect(r.counts.differs).toBe(1)
})

it('never treats absent bytes as zero missing files', async () => {
  const f = await createFixture(RUN, AMOUNT)
  const r = await inspect(f, {})
  // C, E and F have no bytes and no source; A, B and D still have a live source.
  expect(r.counts.missing).toBe(3)
  expect(r.counts.matched).toBe(0)
  expect(r.counts.unverified).toBe(0)
  expect(r.counts.linkOnly).toBe(3)
})

it('validates bounds and keeps the second amount in range', async () => {
  await expect(createFixture(RUN, 99)).rejects.toThrow()
  await expect(createFixture(RUN, 500_001)).rejects.toThrow()
  await expect(createFixture(RUN, 2500.5)).rejects.toThrow()
  expect(secondAmount(500_000)).toBe(490_000)
  expect(secondAmount(2500)).toBe(12_500)
  for (const preset of PRESET_AMOUNTS) expect(secondAmount(preset)).not.toBe(preset)
})

it('alterOneByte changes exactly one character', async () => {
  const text = 'Refund amount: $25.00'
  const altered = alterOneByte(text)
  expect(altered).toHaveLength(text.length)
  expect([...altered].filter((c, i) => c !== text[i])).toHaveLength(1)
})
