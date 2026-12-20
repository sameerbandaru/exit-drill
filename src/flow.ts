// The visitor flow: inbox -> export -> cut access -> rehearse -> rescue -> compare.
// All ticket and file text is rendered with textContent so it stays inert.

import { DemoApi, type CaptureResultStatus, type ManifestEntry, type RemoteCheck, type RunCredentials, type TicketExport } from './demo-api'
import { alterOneByte, formatUsd, PRESET_AMOUNTS, sha256, type AttachmentId, type Fixture, type RefStatus } from './fixture'
import { buildReader } from './reader'
import { mountPrivateInspector } from './private-inspector'

type Stage = 'start' | 'inbox' | 'exported' | 'cut' | 'rescued' | 'cut2'

const STATUS_LABEL: Record<RefStatus, string> = {
  matched: 'Matches baseline',
  differs: 'Differs from baseline',
  missing: 'Missing',
  unverified: 'Present, unverified',
  'link-only': 'Link only',
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}

export function mountFlow(root: HTMLElement, apiBase: string) {
  const api = new DemoApi(apiBase)
  let stage: Stage = 'start'
  let creds: RunCredentials | null = null
  let exportData: TicketExport | null = null
  let manifest: ManifestEntry[] = []
  let available: Partial<Record<AttachmentId, Uint8Array>> = {}
  let amount = 2500
  let selectedTicket = 4821
  let selectedRef: { ticketId: number; attachmentId: AttachmentId } | null = null
  let leaveBehind = false
  let alterA = false
  let busy = false
  let message = ''
  let statuses = new Map<AttachmentId, RefStatus>()
  let lastArtifact: { revision: number; digest: string; filename: string } | null = null
  let remoteCheck: RemoteCheck | null = null

  function baselineOf(id: AttachmentId): string | null {
    return manifest.find(m => m.attachmentId === id)?.baseline ?? null
  }

  function remoteLive(): boolean {
    return stage !== 'cut' && stage !== 'cut2'
  }

  async function recomputeStatuses() {
    statuses = new Map()
    if (!exportData) return
    for (const t of exportData.tickets) {
      for (const ref of t.attachments) {
        const id = ref.attachmentId as AttachmentId
        if (statuses.has(id)) continue
        const bytes = available[id]
        const baseline = baselineOf(id)
        let s: RefStatus
        if (bytes == null) s = ref.url && remoteLive() ? 'link-only' : 'missing'
        else if (baseline == null) s = 'unverified'
        else s = (await sha256(bytes)) === baseline ? 'matched' : 'differs'
        statuses.set(id, s)
      }
    }
  }

  function refs() {
    if (!exportData) return []
    return exportData.tickets.flatMap(t => t.attachments.map(ref => ({
      ticketId: t.id,
      attachmentId: ref.attachmentId as AttachmentId,
      filename: ref.filename,
      kind: (ref.local != null ? 'local' : 'remote') as 'local' | 'remote',
      status: statuses.get(ref.attachmentId as AttachmentId) ?? 'missing',
      opened: available[ref.attachmentId as AttachmentId] != null,
    })))
  }

  function counts() {
    const unique = new Map<AttachmentId, RefStatus>()
    for (const r of refs()) unique.set(r.attachmentId, r.status)
    const c = (s: RefStatus) => [...unique.values()].filter(v => v === s).length
    return {
      readableTickets: exportData?.tickets.length ?? 0,
      attachmentReferences: refs().length,
      uniqueAttachments: unique.size,
      matched: c('matched'), differs: c('differs'), missing: c('missing'),
      unverified: c('unverified'), linkOnly: c('link-only'),
    }
  }

  async function render() {
    await recomputeStatuses()
    root.replaceChildren()
    const wrap = el('div', 'flow')

    const header = el('header', 'flow-head')
    header.append(el('h1', undefined, 'Exit Drill'))
    header.append(el('span', 'tag', 'Synthetic workspace'))
    if (creds) header.append(el('span', 'meta', 'Case ' + creds.runId))
    wrap.append(header)

    if (stage === 'start') {
      const start = el('section', 'start')
      start.append(el('h2', undefined, 'Can you still settle a refund dispute after your help desk is gone?'))
      start.append(el('p', undefined, 'Pick a refund amount. A fictional support inbox opens at #4821. Only the signed agreement contains the exact amount.'))
      const row = el('div', 'amounts')
      for (const preset of PRESET_AMOUNTS) {
        const b = el('button', 'primary', formatUsd(preset))
        b.disabled = busy
        b.onclick = () => startRun(preset)
        row.append(b)
      }
      const rand = el('button', 'secondary', 'Random amount')
      rand.disabled = busy
      rand.onclick = () => startRun(1000 + Math.floor(Math.random() * 400) * 100)
      row.append(rand)
      start.append(row)
      const privateBtn = el('button', 'secondary', 'Check my export privately')
      privateBtn.onclick = () => {
        const host = el('div', 'private-host')
        wrap.replaceChildren()
        wrap.append(host)
        mountPrivateInspector(host)
      }
      start.append(privateBtn)
      wrap.append(start)
      root.append(wrap)
      return
    }

    if (!exportData) { root.append(wrap); return }

    const controls = el('div', 'controls')
    const addBtn = (label: string, cls: string, fn: () => void, disabled = false) => {
      const b = el('button', cls, label)
      b.disabled = disabled || busy
      b.onclick = fn
      controls.append(b)
    }
    if (stage === 'inbox') addBtn('Export tickets', 'primary', doExport)
    if (stage === 'exported') addBtn('Cut access', 'primary', doCut)
    if (stage === 'cut' || stage === 'cut2') addBtn('Rehearse again', 'primary', doRehearse)
    if (stage === 'inbox') addBtn('Save linked files', 'secondary', doSaveLinked)
    if (stage === 'rescued') addBtn('Cut access', 'primary', doCut)
    if (stage === 'rescued' || stage === 'cut2') addBtn('Download archive', 'primary', doDownload)
    if (stage === 'rescued' || stage === 'cut2') {
      addBtn('Run fresh browser offline check', 'secondary', doRemoteCheck, !lastArtifact)
    }
    wrap.append(controls)

    if (message) wrap.append(el('p', 'message', message))
    if (remoteCheck) wrap.append(renderRemoteCheck(remoteCheck))

    if (stage === 'inbox' || stage === 'rescued') {
      const exp = el('div', 'experiments')
      const l1 = el('label')
      const cb1 = document.createElement('input'); cb1.type = 'checkbox'; cb1.checked = leaveBehind
      cb1.onchange = () => { leaveBehind = cb1.checked; render() }
      l1.append(cb1, document.createTextNode(' Leave this file behind (A)'))
      const l2 = el('label')
      const cb2 = document.createElement('input'); cb2.type = 'checkbox'; cb2.checked = alterA
      cb2.onchange = () => { alterA = cb2.checked; render() }
      l2.append(cb2, document.createTextNode(' Alter a copy of A by one byte'))
      exp.append(l1, l2)
      wrap.append(exp)
    }

    const grid = el('div', 'grid')
    const list = el('aside', 'tickets')
    const search = document.createElement('input')
    search.type = 'search'; search.placeholder = 'Search tickets'
    search.oninput = () => {
      const q = search.value.toLowerCase()
      for (const li of Array.from(list.querySelectorAll('li'))) {
        li.style.display = (li.textContent ?? '').toLowerCase().includes(q) ? '' : 'none'
      }
    }
    list.append(search)
    const ul = el('ul')
    for (const t of exportData.tickets) {
      const li = el('li')
      const b = el('button', t.id === selectedTicket ? 'current' : '')
      b.append(el('strong', undefined, '#' + t.id), el('span', 'sub', ' ' + t.subject))
      b.onclick = () => { selectedTicket = t.id; selectedRef = null; render() }
      li.append(b); ul.append(li)
    }
    list.append(ul)
    grid.append(list)

    const pane = el('section', 'conversation')
    const ticket = exportData.tickets.find(t => t.id === selectedTicket)
    if (ticket) {
      pane.append(el('h2', undefined, '#' + ticket.id + ' ' + ticket.subject))
      pane.append(el('p', 'text', ticket.text))
      for (const ref of ticket.attachments) {
        const id = ref.attachmentId as AttachmentId
        const status = statuses.get(id) ?? 'missing'
        const row = el('button', 'file-row')
        row.append(el('span', 'fname', ref.filename), el('span', 'badge ' + status, STATUS_LABEL[status]))
        row.onclick = () => { selectedRef = { ticketId: ticket.id, attachmentId: id }; render() }
        pane.append(row)
      }
    }
    grid.append(pane)

    const panel = el('aside', 'evidence')
    panel.append(el('h3', undefined, 'Evidence'))
    if (selectedRef) {
      const id = selectedRef.attachmentId
      const ref = exportData.tickets.flatMap(t => t.attachments).find(r => r.attachmentId === id)
      const bytes = available[id]
      panel.append(el('p', undefined, 'File: ' + (ref?.filename ?? id)))
      panel.append(el('p', undefined, 'Source: ' + (ref?.url ? 'remote reference' : 'local only')))
      if (bytes) panel.append(el('pre', 'preview', new TextDecoder().decode(bytes)))
      else panel.append(el('p', 'fail', 'This link fails. The agreement still lives in the old help desk.'))
    } else {
      panel.append(el('p', 'muted', 'Select an attachment to inspect it.'))
    }
    grid.append(panel)
    wrap.append(grid)

    const c = counts()
    wrap.append(el('p', 'counts', `${c.readableTickets} readable tickets · ${c.attachmentReferences} references · ${c.uniqueAttachments} unique files · ${c.matched} matched · ${c.linkOnly} link only · ${c.missing} missing · ${c.unverified} unverified`))

    root.append(wrap)
  }

  async function startRun(cents: number) {
    busy = true; message = ''
    await render()
    try {
      amount = cents
      creds = await api.createRun(cents)
      exportData = await api.getExport(creds)
      manifest = await api.getManifest(creds)
      available = {}
      stage = 'inbox'
      selectedTicket = 4821; selectedRef = null; leaveBehind = false; alterA = false
      lastArtifact = null; remoteCheck = null
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not start the run.'
    } finally { busy = false; await render() }
  }

  async function doExport() {
    if (!creds || !exportData) return
    busy = true; message = ''
    await render()
    try {
      available = {}
      for (const t of exportData.tickets) {
        for (const ref of t.attachments) {
          if (ref.local != null) available[ref.attachmentId as AttachmentId] = new TextEncoder().encode(ref.local)
        }
      }
      stage = 'exported'
    } finally { busy = false; await render() }
  }

  async function doCut() {
    if (!creds) return
    busy = true; message = ''
    await render()
    try {
      const result = await api.cut(creds)
      creds.revision = result.revision
      // A cut clears remote previews only; copies already rescued into the
      // archive stay readable. On the first cut there are no rescued copies yet.
      if (stage !== 'rescued') {
        for (const t of exportData!.tickets) {
          for (const ref of t.attachments) {
            if (ref.local == null) delete available[ref.attachmentId as AttachmentId]
          }
        }
      }
      lastArtifact = null
      if (remoteCheck) remoteCheck = { ...remoteCheck, isCurrent: false }
      stage = stage === 'rescued' ? 'cut2' : 'cut'
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not cut access.'
    } finally { busy = false; await render() }
  }

  async function doRehearse() {
    if (!creds) return
    busy = true; message = ''
    await render()
    try {
      creds = await api.reset(creds)
      exportData = await api.getExport(creds)
      manifest = await api.getManifest(creds)
      available = {}
      for (const t of exportData.tickets) {
        for (const ref of t.attachments) {
          if (ref.local != null) available[ref.attachmentId as AttachmentId] = new TextEncoder().encode(ref.local)
        }
      }
      stage = 'inbox'; selectedRef = null; leaveBehind = false; alterA = false
      lastArtifact = null; remoteCheck = null
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not reset the run.'
    } finally { busy = false; await render() }
  }

  function newJobId(): string {
    return 'cap_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')
  }

  async function doSaveLinked() {
    if (!creds || !exportData) return
    busy = true; message = ''
    await render()
    const captureRevision = creds.revision
    const jobId = newJobId()
    let jobStarted = false
    try {
      try {
        await api.beginCapture(creds, jobId, captureRevision)
        jobStarted = true
      } catch {
        jobStarted = false
      }
      for (const t of exportData.tickets) {
        for (const ref of t.attachments) {
          const id = ref.attachmentId as AttachmentId
          if (ref.local != null) continue
          if (id === 'A' && leaveBehind) continue
          if (!ref.url) continue
          const bytes = await api.fetchAttachment(ref.url)
          if (bytes) available[id] = bytes
        }
      }
      const dRef = exportData.tickets.flatMap(t => t.attachments).find(r => r.attachmentId === 'D')
      if (dRef?.url) {
        const bytes = await api.fetchAttachment(dRef.url)
        if (bytes) available['D'] = bytes
      }
      if (alterA && available['A']) {
        available['A'] = new TextEncoder().encode(alterOneByte(new TextDecoder().decode(available['A'])))
      }
      if (jobStarted) {
        const baselines = new Map(manifest.map(m => [m.attachmentId, m.baseline]))
        for (const m of manifest) {
          const id = m.attachmentId as AttachmentId
          const bytes = available[id]
          const baseline = baselines.get(id) ?? null
          let status: CaptureResultStatus = 'unresolved'
          let digest: string | null = null
          if (bytes) {
            digest = await sha256(bytes)
            status = baseline == null ? 'unverified' : digest === baseline ? 'matched' : 'differs'
          }
          try {
            const recorded = await api.recordCapture(creds, jobId, captureRevision, id, status, digest)
            if (recorded.stale) message = 'Capture was cut mid-flight. Unfinished files stay unresolved.'
          } catch {}
        }
        try {
          const finished = await api.finishCapture(creds, jobId, captureRevision)
          if (finished.status === 'stale') message = 'Capture was cut mid-flight. Unfinished files stay unresolved.'
        } catch {}
      }
      stage = 'rescued'
      lastArtifact = null; remoteCheck = null
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not save linked files.'
    } finally { busy = false; await render() }
  }

  async function doDownload() {
    if (!creds || !exportData) return
    busy = true; message = ''
    await render()
    try {
      const fixture = fixtureFromState()
      const refsList = refs()
      const inspection = {
        references: refsList,
        counts: counts(),
      }
      const reader = await buildReader(fixture, available, inspection as any)
      const blob = new Blob([reader.html], { type: 'text/html' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = reader.filename
      document.body.append(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      lastArtifact = { revision: creds.revision, digest: reader.digest, filename: reader.filename }
      remoteCheck = null
      message = `Downloaded ${reader.filename} · digest ${reader.digest.slice(0, 16)}…`
      try {
        await api.saveArtifact(creds, creds.revision, reader.digest, reader.html)
      } catch {
        // Local fallback servers may not store artifacts; the download still works.
      }
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not build the reader.'
    } finally { busy = false; await render() }
  }

  async function doRemoteCheck() {
    if (!creds || !lastArtifact) return
    busy = true; message = ''
    await render()
    try {
      remoteCheck = await api.runRemoteCheck(creds, lastArtifact.revision, lastArtifact.digest)
      if (!remoteCheck) message = 'Remote check unavailable.'
    } catch (e) {
      remoteCheck = null
      message = e instanceof Error && /Remote check unavailable/.test(e.message)
        ? e.message
        : 'Remote check unavailable: ' + (e instanceof Error ? e.message : 'could not reach runner.')
    } finally { busy = false; await render() }
  }

  function renderRemoteCheck(check: RemoteCheck): HTMLElement {
    const box = el('section', 'remote-check')
    const heading = check.status === 'unavailable' ? 'Remote check unavailable' : check.label
    box.append(el('h3', undefined, heading))
    if (!check.isCurrent) box.append(el('p', 'historical', 'Historical run — this result belongs to an earlier revision or artifact.'))
    const statusText = check.status === 'passed' ? 'Passed'
      : check.status === 'failed' ? 'Failed'
        : check.status === 'running' ? 'Running in Daytona…'
          : 'Remote check unavailable'
    box.append(el('p', 'status', statusText + ' · digest ' + check.artifactDigest.slice(0, 16) + '…'))
    if (check.error) box.append(el('p', 'message', check.error))
    if (check.checks.length) {
      const ul = el('ul', 'checks')
      for (const c of check.checks) {
        ul.append(el('li', c.ok ? 'ok' : 'bad', (c.ok ? 'PASS ' : 'FAIL ') + c.name + (c.detail ? ' — ' + c.detail : '')))
      }
      box.append(ul)
    }
    if (check.attemptedRequests.length) {
      box.append(el('p', 'message', 'Attempted external requests: ' + check.attemptedRequests.join(', ')))
    }
    if (check.screenshotUrl) {
      const img = document.createElement('img')
      img.src = check.screenshotUrl
      img.alt = 'Fresh browser offline check screenshot'
      img.className = 'screenshot'
      box.append(img)
    }
    box.append(el('p', 'muted', 'Fresh browser offline uses browser emulation in a clean context, not sandbox-wide network isolation.'))
    return box
  }

  function fixtureFromState(): Fixture {
    const attachments: Record<string, any> = {}
    for (const m of manifest) {
      const id = m.attachmentId as AttachmentId
      attachments[id] = {
        id, filename: m.filename,
        source: null, local: available[id] ?? null, baseline: m.baseline,
      }
    }
    return {
      runId: creds!.runId,
      amountCents: amount,
      tickets: exportData!.tickets.map(t => ({
        id: t.id, subject: t.subject, text: t.text,
        attachments: t.attachments.map(a => a.attachmentId as AttachmentId),
      })),
      attachments,
    }
  }

  render()
  return {}
}
