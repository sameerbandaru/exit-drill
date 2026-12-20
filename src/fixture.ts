// Synthetic fixture for Exit Drill. Every run carries the same eight tickets;
// only the refund amount and the run reference change.

export const AMOUNT_BOUNDS = { minCents: 100, maxCents: 500_000 } as const
export const PRESET_AMOUNTS = [2500, 5000, 10000, 25000] as const

export type AttachmentId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F'

export type Attachment = {
  id: AttachmentId
  filename: string
  /** Bytes the demo source can serve, or null when it cannot. */
  source: Uint8Array | null
  /** Bytes that travelled with the export, or null when absent. */
  local: Uint8Array | null
  /** Expected SHA-256 from the demo manifest, or null when no baseline exists. */
  baseline: string | null
}

export type Ticket = {
  id: number
  subject: string
  text: string
  attachments: AttachmentId[]
}

export type Fixture = {
  runId: string
  amountCents: number
  tickets: Ticket[]
  attachments: Record<AttachmentId, Attachment>
}

export function formatUsd(cents: number): string {
  const sign = cents < 0 ? '-' : ''
  const abs = Math.abs(cents)
  const dollars = Math.floor(abs / 100)
  const rest = String(abs % 100).padStart(2, '0')
  return `${sign}$${String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}.${rest}`
}

/** B is a different agreement under the same filename, so its amount must differ. */
export function secondAmount(amountCents: number): number {
  const up = amountCents + 10_000
  return up <= AMOUNT_BOUNDS.maxCents ? up : amountCents - 10_000
}

/** Change exactly one ASCII digit. Used for the altered-copy experiments. */
export function alterOneByte(text: string): string {
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i]!
    if (ch >= '0' && ch <= '9') {
      const next = ch === '9' ? '0' : String(Number(ch) + 1)
      return text.slice(0, i) + next + text.slice(i + 1)
    }
  }
  throw new Error('No digit to alter.')
}

export async function sha256(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

export function newRunId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
}

const enc = new TextEncoder()

function agreementText(ticketId: number, runId: string, cents: number): string {
  return [
    `REFUND AGREEMENT | Ticket #${ticketId}`,
    'Synthetic record for Exit Drill',
    `Reference: EXD-${runId}`,
    `Refund amount: ${formatUsd(cents)}`,
    'Both parties agree to a full refund to the original payment method.',
    'Signed by: Alex Park (customer)',
    'Signed by: Sam Lee (support)',
    '',
  ].join('\n')
}

function invoiceText(ticketId: number, runId: string, cents: number): string {
  return [
    `INVOICE | Ticket #${ticketId}`,
    'Synthetic record for Exit Drill',
    `Reference: EXD-${runId}`,
    `Invoice total: ${formatUsd(cents)}`,
    '',
  ].join('\n')
}

function receiptText(ticketId: number, runId: string, cents: number): string {
  return [
    `RECEIPT | Ticket #${ticketId}`,
    'Synthetic record for Exit Drill',
    `Reference: EXD-${runId}`,
    `Amount paid: ${formatUsd(cents)}`,
    '',
  ].join('\n')
}

function statementText(ticketId: number, runId: string, cents: number): string {
  return [
    `STATEMENT | Ticket #${ticketId}`,
    'Synthetic record for Exit Drill',
    `Reference: EXD-${runId}`,
    `Balance due: ${formatUsd(cents)}`,
    '',
  ].join('\n')
}

function notesText(ticketId: number, runId: string): string {
  return [
    `NOTES | Ticket #${ticketId}`,
    'Synthetic record for Exit Drill',
    `Reference: EXD-${runId}`,
    'Internal note: no signed amount on file.',
    '',
  ].join('\n')
}

export async function createFixture(runId: string, amountCents: number): Promise<Fixture> {
  if (!Number.isInteger(amountCents) || amountCents < AMOUNT_BOUNDS.minCents || amountCents > AMOUNT_BOUNDS.maxCents) {
    throw new Error('Refund amount must be a whole number of cents within bounds.')
  }

  const aBytes = enc.encode(agreementText(4821, runId, amountCents))
  const bBytes = enc.encode(agreementText(4822, runId, secondAmount(amountCents)))
  const cBytes = enc.encode(invoiceText(4823, runId, 19900))
  const dBytes = enc.encode(receiptText(4824, runId, 4500))
  const dAltered = enc.encode(alterOneByte(receiptText(4824, runId, 4500)))
  const eBytes = enc.encode(statementText(4825, runId, 8800))
  const fBytes = enc.encode(notesText(4826, runId))

  const attachments: Record<AttachmentId, Attachment> = {
    A: { id: 'A', filename: 'refund-agreement.txt', source: aBytes, local: null, baseline: await sha256(aBytes) },
    B: { id: 'B', filename: 'refund-agreement.txt', source: bBytes, local: null, baseline: await sha256(bBytes) },
    C: { id: 'C', filename: 'invoice-4823.txt', source: null, local: cBytes, baseline: await sha256(cBytes) },
    D: { id: 'D', filename: 'receipt-4824.txt', source: dBytes, local: dAltered, baseline: await sha256(dBytes) },
    E: { id: 'E', filename: 'statement-4825.txt', source: null, local: null, baseline: await sha256(eBytes) },
    F: { id: 'F', filename: 'notes-4826.txt', source: null, local: fBytes, baseline: null },
  }

  const tickets: Ticket[] = [
    {
      id: 4821,
      subject: 'Refund dispute',
      text: 'Customer says we agreed to a refund after a duplicate charge. They are asking what amount we signed off on.',
      attachments: ['A'],
    },
    {
      id: 4822,
      subject: 'Refund request',
      text: 'Customer references a refund agreement for a different order. The file has the same name as the one on #4821.',
      attachments: ['B'],
    },
    {
      id: 4823,
      subject: 'Invoice question',
      text: 'Customer attached the invoice for the order.',
      attachments: ['C'],
    },
    {
      id: 4824,
      subject: 'Receipt question',
      text: 'Customer attached a receipt. The copy in the export differs from the source.',
      attachments: ['D'],
    },
    {
      id: 4825,
      subject: 'Statement question',
      text: 'Customer mentions a statement, but no copy is in the export and the source no longer serves it.',
      attachments: ['E'],
    },
    {
      id: 4826,
      subject: 'Account note',
      text: 'Internal note about the account. No signed amount on file.',
      attachments: ['F'],
    },
    {
      id: 4827,
      subject: 'Refund follow-up',
      text: 'Follow-up on the first refund request. Same agreement as #4821.',
      attachments: ['A'],
    },
    {
      id: 4828,
      subject: 'General question',
      text: 'General question about the account. No attachment.',
      attachments: [],
    },
  ]

  return { runId, amountCents, tickets, attachments }
}

export type Available = Partial<Record<AttachmentId, Uint8Array>>

export type CapturePlan = {
  /** Remote attachments to fetch where no local copy exists. */
  fetch: AttachmentId[]
  /** Local copies to replace explicitly with the source bytes. */
  replace: AttachmentId[]
}

export function applyCapture(fixture: Fixture, plan: CapturePlan): Available {
  const available: Available = {}
  for (const a of Object.values(fixture.attachments)) {
    if (a.local) available[a.id] = a.local
  }
  for (const id of plan.fetch) {
    if (available[id]) continue
    const a = fixture.attachments[id]
    if (a?.source) available[id] = a.source
  }
  for (const id of plan.replace) {
    const a = fixture.attachments[id]
    if (a?.source) available[id] = a.source
  }
  return available
}

export type RefStatus = 'link-only' | 'matched' | 'differs' | 'missing' | 'unverified'

export type ReferenceResult = {
  ticketId: number
  attachmentId: AttachmentId
  filename: string
  /** How the export references the file. */
  kind: 'local' | 'remote'
  /** Outcome of the offline check. */
  status: RefStatus
  /** Whether opening the reference succeeded during this pass. */
  opened: boolean
}

export type Inspection = {
  references: ReferenceResult[]
  counts: {
    readableTickets: number
    attachmentReferences: number
    uniqueAttachments: number
    matched: number
    differs: number
    missing: number
    unverified: number
    linkOnly: number
  }
}

export async function inspect(fixture: Fixture, available: Available): Promise<Inspection> {
  const status = new Map<AttachmentId, RefStatus>()
  for (const a of Object.values(fixture.attachments)) {
    const bytes = available[a.id]
    let s: RefStatus
    if (bytes == null) {
      s = a.source ? 'link-only' : 'missing'
    } else if (a.baseline == null) {
      s = 'unverified'
    } else {
      s = (await sha256(bytes)) === a.baseline ? 'matched' : 'differs'
    }
    status.set(a.id, s)
  }

  const references: ReferenceResult[] = []
  for (const ticket of fixture.tickets) {
    for (const id of ticket.attachments) {
      const a = fixture.attachments[id]
      const bytes = available[id]
      references.push({
        ticketId: ticket.id,
        attachmentId: id,
        filename: a.filename,
        kind: a.local ? 'local' : 'remote',
        status: status.get(id)!,
        opened: bytes != null,
      })
    }
  }

  const unique = new Set(references.map(r => r.attachmentId))
  const count = (s: RefStatus) => [...unique].filter(id => status.get(id) === s).length

  return {
    references,
    counts: {
      readableTickets: fixture.tickets.filter(t => t.text.trim().length > 0).length,
      attachmentReferences: references.length,
      uniqueAttachments: unique.size,
      matched: count('matched'),
      differs: count('differs'),
      missing: count('missing'),
      unverified: count('unverified'),
      linkOnly: count('link-only'),
    },
  }
}
