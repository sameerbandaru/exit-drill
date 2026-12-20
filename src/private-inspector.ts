// Private export inspector UI. Everything runs in the browser; nothing is
// uploaded. Files are read locally in a worker and never sent anywhere.

import {
  EXPORT_LIMITS,
  ExportCancelledError,
  inspectExport,
  parseExport,
  type LocalFile,
} from './export-inspector'
import { parseExportFile, type WorkerParseHandle } from './export-worker-client'

const MAX_LOCAL_FILES = 100
const MAX_LOCAL_BYTES = 50_000_000

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag)
  if (cls) n.className = cls
  if (text != null) n.textContent = text
  return n
}

async function hashFile(file: File): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

async function hashText(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

export function mountPrivateInspector(root: HTMLElement, onBack?: () => void) {
  root.replaceChildren()
  const wrap = el('div', 'private')
  const top = el('div', 'private-top')
  const brand = el('div', 'private-brand')
  brand.innerHTML = '<span class="icon" aria-hidden="true"><svg viewBox="0 0 32 32"><path fill="currentColor" d="M0 0h23v7H7v18h16v7H0zM10 13h12V8l10 8-10 8v-5H10z"/></svg></span>'
  brand.append(document.createTextNode('Exit Drill'))
  const back = el('button', 'btn secondary', 'Back to drill')
  back.onclick = () => { if (onBack) onBack() }
  top.append(brand, back)
  wrap.append(top)

  const card = el('div', 'private-card')
  card.append(el('p', 'eyebrow', 'Private check · This device only'))
  card.append(el('h2', undefined, 'Check my export privately'))
  card.append(el('p', 'muted', 'Runs in your browser. Nothing is uploaded. Supported: Zendesk NDJSON (one ticket object per line) and JSON ticket arrays or { tickets: [...] } objects covered by the fixtures. Unsupported records and malformed lines are counted. A downloaded report contains filenames and hashes, so keep it private.'))

  const exportInput = document.createElement('input')
  exportInput.type = 'file'
  exportInput.accept = '.ndjson,.json,.txt'
  const filesInput = document.createElement('input')
  filesInput.type = 'file'
  filesInput.multiple = true
  const manifestInput = document.createElement('input')
  manifestInput.type = 'file'
  manifestInput.accept = '.json'

  const mk = (label: string, input: HTMLInputElement, hint: string) => {
    const l = el('label', 'field')
    l.append(el('span', 'field-label', label), input, el('span', 'field-hint', hint))
    return l
  }
  card.append(mk('1. Ticket export (NDJSON or JSON)', exportInput, 'Up to 50 MB. Parsed on this device in bounded chunks.'))
  card.append(mk('2. Attachment folder (optional)', filesInput, 'Up to 100 unpacked files and 50 MB total. Matched by attachment ID, never by filename alone.'))
  card.append(mk('3. Prior manifest (optional)', manifestInput, 'JSON map of attachment ID or filename to SHA-256. Without one, a new hash is only a baseline for later.'))

  const actions = el('div', 'actions')
  const run = el('button', 'btn primary', 'Inspect export')
  const sampleBtn = el('button', 'btn secondary', 'Try a sample export')
  const cancel = el('button', 'btn secondary', 'Cancel')
  cancel.hidden = true
  actions.append(run, sampleBtn, cancel)
  const reportBtn = el('button', 'btn secondary', 'Save report')
  reportBtn.hidden = true
  const status = el('p', 'status')
  const out = el('div', 'report')
  card.append(actions, reportBtn, status, out)
  wrap.append(card)
  root.append(wrap)

  let lastReport: ReturnType<typeof inspectExport> | null = null
  let activeHandle: WorkerParseHandle | null = null
  let cancelRequested = false

  cancel.onclick = () => {
    cancelRequested = true
    activeHandle?.cancel()
  }

  sampleBtn.onclick = async () => {
    status.textContent = 'Loading a synthetic sample…'
    out.replaceChildren()
    reportBtn.hidden = true
    lastReport = null
    sampleBtn.disabled = true
    run.disabled = true
    try {
      const agreementA = 'REFUND AGREEMENT | Ticket #4821\nSynthetic record for Exit Drill\nRefund amount: $25.00\n'
      const agreementB = 'REFUND AGREEMENT | Ticket #4822\nSynthetic record for Exit Drill\nRefund amount: $125.00\n'
      const sample = [
        JSON.stringify({ id: 4821, subject: 'Refund dispute', description: 'Customer asks what refund was signed off.', attachments: [{ id: 9001, file_name: 'refund-agreement.txt', content_url: 'https://support.invalid/9001' }] }),
        JSON.stringify({ id: 4822, subject: 'Refund request', description: 'A second ticket with the same filename.', attachments: [{ id: 9002, file_name: 'refund-agreement.txt', content_url: 'https://support.invalid/9002' }] }),
        JSON.stringify({ id: 4823, subject: 'Invoice question', description: 'No local copy exists.', attachments: [{ id: 9003, file_name: 'invoice-4823.txt', content_url: null }] }),
      ].join('\n')
      const parsed = parseExport(sample)
      const hashA = await hashText(agreementA)
      const hashB = await hashText(agreementB)
      const localFiles: LocalFile[] = [
        { name: '9001-refund-agreement.txt', size: agreementA.length, hash: hashA },
        { name: '9002-refund-agreement.txt', size: agreementB.length, hash: hashB },
      ]
      const report = inspectExport(parsed, localFiles, { '9001': hashA, '9002': await hashText('altered baseline') })
      lastReport = report
      renderReport(report, out)
      reportBtn.hidden = false
      status.textContent = 'Sample loaded. Nothing left this browser.'
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'Could not load the sample.'
    } finally {
      sampleBtn.disabled = false
      run.disabled = false
    }
  }

  run.onclick = async () => {
    status.textContent = ''
    out.replaceChildren()
    reportBtn.hidden = true
    cancelRequested = false
    const expFile = exportInput.files?.[0]
    if (!expFile) { status.textContent = 'Choose a ticket export first.'; return }
    if (expFile.size > EXPORT_LIMITS.maxBytes) {
      status.textContent = 'Export is larger than 50 MB; split it first.'
      return
    }
    const localFilesChosen = Array.from(filesInput.files ?? [])
    if (localFilesChosen.length > MAX_LOCAL_FILES) {
      status.textContent = `Choose at most ${MAX_LOCAL_FILES} local attachment files.`
      return
    }
    const localBytes = localFilesChosen.reduce((sum, f) => sum + f.size, 0)
    if (localBytes > MAX_LOCAL_BYTES) {
      status.textContent = 'The local attachment files total more than 50 MB.'
      return
    }

    run.disabled = true
    cancel.hidden = false
    status.textContent = 'Reading the export…'
    try {
      const handle = parseExportFile(
        expFile,
        { ...EXPORT_LIMITS },
        bytes => {
          if (!cancelRequested) status.textContent = `Reading the export… ${Math.round(bytes / 1024)} KB`
        },
      )
      activeHandle = handle
      const parsed = await handle.promise
      activeHandle = null
      if (cancelRequested) throw new ExportCancelledError()

      const localFiles: LocalFile[] = []
      for (const f of localFilesChosen) {
        if (cancelRequested) throw new ExportCancelledError()
        localFiles.push({ name: f.name, size: f.size, hash: await hashFile(f) })
      }
      if (cancelRequested) throw new ExportCancelledError()

      let prior: Record<string, string> = {}
      const mf = manifestInput.files?.[0]
      if (mf) {
        try { prior = JSON.parse(await mf.text()) as Record<string, string> } catch { status.textContent = 'Prior manifest was not valid JSON; ignoring it.' }
      }
      if (cancelRequested) throw new ExportCancelledError()

      const report = inspectExport(parsed, localFiles, prior)
      lastReport = report
      renderReport(report, out)
      reportBtn.hidden = false
      status.textContent = parsed.errors.length ? parsed.errors.join(' ') : 'Done. Nothing left this browser.'
    } catch (e) {
      if (e instanceof ExportCancelledError || cancelRequested) {
        status.textContent = 'Cancelled. Nothing was uploaded.'
        reportBtn.hidden = true
        lastReport = null
      } else {
        status.textContent = e instanceof Error ? e.message : 'Could not inspect the export.'
      }
    } finally {
      activeHandle = null
      cancel.hidden = true
      run.disabled = false
    }
  }

  reportBtn.onclick = () => {
    if (!lastReport) return
    const blob = new Blob([JSON.stringify(lastReport, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'exit-drill-private-report.json'
    document.body.append(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

function renderReport(report: ReturnType<typeof inspectExport>, out: HTMLElement) {
  const c = report.counts
  out.append(el('p', 'counts', `${c.tickets} tickets · ${c.references} references · ${c.uniqueAttachments} unique files · ${c.matched} matched · ${c.differs} differs · ${c.unverified} unverified · ${c.missing} missing · ${c.linkOnly} link only · ${c.ambiguous} ambiguous`))
  if (report.parse.malformedLines || report.parse.unknownRecords || report.parse.omittedComments) {
    out.append(el('p', 'muted', `Parse: ${report.parse.malformedLines} malformed lines, ${report.parse.unknownRecords} unknown records, ${report.parse.omittedComments} tickets with omitted comments.`))
  }
  const table = el('table')
  const thead = el('thead')
  const head = el('tr')
  for (const h of ['Ticket', 'File', 'Status', 'Associated by', 'Hash']) head.append(el('th', undefined, h))
  thead.append(head)
  table.append(thead)
  const tbody = el('tbody')
  table.append(tbody)
  for (const t of report.tickets) {
    for (const r of t.refs) {
      const tr = el('tr')
      tr.append(
        el('td', undefined, '#' + t.id),
        el('td', undefined, r.filename),
        el('td', 'badge ' + r.status, r.status),
        el('td', undefined, r.association),
        el('td', 'hash', r.hash ? r.hash.slice(0, 16) + '…' : '—'),
      )
      tbody.append(tr)
    }
  }
  out.append(table)
  if (report.rescue.length) {
    out.append(el('h3', undefined, 'Rescue list (not matched)'))
    const ul = el('ul')
    for (const r of report.rescue) ul.append(el('li', undefined, `#${r.ticketId} ${r.filename} — ${r.status}`))
    out.append(ul)
  }
}
