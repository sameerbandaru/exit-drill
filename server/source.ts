// Controlled demo source: a per-run mock help desk that owns the attachment
// bytes and can be switched off. No framework dependencies so it can be tested
// directly and mounted in any HTTP server.

import { randomBytes } from 'node:crypto'
import { createFixture, sha256, type AttachmentId, type Fixture } from '../src/fixture'

export type SourceRun = {
  runId: string
  token: string
  active: boolean
  fixture: Fixture
  createdAt: number
  cutAt: number | null
}

export type ExportReference = {
  ticketId: number
  attachmentId: AttachmentId
  filename: string
  /** Absolute path on this source, or null when the file has no source copy. */
  url: string | null
  /** Text of a copy that travelled with the export, or null for a remote-only reference. */
  local: string | null
}

export type TicketExport = {
  runId: string
  tickets: { id: number; subject: string; text: string; attachments: ExportReference[] }[]
}

export type SourceResponse = {
  status: number
  headers: Record<string, string>
  body: Uint8Array | string
}

const NO_STORE = {
  'cache-control': 'no-store, no-cache, must-revalidate',
  pragma: 'no-cache',
}

function newToken(): string {
  return randomBytes(24).toString('hex')
}

export class SourceStore {
  private runs = new Map<string, SourceRun>()
  private now: () => number

  constructor(now: () => number = () => Date.now()) {
    this.now = now
  }

  async createRun(amountCents: number, runId?: string): Promise<SourceRun> {
    const id = runId ?? randomBytes(4).toString('hex').toUpperCase()
    const fixture = await createFixture(id, amountCents)
    const run: SourceRun = {
      runId: id,
      token: newToken(),
      active: true,
      fixture,
      createdAt: this.now(),
      cutAt: null,
    }
    this.runs.set(id, run)
    return run
  }

  get(runId: string): SourceRun | undefined {
    return this.runs.get(runId)
  }

  /** The ordinary ticket export: text and references only, never bytes. */
  exportFor(runId: string, baseUrl: string): TicketExport | null {
    const run = this.runs.get(runId)
    if (!run) return null
    return {
      runId: run.runId,
      tickets: run.fixture.tickets.map(t => ({
        id: t.id,
        subject: t.subject,
        text: t.text,
        attachments: t.attachments.map(id => {
          const a = run.fixture.attachments[id]
          return {
            ticketId: t.id,
            attachmentId: id,
            filename: a.filename,
            url: a.source ? `${baseUrl}/api/runs/${run.runId}/attachments/${id}?token=${run.token}` : null,
            local: a.local ? new TextDecoder().decode(a.local) : null,
          }
        }),
      })),
    }
  }

  /** Serve one attachment. Returns 410 once access is cut, 403 on a bad token. */
  attachment(runId: string, attachmentId: string, token: string | null): SourceResponse {
    const run = this.runs.get(runId)
    if (!run) return { status: 404, headers: { ...NO_STORE }, body: 'No such run.' }
    if (token !== run.token) return { status: 403, headers: { ...NO_STORE }, body: 'Bad token.' }
    if (!run.active) return { status: 410, headers: { ...NO_STORE }, body: 'Source access was cut.' }
    const a = run.fixture.attachments[attachmentId as AttachmentId]
    if (!a) return { status: 404, headers: { ...NO_STORE }, body: 'No such attachment.' }
    if (!a.source) return { status: 404, headers: { ...NO_STORE }, body: 'No source copy.' }
    return {
      status: 200,
      headers: { ...NO_STORE, 'content-type': 'text/plain; charset=utf-8' },
      body: a.source,
    }
  }

  /** Cut access for a run. Idempotent. */
  cut(runId: string, token: string | null): SourceResponse {
    const run = this.runs.get(runId)
    if (!run) return { status: 404, headers: { ...NO_STORE }, body: 'No such run.' }
    if (token !== run.token) return { status: 403, headers: { ...NO_STORE }, body: 'Bad token.' }
    if (run.active) {
      run.active = false
      run.cutAt = this.now()
    }
    return { status: 200, headers: { ...NO_STORE, 'content-type': 'application/json' }, body: JSON.stringify({ active: false }) }
  }

  /**
   * Reset creates a brand new run with the same fixture parameters and its own
   * credentials. The old run stays cut and its links stay dead.
   */
  async reset(runId: string, token: string | null): Promise<SourceRun | null> {
    const old = this.runs.get(runId)
    if (!old) return null
    if (token !== old.token) return null
    return this.createRun(old.fixture.amountCents)
  }

  /** Baseline hashes the source holds, for comparison against captured bytes. */
  async baselines(runId: string): Promise<Record<string, string | null> | null> {
    const run = this.runs.get(runId)
    if (!run) return null
    const out: Record<string, string | null> = {}
    for (const a of Object.values(run.fixture.attachments)) {
      out[a.id] = a.baseline
    }
    return out
  }

  /** Public manifest: filenames and baselines only, never bytes. */
  manifest(runId: string): { attachmentId: AttachmentId; filename: string; baseline: string | null; hasSource: boolean }[] | null {
    const run = this.runs.get(runId)
    if (!run) return null
    return Object.values(run.fixture.attachments).map(a => ({
      attachmentId: a.id,
      filename: a.filename,
      baseline: a.baseline,
      hasSource: a.source != null,
    }))
  }

  /** Verify captured bytes against the source's own baseline. */
  async matchesBaseline(runId: string, attachmentId: AttachmentId, bytes: Uint8Array): Promise<boolean> {
    const run = this.runs.get(runId)
    if (!run) return false
    const a = run.fixture.attachments[attachmentId]
    if (!a || a.baseline == null) return false
    return (await sha256(bytes)) === a.baseline
  }
}
