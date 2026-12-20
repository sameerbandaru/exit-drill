// Browser client for the controlled demo source (Convex HTTP actions, or the
// local Node server when VITE_SOURCE_URL points at it).

export type RunCredentials = { runId: string; token: string; revision: number }

export type ExportRef = {
  ticketId: number
  attachmentId: string
  filename: string
  url: string | null
  local: string | null
}

export type TicketExport = {
  runId: string
  revision?: number
  tickets: { id: number; subject: string; text: string; attachments: ExportRef[] }[]
}

export type ManifestEntry = {
  attachmentId: string
  filename: string
  baseline: string | null
  hasSource: boolean
}

export type CaptureResultStatus = 'matched' | 'differs' | 'unverified' | 'unresolved'

export type CaptureJob = {
  jobId: string
  revision: number
  status: 'in_progress' | 'completed' | 'stale'
  results: { attachmentId: string; status: CaptureResultStatus; digest: string | null; at: number }[]
}

export type RemoteCheck = {
  runId: string
  revision: number
  artifactDigest: string
  label: string
  status: 'running' | 'unavailable' | 'passed' | 'failed'
  startedAt: number
  finishedAt: number | null
  checks: { name: string; ok: boolean; detail: string }[]
  attemptedRequests: string[]
  error: string | null
  sandboxId: string | null
  screenshotUrl: string | null
  receiptId: string | null
  isCurrent: boolean
}

export type SourceEvidence = { url: string; quote: string; at: number }

export class DemoApi {
  constructor(private base: string) {}

  private url(path: string): string {
    return this.base.replace(/\/$/, '') + path
  }

  private async json<T>(res: Response): Promise<T> {
    if (!res.ok) {
      let message = 'Request failed (' + res.status + ').'
      try {
        const body = await res.json() as { error?: string }
        if (body?.error) message = body.error
      } catch {}
      throw new Error(message)
    }
    return res.json() as Promise<T>
  }

  async createRun(amountCents: number): Promise<RunCredentials> {
    const res = await fetch(this.url('/api/runs'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amountCents }),
    })
    const data = await this.json<{ runId: string; token: string; revision?: number }>(res)
    return { runId: data.runId, token: data.token, revision: data.revision ?? 0 }
  }

  async getExport(c: RunCredentials): Promise<TicketExport> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/export?token=${c.token}`))
    const data = await this.json<TicketExport>(res)
    if (typeof data.revision === 'number') c.revision = data.revision
    return data
  }

  async getManifest(c: RunCredentials): Promise<ManifestEntry[]> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/manifest?token=${c.token}`))
    return this.json<ManifestEntry[]>(res)
  }

  /** Fetch attachment bytes. Returns null on any failure (410 after a cut, 404, network). */
  async fetchAttachment(url: string): Promise<Uint8Array | null> {
    try {
      const res = await fetch(url, { cache: 'no-store' })
      if (!res.ok) return null
      return new Uint8Array(await res.arrayBuffer())
    } catch {
      return null
    }
  }

  async cut(c: RunCredentials): Promise<{ active: false; revision: number }> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/cut?token=${c.token}`), { method: 'POST' })
    const data = await this.json<{ active: false; revision?: number }>(res)
    c.revision = data.revision ?? c.revision + 1
    return { active: false, revision: c.revision }
  }

  async reset(c: RunCredentials): Promise<RunCredentials> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/reset?token=${c.token}`), { method: 'POST' })
    const data = await this.json<{ runId: string; token: string; revision?: number }>(res)
    return { runId: data.runId, token: data.token, revision: data.revision ?? 0 }
  }

  async beginCapture(c: RunCredentials, jobId: string, expectedRevision: number): Promise<{ jobId: string; revision: number; status: string }> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/capture?token=${c.token}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobId, expectedRevision }),
    })
    return this.json(res)
  }

  async recordCapture(
    c: RunCredentials,
    jobId: string,
    revision: number,
    attachmentId: string,
    status: CaptureResultStatus,
    digest: string | null,
  ): Promise<{ accepted: boolean; stale: boolean }> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/capture/record?token=${c.token}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobId, revision, attachmentId, status, digest }),
    })
    return this.json(res)
  }

  async finishCapture(c: RunCredentials, jobId: string, revision: number): Promise<{ status: string }> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/capture/finish?token=${c.token}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jobId, revision }),
    })
    return this.json(res)
  }

  async saveArtifact(c: RunCredentials, revision: number, digest: string, html: string): Promise<{ digest: string; revision: number }> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/artifact?token=${c.token}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision, digest, html }),
    })
    return this.json(res)
  }

  async runRemoteCheck(c: RunCredentials, revision: number, digest: string): Promise<RemoteCheck | null> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/remote-check?token=${c.token}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ revision, digest }),
    })
    return this.json<RemoteCheck | null>(res)
  }

  async getRemoteCheck(c: RunCredentials): Promise<RemoteCheck | null> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/remote-check?token=${c.token}`))
    return this.json<RemoteCheck | null>(res)
  }

  async getSourceEvidence(): Promise<SourceEvidence | null> {
    try {
      const res = await fetch(this.url('/api/source-evidence'))
      if (!res.ok) return null
      return await res.json() as SourceEvidence | null
    } catch {
      return null
    }
  }
}
