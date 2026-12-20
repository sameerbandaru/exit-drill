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
  const id = asNumber(obj.id)
  if (id == null) return null
  const subject = asString(obj.subject) ?? ''
  const text = asString(obj.description) ?? asString(obj.text) ?? ''
  const attachments: ExportAttachmentRef[] = []
  // Top-level attachments array.
  attachments.push(...attachmentRefs(obj.attachments, id))
  // Comments may carry their own attachments; if comments are omitted we say so.
  if (Array.isArray(obj.comments)) {
    for (const c of obj.comments) {
      if (c && typeof c === 'object') {
        const comment = c as Json
        attachments.push(...attachmentRefs(comment.attachments, id))
      }
    }
  } else if (obj.comments === undefined) {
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

export function parseExport(text: string): ParseResult {
  const result: ParseResult = {
    tickets: [], malformedLines: 0, unknownRecords: 0, omittedComments: 0,
    format: 'unknown', errors: [],
  }
  const trimmed = text.trim()
  if (!trimmed) { result.errors.push('The export is empty.'); return result }

  const omitted = { count: 0 }

  // JSON object form: { tickets: [...] } or a bare array.
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown
      const list = Array.isArray(parsed)
        ? parsed
        : (parsed && typeof parsed === 'object' && Array.isArray((parsed as Json).tickets))
          ? (parsed as Json).tickets as unknown[]
          : null
      if (list) {
        result.format = 'json'
        for (const item of list) {
          if (!item || typeof item !== 'object') { result.unknownRecords++; continue }
          const t = ticketFromObject(item as Json, omitted)
          if (t) result.tickets.push(t); else result.unknownRecords++
        }
        result.omittedComments = omitted.count
        return result
      }
      result.errors.push('JSON did not contain a tickets array.')
      return result
    } catch {
      // Fall through to NDJSON attempt.
    }
  }

  // NDJSON: one JSON object per line.
  result.format = 'ndjson'
  const lines = trimmed.split(/\r?\n/)
  for (const line of lines) {
    const s = line.trim()
    if (!s) continue
    let obj: unknown
    try { obj = JSON.parse(s) } catch { result.malformedLines++; continue }
    if (!obj || typeof obj !== 'object') { result.unknownRecords++; continue }
    const t = ticketFromObject(obj as Json, omitted)
    if (t) result.tickets.push(t); else result.unknownRecords++
  }
  result.omittedComments = omitted.count
  if (!result.tickets.length && result.malformedLines) {
    result.errors.push('No tickets could be parsed; the input may not be a supported export.')
  }
  return result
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
