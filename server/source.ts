// Controlled demo source: a per-run mock help desk that owns the attachment
// bytes and can be switched off. No framework dependencies so it can be tested
// directly and mounted in any HTTP server.

import { randomBytes } from 'node:crypto'
import { createFixture, sha256, type AttachmentId, type Fixture } from '../src/fixture'
import { artifactDigestFromHtml } from '../convex/artifact'

export type CaptureResult = {
  attachmentId: string
  status: 'matched' | 'differs' | 'unverified' | 'unresolved'
  digest: string | null
  at: number
}

export type CaptureJob = {
  jobId: string
  runId: string
  revision: number
  status: 'in_progress' | 'completed' | 'stale'
  startedAt: number
  finishedAt: number | null
  results: CaptureResult[]
}

export type SourceRun = {
  runId: string
  token: string
  active: boolean
  revision: number
  fixture: Fixture
  createdAt: number
  cutAt: number | null
  captures: Map<string, CaptureJob>
  artifactDigest: string | null
  artifactHtml: string | null
  acknowledgment: { reviewerHash: string; revision: number; digest: string; at: number } | null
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
      revision: 0,
      fixture,
      createdAt: this.now(),
      cutAt: null,
      captures: new Map(),
      artifactDigest: null,
      artifactHtml: null,
      acknowledgment: null,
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
      run.revision++
      for (const job of run.captures.values()) {
        if (job.status === 'in_progress') { job.status = 'stale'; job.finishedAt = this.now() }
      }
    }
    return { status: 200, headers: { ...NO_STORE, 'content-type': 'application/json' }, body: JSON.stringify({ active: false, revision: run.revision }) }
  }

  /**
   * Reset creates a brand new run with the same fixture parameters and its own
   * credentials. The old run stays cut and its links stay dead.
   */
  async reset(runId: string, token: string | null): Promise<SourceRun | null> {
    const old = this.runs.get(runId)
    if (!old) return null
    if (token !== old.token) return null
    if (old.active) {
      old.active = false
      old.cutAt = this.now()
      old.revision++
      for (const job of old.captures.values()) {
        if (job.status === 'in_progress') { job.status = 'stale'; job.finishedAt = this.now() }
      }
    }
    return this.createRun(old.fixture.amountCents)
  }

  private requireRun(runId: string, token: string | null): SourceRun | { error: SourceResponse } {
    const run = this.runs.get(runId)
    if (!run) return { error: { status: 404, headers: { ...NO_STORE }, body: 'No such run.' } }
    if (token !== run.token) return { error: { status: 403, headers: { ...NO_STORE }, body: 'Bad token.' } }
    return run
  }

  private json(status: number, body: unknown): SourceResponse {
    return { status, headers: { ...NO_STORE, 'content-type': 'application/json' }, body: JSON.stringify(body) }
  }

  beginCapture(runId: string, token: string | null, jobId: string, expectedRevision: number): SourceResponse {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const run = found
    const existing = run.captures.get(jobId)
    if (existing) return this.json(201, { jobId, revision: existing.revision, status: existing.status })
    if (!run.active) return this.json(409, { error: 'Source access was cut.' })
    if (run.revision !== expectedRevision) return this.json(409, { error: 'Run changed. Start a new capture.' })
    const job: CaptureJob = {
      jobId, runId, revision: run.revision, status: 'in_progress',
      startedAt: this.now(), finishedAt: null, results: [],
    }
    run.captures.set(jobId, job)
    return this.json(201, { jobId, revision: job.revision, status: job.status })
  }

  recordCapture(
    runId: string, token: string | null, jobId: string, revision: number,
    attachmentId: string, status: CaptureResult['status'], digest: string | null,
  ): SourceResponse {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const run = found
    const job = run.captures.get(jobId)
    if (!job) return this.json(404, { error: 'No such capture job.' })
    const existing = job.results.find(r => r.attachmentId === attachmentId)
    if (existing) {
      if (existing.status === status && existing.digest === digest) {
        return this.json(200, { accepted: true, stale: false, status: job.status, results: job.results })
      }
      return this.json(409, { error: 'Capture result already recorded for this attachment.' })
    }
    if (job.status !== 'in_progress') return this.json(200, { accepted: false, stale: true, status: job.status, results: job.results })
    if (!run.active || run.revision !== revision || job.revision !== revision) {
      job.status = 'stale'; job.finishedAt = this.now()
      return this.json(200, { accepted: false, stale: true, status: 'stale', results: job.results })
    }
    job.results.push({ attachmentId, status, digest, at: this.now() })
    return this.json(200, { accepted: true, stale: false, status: job.status, results: job.results })
  }

  finishCapture(runId: string, token: string | null, jobId: string, revision: number): SourceResponse {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const run = found
    const job = run.captures.get(jobId)
    if (!job) return this.json(404, { error: 'No such capture job.' })
    if (job.status === 'completed') return this.json(200, { status: 'completed', revision: job.revision })
    if (job.status === 'stale' || !run.active || run.revision !== revision || job.revision !== revision) {
      if (job.status !== 'stale') { job.status = 'stale'; job.finishedAt = this.now() }
      return this.json(200, { status: 'stale', revision: job.revision })
    }
    job.status = 'completed'; job.finishedAt = this.now()
    return this.json(200, { status: 'completed', revision: job.revision })
  }

  getCapture(runId: string, token: string | null, jobId: string): SourceResponse {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const job = found.captures.get(jobId)
    if (!job) return this.json(404, { error: 'No such capture job.' })
    return this.json(200, job)
  }

  async saveArtifact(runId: string, token: string | null, revision: number, digest: string, html: string): Promise<SourceResponse> {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const run = found
    if (run.revision !== revision) return this.json(409, { error: 'Run changed. Rebuild the artifact.' })
    if (html.length > 2_000_000) return this.json(400, { error: 'Artifact is too large.' })
    const actual = await artifactDigestFromHtml(html)
    if (actual !== digest) return this.json(400, { error: 'Artifact digest does not match its contents.' })
    if (run.artifactDigest !== digest) {
      run.artifactDigest = digest
      run.artifactHtml = html
      if (run.acknowledgment && run.acknowledgment.digest !== digest) run.acknowledgment = null
    }
    return this.json(200, { digest, revision, acknowledgment: run.acknowledgment })
  }

  async acknowledge(runId: string, token: string | null, revision: number, digest: string, reviewerKey: string): Promise<SourceResponse> {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const run = found
    if (reviewerKey.length < 8 || reviewerKey.length > 256) return this.json(400, { error: 'Invalid reviewer key.' })
    if (run.revision !== revision) return this.json(409, { error: 'Run changed.' })
    if (run.artifactDigest !== digest) return this.json(409, { error: 'Artifact changed. Rebuild the artifact.' })
    run.acknowledgment = {
      reviewerHash: await sha256(new TextEncoder().encode(runId + ':' + reviewerKey)),
      revision, digest, at: this.now(),
    }
    return this.json(200, run.acknowledgment)
  }

  state(runId: string, token: string | null): SourceResponse {
    const found = this.requireRun(runId, token)
    if ('error' in found) return found.error
    const run = found
    return this.json(200, {
      runId: run.runId, amountCents: run.fixture.amountCents, active: run.active,
      revision: run.revision, createdAt: run.createdAt, cutAt: run.cutAt,
      artifactDigest: run.artifactDigest, acknowledgment: run.acknowledgment,
      captures: [...run.captures.values()],
    })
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
