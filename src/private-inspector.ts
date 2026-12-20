// Private export inspector UI. Everything runs in the browser; nothing is
// uploaded. Files are read locally and never sent anywhere.

import { inspectExport, parseExport, type LocalFile } from './export-inspector'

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

export function mountPrivateInspector(root: HTMLElement) {
  root.replaceChildren()
  const wrap = el('div', 'private')
  wrap.append(el('h2', undefined, 'Check my export privately'))
  wrap.append(el('p', 'muted', 'Runs in your browser. Nothing is uploaded. Supported: Zendesk NDJSON and the JSON ticket export forms covered by the fixtures. A downloaded report contains filenames and hashes, so keep it private.'))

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
  wrap.append(mk('1. Ticket export (NDJSON or JSON)', exportInput, 'The file Zendesk gave you. Parsed on this device.'))
  wrap.append(mk('2. Attachment folder (optional)', filesInput, 'Unpacked files. Matched by attachment ID, never by filename alone.'))
  wrap.append(mk('3. Prior manifest (optional)', manifestInput, 'JSON map of attachment ID or filename to SHA-256. Without one, a new hash is only a baseline for later.'))

  const run = el('button', 'primary', 'Inspect export')
  const reportBtn = el('button', 'secondary', 'Save report')
  reportBtn.hidden = true
  const status = el('p', 'status')
  const out = el('div', 'report')
  wrap.append(run, reportBtn, status, out)
  root.append(wrap)

  let lastReport: ReturnType<typeof inspectExport> | null = null

  run.onclick = async () => {
    status.textContent = ''
    out.replaceChildren()
    reportBtn.hidden = true
    const expFile = exportInput.files?.[0]
    if (!expFile) { status.textContent = 'Choose a ticket export first.'; return }
    if (expFile.size > 50_000_000) { status.textContent = 'Export is larger than 50 MB; split it first.'; return }
    run.disabled = true
    status.textContent = 'Reading the export…'
    try {
      const text = await expFile.text()
      const parsed = parseExport(text)

      const localFiles: LocalFile[] = []
      for (const f of Array.from(filesInput.files ?? [])) {
        if (f.size > 50_000_000) continue
        localFiles.push({ name: f.name, size: f.size, hash: await hashFile(f) })
      }

      let prior: Record<string, string> = {}
      const mf = manifestInput.files?.[0]
      if (mf) {
        try { prior = JSON.parse(await mf.text()) as Record<string, string> } catch { status.textContent = 'Prior manifest was not valid JSON; ignoring it.' }
      }

      const report = inspectExport(parsed, localFiles, prior)
      lastReport = report
      renderReport(report, out)
      reportBtn.hidden = false
      status.textContent = parsed.errors.length ? parsed.errors.join(' ') : 'Done. Nothing left this browser.'
    } catch (e) {
      status.textContent = e instanceof Error ? e.message : 'Could not inspect the export.'
    } finally {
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
  const head = el('tr')
  for (const h of ['Ticket', 'File', 'Status', 'Associated by', 'Hash']) head.append(el('th', undefined, h))
  table.append(head)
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
      table.append(tr)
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
