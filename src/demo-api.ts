// Browser client for the controlled demo source.

export type RunCredentials = { runId: string; token: string }

export type ExportRef = {
  ticketId: number
  attachmentId: string
  filename: string
  url: string | null
  local: string | null
}

export type TicketExport = {
  runId: string
  tickets: { id: number; subject: string; text: string; attachments: ExportRef[] }[]
}

export type ManifestEntry = {
  attachmentId: string
  filename: string
  baseline: string | null
  hasSource: boolean
}

export class DemoApi {
  constructor(private base: string) {}

  private url(path: string): string {
    return this.base.replace(/\/$/, '') + path
  }

  async createRun(amountCents: number): Promise<RunCredentials> {
    const res = await fetch(this.url('/api/runs'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ amountCents }),
    })
    if (!res.ok) throw new Error('Could not start a run (' + res.status + ').')
    return res.json()
  }

  async getExport(c: RunCredentials): Promise<TicketExport> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/export?token=${c.token}`))
    if (!res.ok) throw new Error('Could not read the export (' + res.status + ').')
    return res.json()
  }

  async getManifest(c: RunCredentials): Promise<ManifestEntry[]> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/manifest?token=${c.token}`))
    if (!res.ok) throw new Error('Could not read the manifest (' + res.status + ').')
    return res.json()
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

  async cut(c: RunCredentials): Promise<void> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/cut?token=${c.token}`), { method: 'POST' })
    if (!res.ok) throw new Error('Could not cut access (' + res.status + ').')
  }

  async reset(c: RunCredentials): Promise<RunCredentials> {
    const res = await fetch(this.url(`/api/runs/${c.runId}/reset?token=${c.token}`), { method: 'POST' })
    if (!res.ok) throw new Error('Could not reset the run (' + res.status + ').')
    return res.json()
  }
}
