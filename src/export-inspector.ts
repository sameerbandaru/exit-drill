// Private, on-device inspector for a Zendesk ticket export.
// Nothing here touches the network. It parses NDJSON or the documented JSON
// shapes, associates attachment references with local files by attachment ID
// (never by filename alone), and separates availability from integrity.

export type ExportAttachmentRef = {
  attachmentId: string | null
  filename: string
  contentUrl: string | null
  ticketId: number | null
  /** How the reference was associated with a local file. */
  association: 'id' | 'manifest' | 'ambiguous' | 'none'
}

export type ExportTicket = {
  id: number
  subject: string
  text: string
  attachments: ExportAttachmentRef[]
}

export type ParseResult = {
  tickets: ExportTicket[]
  malformedLines: number
  unknownRecords: number
  omittedComments: number
  format: 'ndjson' | 'json' | 'unknown'
  errors: string[]
}

export const EXPORT_LIMITS = {
  maxBytes: 50_000_000,
  maxLines: 250_000,
  maxTickets: 50_000,
  maxLineLength: 1_000_000,
} as const

export class ExportCancelledError extends Error {
  constructor() {
    super('Export inspection cancelled.')
    this.name = 'ExportCancelledError'
  }
}

type Json = Record<string, unknown>

function asString(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function attachmentRefs(raw: unknown, ticketId: number | null): ExportAttachmentRef[] {
  if (!Array.isArray(raw)) return []
  const out: ExportAttachmentRef[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const a = item as Json
    const id = a.id != null ? String(a.id) : null
    const filename = asString(a.file_name) ?? asString(a.filename) ?? ''
    const contentUrl = asString(a.content_url) ?? asString(a.url) ?? null
    out.push({ attachmentId: id, filename, contentUrl, ticketId, association: 'none' })
  }
  return out
}

function ticketFromObject(obj: Json, omitted: { count: number }): ExportTicket | null {
  // Some exports wrap the ticket and its comments in an envelope.
  const base = obj.ticket && typeof obj.ticket === 'object' ? obj.ticket as Json : obj
  const id = asNumber(base.id)
  if (id == null) return null
  const subject = asString(base.subject) ?? ''
  const text = asString(base.description) ?? asString(base.text) ?? ''
  const comments = base.comments !== undefined ? base.comments : obj.comments
  const attachments: ExportAttachmentRef[] = []
  // Top-level attachments array.
  attachments.push(...attachmentRefs(base.attachments, id))
  // Comments may carry their own attachments; if comments are omitted we say so.
  if (Array.isArray(comments)) {
    for (const c of comments) {
      if (c && typeof c === 'object') {
        const comment = c as Json
        attachments.push(...attachmentRefs(comment.attachments, id))
      }
    }
  } else if (comments === undefined) {
    omitted.count++
  }
  // Dedupe by attachment id (or filename when no id).
  const seen = new Set<string>()
  const unique = attachments.filter(a => {
    const key = a.attachmentId ?? 'name:' + a.filename
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
  return { id, subject, text, attachments: unique }
}

export type ExportParserOptions = {
  maxBytes?: number
  maxLines?: number
  maxTickets?: number
  maxLineLength?: number
}

/**
 * Incremental export parser. Feed decoded text chunks with push(), then call
 * finish(). NDJSON lines are processed as they arrive; the supported JSON
 * object/array forms are bounded and parsed at finish(). Call cancel() to stop.
 */
export class ExportParseSession {
  private readonly maxBytes: number
  private readonly maxLines: number
  private readonly maxTickets: number
  private readonly maxLineLength: number
  private bytes = 0
  private lines = 0
  private mode: 'detect' | 'json' | 'ndjson' = 'detect'
  private buffer = ''
  private partial = ''
  private cancelled = false
  private result: ParseResult = {
    tickets: [], malformedLines: 0, unknownRecords: 0, omittedComments: 0,
    format: 'unknown', errors: [],
  }
  private omitted = { count: 0 }

  constructor(options: ExportParserOptions = {}) {
    this.maxBytes = options.maxBytes ?? EXPORT_LIMITS.maxBytes
    this.maxLines = options.maxLines ?? EXPORT_LIMITS.maxLines
    this.maxTickets = options.maxTickets ?? EXPORT_LIMITS.maxTickets
    this.maxLineLength = options.maxLineLength ?? EXPORT_LIMITS.maxLineLength
  }

  cancel(): void {
    this.cancelled = true
  }

  private checkCancelled(): void {
    if (this.cancelled) throw new ExportCancelledError()
  }

  private addTicket(ticket: ExportTicket): void {
    this.result.tickets.push(ticket)
    if (this.result.tickets.length > this.maxTickets) {
      throw new Error(`Export has more than ${this.maxTickets} tickets; split it first.`)
    }
  }

  private processObject(obj: unknown): void {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      this.result.unknownRecords++
      return
    }
    const t = ticketFromObject(obj as Json, this.omitted)
    if (t) this.addTicket(t)
    else this.result.unknownRecords++
  }

  private processLine(line: string): void {
    this.lines++
    if (this.lines > this.maxLines) throw new Error(`Export has more than ${this.maxLines} lines; split it first.`)
    if (line.length > this.maxLineLength) throw new Error('An export line is too long; split it first.')
    const s = line.trim()
    if (!s) return
    let obj: unknown
    try { obj = JSON.parse(s) } catch { this.result.malformedLines++; return }
    this.processObject(obj)
  }

  private feedNdjson(chunk: string): void {
    this.partial += chunk
    if (this.partial.length > this.maxLineLength) throw new Error('An export line is too long; split it first.')
    let newline = this.partial.indexOf('\n')
    while (newline !== -1) {
      const line = this.partial.slice(0, newline).replace(/\r$/, '')
      this.partial = this.partial.slice(newline + 1)
      this.processLine(line)
      newline = this.partial.indexOf('\n')
    }
    if (this.partial.length > this.maxLineLength) throw new Error('An export line is too long; split it first.')
  }

  push(chunk: string): void {
    this.checkCancelled()
    this.bytes += chunk.length
    if (this.bytes > this.maxBytes) throw new Error('Export is larger than 50 MB; split it first.')
    if (this.mode === 'json') {
      this.buffer += chunk
      return
    }
    if (this.mode === 'ndjson') {
      this.feedNdjson(chunk)
      return
    }

    this.buffer += chunk
    const trimmed = this.buffer.replace(/^\s+/, '')
    if (!trimmed) return
    if (trimmed[0] === '[') {
      this.mode = 'json'
      return
    }
    if (trimmed[0] !== '{') {
      this.mode = 'ndjson'
      const pending = this.buffer
      this.buffer = ''
      this.feedNdjson(pending)
      return
    }
    // Starts with '{': it can be NDJSON or a JSON object (possibly pretty-printed).
    const newline = trimmed.indexOf('\n')
    if (newline === -1) {
      if (trimmed.length > this.maxLineLength) throw new Error('An export line is too long; split it first.')
      return
    }
    const firstLine = trimmed.slice(0, newline).replace(/\r$/, '').trim()
    let parsed: unknown = undefined
    let valid = false
    try { parsed = JSON.parse(firstLine); valid = true } catch {}
    if (valid && parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Array.isArray((parsed as Json).tickets)) {
      this.mode = 'json'
      return
    }
    if (firstLine === '{' || !firstLine.endsWith('}')) {
      // Likely a pretty-printed JSON object; parse it as JSON at finish.
      this.mode = 'json'
      return
    }
    this.mode = 'ndjson'
    const pending = this.buffer
    this.buffer = ''
    this.feedNdjson(pending)
  }

  finish(): ParseResult {
    this.checkCancelled()
    const trimmed = this.buffer.replace(/^\s+/, '')
    if (this.mode === 'detect') {
      if (!trimmed) {
        this.result.errors.push('The export is empty.')
        return this.result
      }
      this.mode = trimmed[0] === '[' || trimmed[0] === '{' ? 'json' : 'ndjson'
      if (this.mode === 'ndjson') {
        const pending = this.buffer
        this.buffer = ''
        this.feedNdjson(pending)
      }
    }

    if (this.mode === 'json') {
      const text = this.buffer.trim()
      this.buffer = ''
      let parsed: unknown
      let jsonOk = false
      try { parsed = JSON.parse(text); jsonOk = true } catch {}
      if (jsonOk) {
        const list = Array.isArray(parsed)
          ? parsed
          : (parsed && typeof parsed === 'object' && Array.isArray((parsed as Json).tickets))
            ? (parsed as Json).tickets as unknown[]
            : null
        if (list) {
          this.result.format = 'json'
          for (const item of list) this.processObject(item)
          this.result.omittedComments = this.omitted.count
          return this.result
        }
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
            (typeof (parsed as Json).id === 'number' || typeof (parsed as Json).ticket === 'object')) {
          // A single ticket object (possibly an envelope) is valid one-line NDJSON.
          this.result.format = 'ndjson'
          this.processObject(parsed)
          this.result.omittedComments = this.omitted.count
          return this.result
        }
        this.result.errors.push('JSON did not contain a tickets array.')
        this.result.omittedComments = this.omitted.count
        return this.result
      }
      // Fall back to NDJSON line parsing for malformed/ambiguous input.
      this.result.format = 'ndjson'
      this.feedNdjson(text)
      if (this.partial.trim()) {
        const last = this.partial
        this.partial = ''
        this.processLine(last)
      }
    } else if (this.partial.trim()) {
      const last = this.partial
      this.partial = ''
      this.processLine(last)
    }

    this.result.format = 'ndjson'
    this.result.omittedComments = this.omitted.count
    if (!this.result.tickets.length && this.result.malformedLines) {
      this.result.errors.push('No tickets could be parsed; the input may not be a supported export.')
    }
    return this.result
  }
}

export function parseExport(text: string, options: ExportParserOptions = {}): ParseResult {
  const session = new ExportParseSession(options)
  session.push(text)
  return session.finish()
}

export type LocalFile = { name: string; size: number; hash: string }

export type PriorManifest = Record<string, string> // attachmentId or filename -> sha256

export type InspectedRef = ExportAttachmentRef & {
  status: 'matched' | 'differs' | 'unverified' | 'missing' | 'link-only'
  localFile: string | null
  hash: string | null
  baseline: string | null
  baselineSource: 'prior' | 'computed' | 'none'
}

export type InspectionReport = {
  tickets: { id: number; subject: string; refs: InspectedRef[] }[]
  counts: {
    tickets: number
    references: number
    uniqueAttachments: number
    matched: number
    differs: number
    unverified: number
    missing: number
    linkOnly: number
    ambiguous: number
  }
  rescue: { ticketId: number; filename: string; status: string; attachmentId: string | null }[]
  parse: Pick<ParseResult, 'format' | 'malformedLines' | 'unknownRecords' | 'omittedComments' | 'errors'>
}

/**
 * Associate references with local files and compute status.
 * - By attachment ID when both sides have one.
 * - Else by explicit manifest mapping (filename -> attachmentId).
 * - Never by filename alone: a filename that matches more than one reference is ambiguous.
 */
export function inspectExport(
  parsed: ParseResult,
  localFiles: LocalFile[],
  priorManifest: PriorManifest = {},
  manifestMapping: Record<string, string> = {},
): InspectionReport {
  const byId = new Map<string, LocalFile>()
  const byName = new Map<string, LocalFile[]>()
  for (const f of localFiles) {
    byName.set(f.name, [...(byName.get(f.name) ?? []), f])
  }

  // Collect all refs to detect ambiguous filenames.
  const allRefs = parsed.tickets.flatMap(t => t.attachments)
  const nameCount = new Map<string, number>()
  for (const r of allRefs) nameCount.set(r.filename, (nameCount.get(r.filename) ?? 0) + 1)

  // Map local files by attachment id where the filename encodes it (e.g. "12345-name.txt").
  for (const f of localFiles) {
    const m = /^(\d+)[-_]/.exec(f.name)
    if (m) byId.set(m[1]!, f)
  }

  const inspected: InspectedRef[] = []
  for (const ref of allRefs) {
    let local: LocalFile | null = null
    let association: ExportAttachmentRef['association'] = 'none'

    if (ref.attachmentId && byId.has(ref.attachmentId)) {
      local = byId.get(ref.attachmentId)!; association = 'id'
    } else if (ref.attachmentId && manifestMapping[ref.attachmentId]) {
      const mapped = byName.get(manifestMapping[ref.attachmentId]!)
      if (mapped && mapped.length === 1) { local = mapped[0]!; association = 'manifest' }
    } else if (ref.filename && (nameCount.get(ref.filename) ?? 0) > 1) {
      association = 'ambiguous'
    } else if (ref.filename && byName.get(ref.filename)?.length === 1) {
      // A unique filename with no id is still only a weak match; flag it as manifest-needed.
      association = 'none'
    }

    const prior = (ref.attachmentId && priorManifest[ref.attachmentId]) || priorManifest[ref.filename] || null
    let status: InspectedRef['status']
    let baseline: string | null = prior
    let baselineSource: InspectedRef['baselineSource'] = prior ? 'prior' : 'none'

    if (local) {
      if (prior) {
        status = local.hash === prior ? 'matched' : 'differs'
      } else {
        status = 'unverified'
        baseline = local.hash
        baselineSource = 'computed'
      }
    } else {
      status = ref.contentUrl ? 'link-only' : 'missing'
    }

    inspected.push({
      ...ref, association, status, localFile: local?.name ?? null,
      hash: local?.hash ?? null, baseline, baselineSource,
    })
  }

  // Group back per ticket.
  let i = 0
  const tickets = parsed.tickets.map(t => {
    const refs = inspected.slice(i, i + t.attachments.length)
    i += t.attachments.length
    return { id: t.id, subject: t.subject, refs }
  })

  const unique = new Map<string, InspectedRef>()
  for (const r of inspected) unique.set(r.attachmentId ?? 'name:' + r.filename, r)
  const c = (s: string) => [...unique.values()].filter(v => v.status === s).length

  const rescue = inspected
    .filter(r => r.status !== 'matched')
    .map(r => ({ ticketId: r.ticketId ?? 0, filename: r.filename, status: r.status, attachmentId: r.attachmentId }))

  return {
    tickets,
    counts: {
      tickets: parsed.tickets.length,
      references: inspected.length,
      uniqueAttachments: unique.size,
      matched: c('matched'), differs: c('differs'), unverified: c('unverified'),
      missing: c('missing'), linkOnly: c('link-only'),
      ambiguous: inspected.filter(r => r.association === 'ambiguous').length,
    },
    rescue,
    parse: {
      format: parsed.format, malformedLines: parsed.malformedLines,
      unknownRecords: parsed.unknownRecords, omittedComments: parsed.omittedComments,
      errors: parsed.errors,
    },
  }
}
