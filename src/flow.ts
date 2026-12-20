// The visitor flow: inbox -> export -> cut access -> rehearse -> rescue -> compare.
// All ticket and file text is rendered with textContent so it stays inert.

import { DemoApi, type CaptureResultStatus, type ManifestEntry, type RemoteCheck, type RunCredentials, type SourceEvidence, type TicketExport } from './demo-api'
import { alterOneByte, formatUsd, PRESET_AMOUNTS, sha256, type AttachmentId, type Fixture, type RefStatus } from './fixture'
import { buildReader } from './reader'
import { mountPrivateInspector } from './private-inspector'
import { logInfo } from './sentry'

type Stage = 'start' | 'inbox' | 'exported' | 'cut' | 'rescued' | 'cut2'
type WorkspaceView = 'inbox' | 'conversation' | 'evidence'

const STATUS_LABEL: Record<RefStatus, string> = {
  matched: 'Matches baseline',
  differs: 'Differs from baseline',
  missing: 'Missing',
  unverified: 'Present, unverified',
  'link-only': 'Link only',
}

const STATUS_HELP: Record<RefStatus, string> = {
  matched: 'The recovered bytes match the manifest fingerprint.',
  differs: 'The recovered bytes differ from the manifest fingerprint.',
  missing: 'No copy is in the archive, and the source cannot serve one.',
  unverified: 'A local copy exists, but there is no historical fingerprint yet.',
  'link-only': 'The export holds a remote reference, not a saved copy.',
}

const STATUS_IMPACT: Record<RefStatus, string> = {
  matched: 'Why it matters: these bytes can be verified against the earlier export.',
  differs: 'Why it matters: investigate the changed bytes instead of treating this as the original file.',
  missing: 'Why it matters: this evidence cannot be recovered from the archive.',
  unverified: 'Why it matters: a trusted historical fingerprint is still needed to detect future changes.',
  'link-only': 'Why it matters: cutting source access will break this reference unless a copy is saved.',
}

const STAGE_COPY: Record<Exclude<Stage, 'start'>, {
  step: number
  title: string
  help: string
  noticeTitle: string
  notice: string
  next: string
  tone: 'neutral' | 'warning' | 'failure' | 'success'
}> = {
  inbox: {
    step: 1,
    title: 'Step 1 — Export the tickets',
    help: 'Export saves ticket text and remote references. The agreement itself is still only a link.',
    noticeTitle: 'What to notice',
    notice: 'A successful export does not mean every attachment is saved. On #4821, refund-agreement.txt will still be “Link only.”',
    next: 'Export the tickets, then open #4821’s agreement and inspect its source status.',
    tone: 'neutral',
  },
  exported: {
    step: 2,
    title: 'Step 2 — Cut access to the old help desk',
    help: 'Switch off the demo source and watch what survives in the export.',
    noticeTitle: 'Export result',
    notice: 'The export contains the conversation and attachment references, but the signed agreement itself remains on the source.',
    next: 'Cut access. The conversation should stay readable; the agreement link should fail.',
    tone: 'warning',
  },
  cut: {
    step: 3,
    title: 'Step 3 — Rehearse again and save linked files',
    help: 'The old help desk is offline. Restore access with a fresh rehearsal, then save the linked files before cutting it again.',
    noticeTitle: 'First cut result — the key lesson',
    notice: 'Ticket text survived because it was included in the export. The agreement failed because only its remote URL was included. Select it on #4821 to inspect the failure.',
    next: 'Rehearse again, then choose Save linked files while access is available.',
    tone: 'failure',
  },
  rescued: {
    step: 3,
    title: 'Step 3 — Save linked files, then cut access again',
    help: 'The app fetched linked files while access was available and compared their bytes with the manifest.',
    noticeTitle: 'Rescue result',
    notice: 'Saved copies can now survive without the source. Missing files still need another source; unverified files need a trusted historical fingerprint.',
    next: 'Cut access again. The rescued copies should survive this time.',
    tone: 'warning',
  },
  cut2: {
    step: 4,
    title: 'Step 4 — Download and verify the offline archive',
    help: 'The rescued copies survived the second cut. Download the portable reader and verify it offline.',
    noticeTitle: 'Second cut result',
    notice: 'Recovered bytes are stored in the archive, not served by the old help desk. Open the archive with Wi-Fi off, or run the fresh browser offline check.',
    next: 'Download the archive to see the final verdict, then verify it offline.',
    tone: 'success',
  },
}

const STEPS = [
  { n: 1, label: 'Export' },
  { n: 2, label: 'Cut access' },
  { n: 3, label: 'Rescue files' },
  { n: 4, label: 'Verify offline' },
]

const ICONS = {
  brand: '<svg viewBox="0 0 32 32" aria-hidden="true"><path fill="currentColor" d="M0 0h23v7H7v18h16v7H0zM10 13h12V8l10 8-10 8v-5H10z"/></svg>',
  ticket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5z"/><path d="M8 9h8M8 12.5h8M8 16h5"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 3.5h8l4 4v13H6z"/><path d="M14 3.5v4h4M9 12h6M9 15.5h6"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 2.8 7.8 7 10 4.2-2.2 7-5.5 7-10V6z"/><path d="m9 12 2 2 4-4"/></svg>',
  alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M12 4 3 20h18z"/><path d="M12 9v5m0 3v.2"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 12h13m-5-5 5 5-5 5"/></svg>',
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}

function icon(name: keyof typeof ICONS, cls?: string): HTMLElement {
  const span = el('span', 'icon' + (cls ? ' ' + cls : ''))
  span.innerHTML = ICONS[name]
  return span
}

function badge(status: RefStatus): HTMLElement {
  return el('span', 'badge ' + status, STATUS_LABEL[status])
}

function downloadJson(filename: string, value: unknown): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename
  document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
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
  let workspaceView: WorkspaceView = 'conversation'
  let selectedRef: { ticketId: number; attachmentId: AttachmentId } | null = null
  let leaveBehind = false
  let alterA = false
  let busy = false
  let activity = ''
  let message = ''
  let ticketQuery = ''
  let statuses = new Map<AttachmentId, RefStatus>()
  let originalStatuses = new Map<AttachmentId, RefStatus>()
  let lastArtifact: { revision: number; digest: string; filename: string } | null = null
  let remoteCheck: RemoteCheck | null = null
  let exportSummary: ReturnType<typeof counts> | null = null
  let sourceEvidence: SourceEvidence | null = null
  let sourceEvidenceLoaded = false
  let privateOpen = false

  function baselineOf(id: AttachmentId): string | null {
    return manifest.find(m => m.attachmentId === id)?.baseline ?? null
  }

  function remoteLive(): boolean {
    return stage !== 'cut' && stage !== 'cut2'
  }

  async function recomputeStatuses() {
    statuses = new Map()
    originalStatuses = new Map()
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
        let original: RefStatus
        if (ref.local != null) {
          const localBytes = new TextEncoder().encode(ref.local)
          original = baseline == null ? 'unverified' : (await sha256(localBytes)) === baseline ? 'matched' : 'differs'
        } else {
          original = ref.url ? 'link-only' : 'missing'
        }
        originalStatuses.set(id, original)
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

  function stageOutcome(stage: Exclude<Stage, 'start'>, c: ReturnType<typeof counts>): string {
    if (stage === 'inbox') return 'The conversation is readable now, but the archive has not been tested without its source.'
    if (stage === 'exported') return 'Ticket text is saved. The agreement is still only a link.'
    if (stage === 'cut') return 'The conversation survived. The agreement link failed.'
    if (stage === 'rescued') return `${c.matched} of ${c.uniqueAttachments} unique files now match the manifest. ${c.missing} missing · ${c.unverified} unverified · ${c.differs} differs.`
    return `The rescued copies survived the second cut. The original agreement link is still dead. Result: ${c.matched} matched, ${c.missing} missing, ${c.unverified} unverified, ${c.differs} differs.`
  }

  async function rememberExportSummary() {
    await recomputeStatuses()
    exportSummary = { ...counts() }
  }

  function header(showCase: boolean): HTMLElement {
    const head = el('header', 'app-header')
    const brand = el('div', 'brand')
    brand.append(icon('brand', 'brand-mark'))
    const word = el('div', 'brand-copy')
    word.append(el('strong', undefined, 'Exit Drill'), el('span', undefined, 'Help desk exit rehearsal'))
    brand.append(word)
    head.append(brand)
    const meta = el('div', 'header-meta')
    meta.append(el('span', 'tag', 'Synthetic workspace'))
    if (showCase && creds) {
      const caseChip = el('span', 'case-chip')
      caseChip.append(el('span', undefined, 'Case'), el('code', undefined, creds.runId))
      meta.append(caseChip)
    }
    head.append(meta)
    return head
  }

  function renderStart(wrap: HTMLElement) {
    const main = el('main', 'start-shell')
    main.setAttribute('aria-busy', String(busy))
    const intro = el('section', 'start-intro')
    intro.append(
      el('p', 'eyebrow', 'For support leads · Fictional Zendesk exit'),
      el('h1', undefined, 'Can you still open a refund agreement after you cancel Zendesk?'),
      el('p', 'lede', 'Ticket #4821 is a customer refund dispute. Export the fictional inbox, cut access to the old help desk, and see whether the conversation and signed agreement survive. Then rescue linked files and verify the archive offline.'),
    )
    main.append(intro)
    if (busy && activity) {
      const progress = el('p', 'operation-status', activity)
      progress.setAttribute('role', 'status')
      main.append(progress)
    } else if (message) {
      const error = el('p', 'notice error start-notice', message)
      error.setAttribute('role', 'alert')
      main.append(error)
    }

    const layout = el('div', 'start-layout')
    const panel = el('section', 'start-panel')
    const panelHead = el('div', 'start-panel-head')
    const scenarioTitle = el('div')
    scenarioTitle.append(el('p', 'eyebrow', 'Scenario'), el('h2', undefined, 'Refund dispute'))
    panelHead.append(scenarioTitle, el('span', 'scenario-chip', '8 fictional tickets'))
    panel.append(panelHead)
    panel.append(el('p', 'panel-note', 'Ticket #4821 contains a signed refund agreement. A second ticket has a same-name file with a different amount.'))
    panel.append(el('div', 'field-label', 'Choose the refund amount'))
    const row = el('div', 'amount-grid')
    row.setAttribute('role', 'group')
    row.setAttribute('aria-label', 'Start drill with a refund amount')
    for (const preset of PRESET_AMOUNTS) {
      const b = el('button', 'amount-btn', formatUsd(preset))
      b.disabled = busy
      b.onclick = () => startRun(preset)
      row.append(b)
    }
    panel.append(row)
    const rand = el('button', 'btn secondary random-btn', 'Random amount')
    rand.disabled = busy
    rand.onclick = () => startRun(1000 + Math.floor(Math.random() * 400) * 100)
    panel.append(rand)
    panel.append(el('p', 'start-hint', 'Selecting an amount opens the support inbox.'))
    panel.append(el('p', 'privacy-note', 'Synthetic data only. No real help desk is disconnected.'))
    layout.append(panel)

    const guide = el('section', 'drill-guide')
    guide.append(el('p', 'eyebrow', 'The 60-second experiment'), el('h2', undefined, 'What you’ll do'))
    const steps = el('ol', 'drill-steps')
    for (const [title, body] of [
      ['Export tickets', 'Save #4821’s conversation and inspect the agreement. The text is exported; the attachment is only a remote link.'],
      ['Cut access', 'Turn off the old help desk. The ticket stays readable, but the agreement link fails.'],
      ['Rehearse and rescue', 'Save linked files while access exists, cut again, and verify the recovered files in a portable offline archive.'],
    ]) {
      const item = el('li')
      item.append(el('strong', undefined, title), el('p', undefined, body))
      steps.append(item)
    }
    guide.append(steps)
    const proof = el('div', 'proof-note')
    proof.append(el('strong', undefined, 'What this proves'), el('p', undefined, 'An export can look complete while critical attachments are still remote links. A portable archive needs saved copies plus fingerprints to verify them.'))
    guide.append(proof)
    layout.append(guide)
    main.append(layout)

    const secondary = el('section', 'start-secondary')
    const privateCopy = el('div', 'private-entry')
    privateCopy.append(el('strong', undefined, 'Have your own Zendesk export?'), el('p', undefined, 'Inspect supported NDJSON/JSON exports and local attachment files in your browser. Nothing is uploaded.'))
    const privateBtn = el('button', 'btn secondary', 'Check my export privately')
    privateBtn.disabled = busy
    privateBtn.onclick = () => {
      privateOpen = true
      const host = el('div', 'private-host')
      wrap.replaceChildren(host)
      mountPrivateInspector(host, () => { privateOpen = false; stage = 'start'; void render() })
    }
    secondary.append(privateCopy, privateBtn)
    layout.append(secondary)
    main.append(renderSourceNote())
    wrap.append(main)
  }

  function renderSourceNote(compact = false): HTMLElement {
    const box = el('section', 'source-note' + (compact ? ' compact' : ''))
    const copy = el('div', 'source-note-copy')
    copy.append(el('p', 'eyebrow', 'Why links are not backups'))
    copy.append(el('p', 'source-note-lede', 'Zendesk’s own help article says ticket exports contain links to attachments, not the files themselves. When the old help desk goes away, those links can fail with it.'))
    if (sourceEvidence) {
      const quote = el('blockquote', 'source-quote', '“' + sourceEvidence.quote + '”')
      const meta = el('p', 'source-meta', 'Excerpt verified by Firecrawl · checked ' + new Date(sourceEvidence.at).toLocaleString() + ' · saved server-side')
      copy.append(quote, meta)
    } else if (sourceEvidenceLoaded) {
      copy.append(el('p', 'source-meta', 'No saved Firecrawl excerpt is available yet. Read the original Zendesk article.'))
    }
    const link = document.createElement('a')
    link.className = 'source-link'
    link.href = sourceEvidence?.url || 'https://support.zendesk.com/hc/en-us/articles/4408821088282-How-can-I-download-all-attachments-in-a-ticket'
    link.target = '_blank'
    link.rel = 'noreferrer'
    link.textContent = 'Read the Zendesk article ↗'
    copy.append(link)
    box.append(copy)
    return box
  }

  function renderRemoteCheck(check: RemoteCheck): HTMLElement {
    const box = el('section', 'remote-check')
    const heading = check.status === 'unavailable' ? 'Remote check unavailable' : check.label
    const top = el('div', 'remote-head')
    const titles = el('div')
    titles.append(el('p', 'eyebrow', 'Second machine check'), el('h3', undefined, heading))
    const statusText = check.status === 'passed' ? 'Passed'
      : check.status === 'failed' ? 'Failed'
        : check.status === 'running' ? 'Running in Daytona…'
          : 'Unavailable'
    const pill = el('span', 'remote-pill ' + check.status, statusText)
    top.append(titles, pill)
    box.append(top)
    if (!check.isCurrent) box.append(el('p', 'historical', 'Historical run — this result belongs to an earlier revision or artifact.'))
    box.append(el('p', 'status', 'Digest ' + check.artifactDigest.slice(0, 16) + '…'))
    const receiptActions = el('div', 'remote-actions')
    const reportBtn = el('button', 'btn secondary', 'Download verification report')
    reportBtn.onclick = () => {
      downloadJson(`exit-drill-verification-${creds?.runId ?? 'run'}.json`, {
        product: 'Exit Drill',
        caseId: creds?.runId ?? null,
        archive: lastArtifact?.filename ?? null,
        revision: check.revision,
        artifactDigest: check.artifactDigest,
        label: check.label,
        status: check.status,
        startedAt: new Date(check.startedAt).toISOString(),
        finishedAt: check.finishedAt ? new Date(check.finishedAt).toISOString() : null,
        sandboxId: check.sandboxId,
        checks: check.checks,
        attemptedRequests: check.attemptedRequests,
        screenshotUrl: check.screenshotUrl,
        mode: 'Fresh browser offline: Playwright browser-context offline emulation, not sandbox-wide network isolation.',
        limits: 'Synthetic sample with browser-reported results; not a real Zendesk account, identity check, or compliance verification.',
      })
    }
    receiptActions.append(reportBtn)
    if (check.receiptId) {
      const receiptUrl = apiBase.replace(/\/$/, '') + '/receipt/' + check.receiptId
      const receiptLink = document.createElement('a')
      receiptLink.className = 'btn secondary'
      receiptLink.href = receiptUrl
      receiptLink.target = '_blank'
      receiptLink.rel = 'noreferrer'
      receiptLink.textContent = 'Open shareable receipt ↗'
      const copyBtn = el('button', 'btn secondary', 'Copy receipt link')
      copyBtn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(receiptUrl)
          copyBtn.textContent = 'Receipt link copied'
          window.setTimeout(() => { copyBtn.textContent = 'Copy receipt link' }, 1800)
        } catch {
          copyBtn.textContent = receiptUrl
        }
      }
      const copyProof = el('button', 'btn secondary', 'Copy proof summary')
      copyProof.onclick = async () => {
        const proof = `Exit Drill verification ${check.status.toUpperCase()} · Case ${creds?.runId ?? '—'} · Digest ${check.artifactDigest} · Sandbox ${check.sandboxId ?? 'n/a'} · ${receiptUrl}`
        try {
          await navigator.clipboard.writeText(proof)
          copyProof.textContent = 'Proof summary copied'
          window.setTimeout(() => { copyProof.textContent = 'Copy proof summary' }, 1800)
        } catch {
          copyProof.textContent = proof
        }
      }
      receiptActions.append(receiptLink, copyBtn, copyProof)
    }
    box.append(receiptActions)
    const meta = el('dl', 'receipt-meta')
    for (const [term, value] of [
      ['Case ID', creds?.runId ?? '—'],
      ['Artifact digest', check.artifactDigest],
      ['Sandbox', check.sandboxId ?? 'not recorded'],
      ['Started', new Date(check.startedAt).toISOString()],
      ['Finished', check.finishedAt ? new Date(check.finishedAt).toISOString() : 'still running'],
    ]) {
      const row = el('div')
      row.append(el('dt', undefined, term), el('dd', undefined, value))
      meta.append(row)
    }
    box.append(meta)
    if (check.error) box.append(el('p', 'message', check.error))
    if (check.checks.length) {
      const ul = el('ul', 'checks')
      for (const c of check.checks) {
        const li = el('li', c.ok ? 'ok' : 'bad')
        li.append(el('span', 'check-mark', c.ok ? 'PASS' : 'FAIL'), el('span', 'check-name', c.name), c.detail ? el('span', 'check-detail', c.detail) : el('span', 'check-detail', ''))
        ul.append(li)
      }
      box.append(ul)
    }
    if (check.attemptedRequests.length) {
      box.append(el('p', 'message', 'Attempted external requests: ' + check.attemptedRequests.join(', ')))
    }
    if (check.screenshotUrl) {
      const details = el('details', 'screenshot-details')
      details.append(el('summary', undefined, 'View screenshot from the clean offline browser context'))
      const figure = el('figure', 'screenshot-frame')
      const img = document.createElement('img')
      img.src = check.screenshotUrl
      img.alt = 'Fresh browser offline check screenshot'
      img.className = 'screenshot'
      figure.append(img, el('figcaption', undefined, 'Screenshot from the clean offline browser context'))
      details.append(figure)
      box.append(details)
    }
    box.append(el('p', 'muted', 'Fresh browser offline uses browser emulation in a clean context, not sandbox-wide network isolation.'))
    return box
  }

  function renderFinalVerdict(
    c: ReturnType<typeof counts>,
    artifact: { revision: number; digest: string; filename: string },
    run: RunCredentials,
  ): HTMLElement {
    const box = el('section', 'final-verdict')
    box.setAttribute('aria-labelledby', 'final-verdict-title')
    box.append(el('p', 'eyebrow', 'Archive downloaded · Final verdict'))
    box.append(el('h3', 'verdict-title', 'A ticket export alone was not enough.'))
    box.querySelector('.verdict-title')!.id = 'final-verdict-title'

    const recovered = c.matched + c.unverified + c.differs
    const stats = el('div', 'verdict-stats')
    for (const [value, label] of [
      [`${recovered} of ${c.uniqueAttachments}`, 'unique files have readable copies'],
      [String(c.matched), 'match the manifest fingerprint'],
      [String(c.missing + c.unverified + c.differs), 'need attention'],
    ]) {
      const item = el('div', 'verdict-stat')
      item.append(el('strong', undefined, value), el('span', undefined, label))
      stats.append(item)
    }
    box.append(stats)

    if (exportSummary) {
      const s = exportSummary
      box.append(el('p', 'before-rescue', `Before rescue, the export had ${s.attachmentReferences} attachment references across ${s.uniqueAttachments} unique files: ${s.matched} matched, ${s.linkOnly} link only, ${s.missing} missing, ${s.unverified} unverified, and ${s.differs} differs.`))
    }
    const proof = el('p', 'verdict-proof')
    proof.append(el('strong', undefined, 'What this proves: '), el('span', undefined, 'The ticket export preserved conversations, but not every attachment. Saving linked files and checking their fingerprints produced a portable archive whose contents can be verified offline.'))
    box.append(proof)

    const meta = el('dl', 'verdict-meta')
    for (const [term, value] of [['Archive', artifact.filename], ['Case ID', run.runId], ['SHA-256 digest', artifact.digest]]) {
      const row = el('div')
      row.append(el('dt', undefined, term))
      const definition = el('dd')
      definition.append(el('code', undefined, value))
      row.append(definition)
      meta.append(row)
    }
    box.append(meta)
    box.append(el('p', 'verdict-limits', 'Limits: this is a synthetic sample with browser-reported results—not a real Zendesk account, identity check, or compliance verification.'))
    return box
  }

  async function render() {
    await recomputeStatuses()
    root.replaceChildren()
    const wrap = el('div', 'flow')

    if (stage === 'start') {
      wrap.append(header(false))
      renderStart(wrap)
      root.append(wrap)
      return
    }

    wrap.append(header(true))
    if (!exportData) { root.append(wrap); return }

    const stageCopy = STAGE_COPY[stage]
    const main = el('main', 'workspace-shell')
    main.setAttribute('aria-busy', String(busy))
    const c = counts()

    const scenario = el('section', 'scenario-strip')
    const scenarioCopy = el('p', 'scenario-copy')
    scenarioCopy.append(el('strong', undefined, 'Leaving a fictional help desk'), el('span', undefined, 'Ticket #4821 is a refund dispute; its signed agreement is only a remote link until you save it.'))
    const scenarioIds = el('div', 'scenario-identifiers')
    const sourceState = el('span', 'source-state ' + (remoteLive() ? 'online' : 'offline'))
    sourceState.append(el('span', 'source-dot'), el('span', undefined, remoteLive() ? 'Source online' : 'Source offline'))
    scenarioIds.append(sourceState, el('span', 'amount-chip', formatUsd(amount) + ' refund'))
    const scenarioCase = el('span', 'scenario-case')
    scenarioCase.append(el('span', undefined, 'Case'), el('code', undefined, creds?.runId ?? ''))
    scenarioIds.append(scenarioCase)
    scenario.append(scenarioCopy, scenarioIds)
    main.append(scenario)

    const top = el('section', 'workspace-top')
    const summary = el('div', 'run-summary')
    const titleRow = el('div', 'run-title-row')
    titleRow.append(el('span', 'run-label', 'Live rehearsal'))
    summary.append(titleRow)
    summary.append(el('h2', undefined, stageCopy.title))
    summary.append(el('p', undefined, stageCopy.help))
    top.append(summary)

    const controls = el('div', 'run-actions')
    const addBtn = (label: string, cls: string, fn: () => void, disabled = false) => {
      const b = el('button', 'btn ' + cls, label)
      b.disabled = disabled || busy
      b.onclick = fn
      controls.append(b)
    }
    if (stage === 'inbox') addBtn('Export tickets', 'primary', doExport)
    if (stage === 'exported') addBtn('Cut access', 'primary', doCut)
    if (stage === 'cut') addBtn('Rehearse again', 'primary', doRehearse)
    if (stage === 'inbox') addBtn('Save linked files', 'secondary', doSaveLinked)
    if (stage === 'rescued') addBtn('Cut access', 'primary', doCut)
    if (stage === 'rescued') addBtn('Download archive', 'secondary', doDownload)
    if (stage === 'cut2') addBtn('Download archive', 'primary', doDownload)
    if (stage === 'cut2') addBtn('Rehearse again', 'secondary', doRehearse)
    if (stage === 'rescued' || stage === 'cut2') {
      addBtn('Run fresh browser offline check', 'secondary', doRemoteCheck, !lastArtifact)
    }
    if (busy && activity) {
      const progress = el('span', 'run-progress', activity)
      progress.setAttribute('role', 'status')
      controls.append(progress)
    }
    top.append(controls)
    main.append(top)

    const stepper = el('ol', 'stepper')
    for (const s of STEPS) {
      const state = s.n < stageCopy.step ? 'done' : s.n === stageCopy.step ? 'current' : 'upcoming'
      const li = el('li', 'step ' + state)
      if (state === 'current') li.setAttribute('aria-current', 'step')
      li.append(el('span', 'step-num', state === 'done' ? '✓' : String(s.n)), el('span', 'step-label', s.label))
      stepper.append(li)
    }
    main.append(stepper)

    const narrative = el('section', 'stage-narrative ' + stageCopy.tone)
    narrative.setAttribute('aria-live', 'polite')
    narrative.append(el('p', 'eyebrow', stageCopy.noticeTitle))
    narrative.append(el('h3', undefined, stageOutcome(stage, c)))
    narrative.append(el('p', 'narrative-detail', stageCopy.notice))
    const narrativeNext = el('p', 'narrative-next')
    narrativeNext.append(el('strong', undefined, 'Next: '), el('span', undefined, stageCopy.next))
    narrative.append(narrativeNext)
    main.append(narrative)

    if (lastArtifact && creds) main.append(renderFinalVerdict(c, lastArtifact, creds))

    if (message) {
      const notice = el('p', 'notice', message)
      notice.setAttribute('role', 'status')
      main.append(notice)
    }
    if (remoteCheck) main.append(renderRemoteCheck(remoteCheck))

    if (stage === 'inbox' || stage === 'rescued') {
      const exp = el('section', 'experiments')
      const expHead = el('div', 'exp-head')
      expHead.append(el('strong', undefined, 'Failure experiments'), el('span', undefined, 'Introduce a missing or altered file before saving.'))
      exp.append(expHead)
      const expGrid = el('div', 'exp-grid')
      const l1 = el('label', 'toggle-card')
      const cb1 = document.createElement('input'); cb1.type = 'checkbox'; cb1.checked = leaveBehind; cb1.disabled = busy
      cb1.onchange = () => { leaveBehind = cb1.checked; render() }
      const t1 = el('span')
      t1.append(el('strong', undefined, 'Leave this file behind (A)'), el('small', undefined, 'Both #4821 and #4827 lose the agreement.'))
      l1.append(cb1, t1)
      const l2 = el('label', 'toggle-card')
      const cb2 = document.createElement('input'); cb2.type = 'checkbox'; cb2.checked = alterA; cb2.disabled = busy
      cb2.onchange = () => { alterA = cb2.checked; render() }
      const t2 = el('span')
      t2.append(el('strong', undefined, 'Alter a copy of A by one byte'), el('small', undefined, 'The original stays intact; the copy should fail its check.'))
      l2.append(cb2, t2)
      expGrid.append(l1, l2)
      exp.append(expGrid)
      main.append(exp)
    }

    const workspaceNav = el('nav', 'workspace-nav')
    workspaceNav.setAttribute('aria-label', 'Workspace panels')
    for (const [view, label] of [['inbox', 'Inbox'], ['conversation', 'Conversation'], ['evidence', 'Evidence']] as const) {
      const tab = el('button', 'workspace-tab' + (workspaceView === view ? ' active' : ''), label)
      tab.type = 'button'
      tab.setAttribute('aria-pressed', String(workspaceView === view))
      tab.setAttribute('aria-controls', view + '-panel')
      tab.onclick = () => { workspaceView = view; void render() }
      workspaceNav.append(tab)
    }
    main.append(workspaceNav)

    const grid = el('div', 'grid workspace-grid')
    grid.dataset.view = workspaceView
    const list = el('aside', 'tickets panel')
    list.id = 'inbox-panel'
    const listHead = el('div', 'panel-title-row')
    const ticketTotal = exportData.tickets.length
    listHead.append(el('h3', undefined, 'Inbox'), el('span', 'count-pill', ticketTotal + ' tickets'))
    list.append(listHead)
    const listCount = listHead.querySelector<HTMLElement>('.count-pill')!
    const searchWrap = el('div', 'search-wrap')
    searchWrap.append(icon('search', 'search-icon'))
    const search = document.createElement('input')
    search.type = 'search'; search.placeholder = 'Search tickets'; search.setAttribute('aria-label', 'Search tickets')
    search.setAttribute('aria-controls', 'ticket-list')
    search.value = ticketQuery
    searchWrap.append(search)
    list.append(searchWrap)
    const ul = el('ul', 'ticket-list')
    ul.id = 'ticket-list'
    for (const t of exportData.tickets) {
      const li = el('li')
      li.dataset.search = ('#' + t.id + ' ' + t.subject).toLowerCase()
      const b = el('button', t.id === selectedTicket ? 'ticket-btn current' : 'ticket-btn')
      if (t.id === selectedTicket) b.setAttribute('aria-current', 'true')
      const copy = el('span', 'ticket-copy')
      copy.append(el('strong', undefined, '#' + t.id), el('span', 'sub', t.subject))
      b.append(copy)
      if (t.attachments.length) b.append(el('span', 'attach-count', String(t.attachments.length)))
      b.onclick = () => { selectedTicket = t.id; selectedRef = null; workspaceView = 'conversation'; render() }
      li.append(b); ul.append(li)
    }
    const emptySearch = el('p', 'ticket-search-empty')
    emptySearch.setAttribute('role', 'status')
    const updateSearch = () => {
      const query = ticketQuery.trim().toLowerCase()
      let visible = 0
      for (const item of Array.from(ul.children) as HTMLLIElement[]) {
        const matches = !query || (item.dataset.search ?? '').includes(query)
        item.hidden = !matches
        if (matches) visible++
      }
      listCount.textContent = query ? `${visible} of ${ticketTotal}` : `${ticketTotal} tickets`
      emptySearch.textContent = query ? `No tickets match “${ticketQuery.trim()}”.` : ''
      emptySearch.hidden = visible !== 0
    }
    search.oninput = () => { ticketQuery = search.value; updateSearch() }
    list.append(ul, emptySearch)
    updateSearch()
    grid.append(list)

    const pane = el('section', 'conversation panel')
    pane.id = 'conversation-panel'
    const ticket = exportData.tickets.find(t => t.id === selectedTicket)
    if (ticket) {
      const ticketHead = el('div', 'ticket-head')
      const ticketTitle = el('div')
      ticketTitle.append(el('p', 'eyebrow', 'Ticket #' + ticket.id), el('h2', undefined, ticket.subject))
      ticketHead.append(ticketTitle, el('span', 'synthetic-chip', 'Fictional record'))
      pane.append(ticketHead)
      pane.append(el('p', 'text', ticket.text))
      const attachmentsBlock = el('div', 'attachments-block')
      const attLabel = el('div', 'section-label')
      attLabel.append(el('span', undefined, 'Attachments'), el('span', 'count-pill', String(ticket.attachments.length)))
      attachmentsBlock.append(attLabel)
      if (!ticket.attachments.length) {
        attachmentsBlock.append(el('p', 'empty-inline', 'No attachment on this ticket.'))
      }
      for (const ref of ticket.attachments) {
        const id = ref.attachmentId as AttachmentId
        const status = statuses.get(id) ?? 'missing'
        const isSelected = selectedRef?.ticketId === ticket.id && selectedRef?.attachmentId === id
        const row = el('button', 'file-row' + (isSelected ? ' selected' : ''))
        row.setAttribute('aria-pressed', String(isSelected))
        row.append(icon('file', 'file-icon'))
        const fileCopy = el('span', 'file-copy')
        fileCopy.append(el('span', 'fname', ref.filename), el('span', 'file-meta', ref.local != null ? 'Local copy in export' : ref.url ? 'Remote reference' : 'No copy in export'))
        row.append(fileCopy, badge(status), icon('arrow', 'row-arrow'))
        row.onclick = () => { selectedRef = { ticketId: ticket.id, attachmentId: id }; workspaceView = 'evidence'; render() }
        attachmentsBlock.append(row)
      }
      pane.append(attachmentsBlock)
    }
    grid.append(pane)

    const panel = el('aside', 'evidence panel')
    panel.id = 'evidence-panel'
    const evHead = el('div', 'panel-title-row')
    evHead.append(el('h3', undefined, 'Evidence'))
    if (selectedRef) {
      const selectedStatus = statuses.get(selectedRef.attachmentId) ?? 'missing'
      evHead.append(badge(selectedStatus))
    }
    panel.append(evHead)
    if (selectedRef) {
      const id = selectedRef.attachmentId
      const ref = exportData.tickets.flatMap(t => t.attachments).find(r => r.attachmentId === id)
      const bytes = available[id]
      const status = statuses.get(id) ?? 'missing'
      const fileCard = el('div', 'evidence-file')
      fileCard.append(icon('file', 'file-icon'))
      const fc = el('div')
      fc.append(el('strong', 'fname', ref?.filename ?? id), el('span', 'file-meta', ref?.url ? 'Remote reference' : 'Local copy only'))
      fileCard.append(fc)
      panel.append(fileCard)
      const statusNote = el('div', 'status-note ' + status)
      const statusCopy = el('div', 'status-copy')
      statusCopy.append(el('p', undefined, STATUS_HELP[status]), el('p', 'status-impact', STATUS_IMPACT[status]))
      statusNote.append(icon(status === 'matched' ? 'shield' : 'alert', 'status-icon'), statusCopy)
      panel.append(statusNote)
      if (ref && (stage === 'rescued' || stage === 'cut2')) {
        const original = originalStatuses.get(id) ?? 'missing'
        const originalCopy = original === 'matched' ? 'Saved copy matches baseline.'
          : original === 'differs' ? 'Saved copy differs from baseline.'
            : original === 'unverified' ? 'Local copy, no historical fingerprint.'
              : original === 'link-only' ? 'Remote link only — no saved bytes.'
                : 'No copy in the export.'
        const rescuedCopy = status === 'matched' ? 'Rescued copy opens and matches baseline.'
          : status === 'differs' ? 'Rescued copy differs from baseline.'
            : status === 'unverified' ? 'Rescued copy is present, unverified.'
              : status === 'link-only' ? 'Still a remote link only.'
                : 'No readable copy in the rescued archive.'
        const compare = el('div', 'compare-panel')
        compare.append(el('div', 'section-label', 'Original export vs rescued archive'))
        const compareGrid = el('div', 'compare-grid')
        const origCard = el('div', 'compare-card original ' + original)
        origCard.append(el('span', 'compare-kicker', 'Original export'), badge(original), el('p', undefined, originalCopy))
        const rescuedCard = el('div', 'compare-card rescued ' + status)
        rescuedCard.append(el('span', 'compare-kicker', 'Rescued archive'), badge(status), el('p', undefined, rescuedCopy))
        compareGrid.append(origCard, rescuedCard)
        compare.append(compareGrid)
        panel.append(compare)
      }
      if (bytes) {
        const previewWrap = el('div', 'preview-wrap')
        previewWrap.append(el('div', 'section-label', 'Recovered bytes'))
        previewWrap.append(el('pre', 'preview', new TextDecoder().decode(bytes)))
        panel.append(previewWrap)
      } else {
        let failTitle = 'No readable copy exists in the archive.'
        let failBody = 'The source cannot provide this attachment, and no saved bytes are available.'
        let pending = false
        if (status === 'link-only') {
          failTitle = 'The source is online, but no copy is saved.'
          failBody = 'The archive contains only a remote reference. Save linked files before leaving the old help desk.'
          pending = true
        } else if (status === 'missing' && !remoteLive()) {
          failTitle = 'The file is still in the old help desk.'
          failBody = 'This is the failure the rehearsal is testing for: the ticket survived, but its attachment did not.'
        }
        const fail = el('div', 'fail-panel' + (pending ? ' pending' : ''))
        fail.append(icon('alert', 'fail-icon'), el('strong', undefined, failTitle), el('p', undefined, failBody))
        panel.append(fail)
      }
    } else {
      const empty = el('div', 'empty-state')
      empty.append(icon('file', 'empty-icon'), el('strong', undefined, 'Select an attachment'), el('p', undefined, 'Choose a file in the conversation to inspect its source, status, and recovered bytes.'))
      panel.append(empty)
      const legend = el('div', 'legend')
      legend.append(el('div', 'section-label', 'Status key'))
      for (const s of ['matched', 'link-only', 'missing', 'unverified', 'differs'] as RefStatus[]) {
        const row = el('div', 'legend-row')
        row.append(badge(s), el('span', undefined, STATUS_HELP[s]))
        legend.append(row)
      }
      panel.append(legend)
    }
    grid.append(panel)
    main.append(grid)

    const statusBar = el('section', 'status-bar')
    const statusLabel = el('div', 'status-label')
    statusLabel.append(icon('shield', 'status-bar-icon'), el('strong', undefined, 'Archive status'))
    statusBar.append(statusLabel)
    statusBar.append(el('p', 'counts', `${c.readableTickets} readable tickets · ${c.attachmentReferences} references · ${c.uniqueAttachments} unique files · ${c.matched} matched · ${c.linkOnly} link only · ${c.missing} missing · ${c.unverified} unverified`))
    main.append(statusBar)
    main.append(renderSourceNote(true))

    wrap.append(main)
    root.append(wrap)
  }

  async function startRun(cents: number) {
    busy = true; message = ''; activity = 'Opening the fictional inbox…'
    await render()
    try {
      amount = cents
      creds = await api.createRun(cents)
      exportData = await api.getExport(creds)
      manifest = await api.getManifest(creds)
      available = {}
      stage = 'inbox'
      selectedTicket = 4821; selectedRef = null; workspaceView = 'conversation'; leaveBehind = false; alterA = false; ticketQuery = ''
      lastArtifact = null; remoteCheck = null; exportSummary = null
      logInfo('rehearsal_started', { amountCents: cents, caseId: creds.runId })
    } catch (e) {
      message = e instanceof Error ? 'Could not start the rehearsal. ' + e.message : 'Could not start the rehearsal.'
    } finally { busy = false; activity = ''; await render() }
  }

  async function doExport() {
    if (!creds || !exportData) return
    busy = true; message = ''; activity = 'Exporting ticket text…'
    await render()
    try {
      available = {}
      for (const t of exportData.tickets) {
        for (const ref of t.attachments) {
          if (ref.local != null) available[ref.attachmentId as AttachmentId] = new TextEncoder().encode(ref.local)
        }
      }
      stage = 'exported'
      await rememberExportSummary()
    } finally { busy = false; activity = ''; await render() }
  }

  async function doCut() {
    if (!creds) return
    busy = true; message = ''; activity = stage === 'rescued' ? 'Cutting source access again…' : 'Cutting source access…'
    await render()
    try {
      const result = await api.cut(creds)
      creds.revision = result.revision
      logInfo('source_access_cut', { caseId: creds.runId, revision: result.revision })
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
    } finally { busy = false; activity = ''; await render() }
  }

  async function doRehearse() {
    if (!creds) return
    busy = true; message = ''; activity = 'Opening a fresh rehearsal…'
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
      stage = 'inbox'; selectedRef = null; workspaceView = 'conversation'; leaveBehind = false; alterA = false; ticketQuery = ''
      await rememberExportSummary()
      lastArtifact = null; remoteCheck = null
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not reset the run.'
    } finally { busy = false; activity = ''; await render() }
  }

  function newJobId(): string {
    return 'cap_' + Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, '0')).join('')
  }

  async function doSaveLinked() {
    if (!creds || !exportData) return
    busy = true; message = ''; activity = 'Saving linked files and checking fingerprints…'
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
    } finally { busy = false; activity = ''; await render() }
  }

  async function doDownload() {
    if (!creds || !exportData) return
    busy = true; message = ''; activity = 'Building the portable archive…'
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
      logInfo('archive_downloaded', { caseId: creds.runId, digest: reader.digest })
      message = `Downloaded ${reader.filename}. Review the final verdict above.`
      try {
        await api.saveArtifact(creds, creds.revision, reader.digest, reader.html)
      } catch {
        // Local fallback servers may not store artifacts; the download still works.
      }
    } catch (e) {
      message = e instanceof Error ? e.message : 'Could not build the reader.'
    } finally { busy = false; activity = ''; await render() }
  }

  async function doRemoteCheck() {
    if (!creds || !lastArtifact) return
    busy = true; message = ''; activity = 'Running the fresh browser offline check…'
    await render()
    try {
      remoteCheck = await api.runRemoteCheck(creds, lastArtifact.revision, lastArtifact.digest)
      if (!remoteCheck) message = 'Remote check unavailable.'
    } catch (e) {
      remoteCheck = null
      message = e instanceof Error && /Remote check unavailable/.test(e.message)
        ? e.message
        : 'Remote check unavailable: ' + (e instanceof Error ? e.message : 'could not reach runner.')
    } finally { busy = false; activity = ''; await render() }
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

  void api.getSourceEvidence().then(evidence => {
    sourceEvidence = evidence
    sourceEvidenceLoaded = true
    if (stage === 'start' && !privateOpen) void render()
  }).catch(() => { sourceEvidenceLoaded = true })

  render()
  return {}
}
