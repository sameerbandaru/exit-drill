// Builds the portable, single-file HTML reader for a run.
// No remote assets, fonts, scripts or runtime requests: everything is inline.

import type { AttachmentId, Fixture, Inspection, RefStatus } from './fixture'
import { sha256 } from './fixture'

export type ReaderFile = {
  id: AttachmentId
  filename: string
  status: RefStatus
  sha256: string | null
  bytes: number | null
  /** UTF-8 text for text/plain previews, or null. */
  text: string | null
  /** Base64 for non-text downloads, or null. */
  base64: string | null
}

export type ReaderData = {
  version: 1
  caseId: string
  counts: Inspection['counts']
  tickets: { id: number; subject: string; text: string; attachments: AttachmentId[] }[]
  files: ReaderFile[]
}

export type ReaderArtifact = {
  caseId: string
  digest: string
  filename: string
  html: string
}

const STATUS_LABEL: Record<RefStatus, string> = {
  matched: 'Matches baseline',
  differs: 'Differs from baseline',
  missing: 'Missing',
  unverified: 'Present, unverified',
  'link-only': 'Link only',
}

function isText(bytes: Uint8Array): boolean {
  // Treat as text when there is no NUL byte and it decodes cleanly.
  if (bytes.includes(0)) return false
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return true
  } catch {
    return false
  }
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

export async function buildReaderData(
  fixture: Fixture,
  available: Partial<Record<AttachmentId, Uint8Array>>,
  inspection: Inspection,
): Promise<ReaderData> {
  const files: ReaderFile[] = []
  for (const a of Object.values(fixture.attachments)) {
    const bytes = available[a.id] ?? null
    const ref = inspection.references.find(r => r.attachmentId === a.id)
    const status = ref?.status ?? 'missing'
    let text: string | null = null
    let base64: string | null = null
    if (bytes) {
      if (isText(bytes)) text = new TextDecoder('utf-8').decode(bytes)
      else base64 = toBase64(bytes)
    }
    files.push({
      id: a.id,
      filename: a.filename,
      status,
      sha256: bytes ? await sha256(bytes) : null,
      bytes: bytes ? bytes.length : null,
      text,
      base64,
    })
  }
  return {
    version: 1,
    caseId: fixture.runId,
    counts: inspection.counts,
    tickets: fixture.tickets.map(t => ({
      id: t.id,
      subject: t.subject,
      text: t.text,
      attachments: [...t.attachments],
    })),
    files,
  }
}

/** Escape JSON so it cannot break out of a <script> element. */
export function escapeJsonForScript(json: string): string {
  return json
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

export function readerFilename(caseId: string): string {
  return `exit-drill-${caseId}.html`
}

const STYLE = `
:root{color-scheme:light;--ink:#1c2420;--muted:#5b6660;--paper:#faf7f0;--line:#d9d3c6;--ok:#1f6b45;--warn:#8a5a00;--bad:#9b2c2c;--bg:#f2eee4}
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:var(--ink);background:var(--bg)}
header{padding:14px 20px;background:#102d24;color:#f4f1e8;display:flex;flex-wrap:wrap;gap:10px 18px;align-items:baseline}
header h1{font-size:16px;margin:0;letter-spacing:.02em}
header .tag{font-size:12px;background:#1d4a3b;padding:2px 8px;border-radius:999px}
header .meta{font-size:12px;color:#b9c9c0;font-family:ui-monospace,Consolas,monospace;word-break:break-all}
main{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:0;min-height:calc(100vh - 60px)}
@media (max-width:760px){main{grid-template-columns:1fr}}
#side{border-right:1px solid var(--line);background:var(--paper);padding:12px;display:flex;flex-direction:column;gap:10px;max-height:calc(100vh - 60px);overflow:auto}
@media (max-width:760px){#side{border-right:0;border-bottom:1px solid var(--line);max-height:none}}
input[type=search]{width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:6px;font:inherit;background:#fff}
#list{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:4px}
#list button{width:100%;text-align:left;border:1px solid transparent;background:transparent;padding:8px;border-radius:6px;cursor:pointer;font:inherit;color:inherit}
#list button:hover{background:#efe9db}
#list button[aria-current=true]{background:#e3ecdf;border-color:#b9cfb2}
#list .tid{font-weight:600}
#list .sub{display:block;font-size:12px;color:var(--muted)}
#pane{padding:18px 22px;background:var(--paper);overflow:auto}
#pane h2{margin:0 0 4px;font-size:20px}
#pane .text{white-space:pre-wrap;margin:10px 0 16px}
.badge{display:inline-block;font-size:12px;padding:1px 8px;border-radius:999px;border:1px solid currentColor}
.badge.matched{color:var(--ok)}
.badge.differs{color:var(--bad)}
.badge.missing{color:var(--bad)}
.badge.unverified{color:var(--warn)}
.badge.link-only{color:var(--warn)}
.files{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:6px}
.files button{display:flex;gap:8px;align-items:center;width:100%;text-align:left;border:1px solid var(--line);background:#fff;padding:8px 10px;border-radius:6px;cursor:pointer;font:inherit;color:inherit}
.files button[aria-current=true]{border-color:#7fa27a}
.fname{font-family:ui-monospace,Consolas,monospace;font-size:13px}
pre.preview{background:#fff;border:1px solid var(--line);border-radius:6px;padding:12px;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Consolas,monospace;font-size:13px}
section.block{margin-top:22px;border-top:1px solid var(--line);padding-top:14px}
section.block h3{margin:0 0 8px;font-size:15px}
table{width:100%;border-collapse:collapse;font-size:13px}
th,td{text-align:left;padding:6px 8px;border-bottom:1px solid var(--line);vertical-align:top}
td.hash{font-family:ui-monospace,Consolas,monospace;font-size:11px;word-break:break-all;color:var(--muted)}
.muted{color:var(--muted);font-size:13px}
.counts{font-size:13px;color:var(--muted)}
.unresolved li{margin:4px 0}
`

// Reader script. No template literals, no innerHTML with data: everything is
// built with DOM methods and textContent so embedded data stays inert.
const SCRIPT = `
(function(){
  var data = JSON.parse(document.getElementById('data').textContent);
  var state = { query: '', ticketId: data.tickets.length ? data.tickets[0].id : null, fileId: null };
  var list = document.getElementById('list');
  var pane = document.getElementById('pane');
  var search = document.getElementById('search');
  var filesById = {};
  data.files.forEach(function(f){ filesById[f.id] = f; });

  function el(tag, cls, text){
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function badge(status){
    var b = el('span', 'badge ' + status, data.statusLabels[status] || status);
    return b;
  }
  function ticketMatches(t, q){
    if (!q) return true;
    q = q.toLowerCase();
    if (String(t.id).indexOf(q) !== -1) return true;
    if (t.subject.toLowerCase().indexOf(q) !== -1) return true;
    if (t.text.toLowerCase().indexOf(q) !== -1) return true;
    return t.attachments.some(function(id){
      var f = filesById[id];
      return f && f.filename.toLowerCase().indexOf(q) !== -1;
    });
  }
  function renderList(){
    list.textContent = '';
    var shown = data.tickets.filter(function(t){ return ticketMatches(t, state.query); });
    if (!shown.length) {
      list.appendChild(el('li', 'muted', 'No tickets match.'));
      return;
    }
    shown.forEach(function(t){
      var li = document.createElement('li');
      var b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-current', String(t.id === state.ticketId));
      b.appendChild(el('span', 'tid', '#' + t.id));
      b.appendChild(el('span', 'sub', t.subject));
      b.onclick = function(){ state.ticketId = t.id; state.fileId = null; render(); };
      li.appendChild(b);
      list.appendChild(li);
    });
  }
  function renderFilePreview(container, f){
    if (f.text != null) {
      container.appendChild(el('pre', 'preview', f.text));
      return;
    }
    if (f.base64 != null) {
      var a = el('a', null, 'Download ' + f.filename);
      a.href = 'data:application/octet-stream;base64,' + f.base64;
      a.download = f.filename;
      container.appendChild(a);
      return;
    }
    container.appendChild(el('p', 'muted', 'No copy is available in this archive.'));
  }
  function renderPane(){
    pane.textContent = '';
    var t = data.tickets.filter(function(x){ return x.id === state.ticketId; })[0];
    if (!t) { pane.appendChild(el('p', 'muted', 'Select a ticket.')); return; }
    pane.appendChild(el('h2', null, '#' + t.id + ' ' + t.subject));
    pane.appendChild(el('p', 'text', t.text));
    if (!t.attachments.length) {
      pane.appendChild(el('p', 'muted', 'This ticket has no attachment.'));
    } else {
      var ul = el('ul', 'files');
      t.attachments.forEach(function(id){
        var f = filesById[id];
        if (!f) return;
        var li = document.createElement('li');
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-current', String(state.fileId === id));
        b.appendChild(el('span', 'fname', f.filename));
        b.appendChild(badge(f.status));
        b.onclick = function(){ state.fileId = id; render(); };
        li.appendChild(b);
        ul.appendChild(li);
      });
      pane.appendChild(ul);
    }
    if (state.fileId) {
      var f = filesById[state.fileId];
      if (f) {
        var box = el('section', 'block');
        box.appendChild(el('h3', null, f.filename + ' — ' + (data.statusLabels[f.status] || f.status)));
        renderFilePreview(box, f);
        pane.appendChild(box);
      }
    }
  }
  function render(){
    renderList();
    renderPane();
  }
  search.addEventListener('input', function(){ state.query = search.value; renderList(); });
  render();
})();
`

function readerHtml(data: ReaderData, digest: string): string {
  const payload = escapeJsonForScript(JSON.stringify({ ...data, statusLabels: STATUS_LABEL }))
  const counts = data.counts
  const summary = `${counts.readableTickets} readable tickets · ${counts.attachmentReferences} references · ${counts.uniqueAttachments} unique files · ${counts.matched} matched`
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>Exit Drill reader · ${escapeHtml(data.caseId)}</title>
<style>${STYLE}</style>
</head>
<body>
<header>
  <h1>Exit Drill reader</h1>
  <span class="tag">Synthetic workspace</span>
  <span class="meta">Case ${escapeHtml(data.caseId)}</span>
  <span class="meta">Digest ${escapeHtml(digest)}</span>
</header>
<main>
  <div id="side">
    <input id="search" type="search" placeholder="Search tickets, text or filenames" aria-label="Search tickets">
    <p class="counts">${escapeHtml(summary)}</p>
    <ul id="list"></ul>
  </div>
  <div id="pane"></div>
</main>
<section class="block" style="padding:18px 22px">
  <h3>File manifest</h3>
  <table>
    <thead><tr><th>File</th><th>Status</th><th>Bytes</th><th>SHA-256</th></tr></thead>
    <tbody>
${data.files.map(f => `      <tr><td>${escapeHtml(f.filename)}</td><td>${escapeHtml(STATUS_LABEL[f.status])}</td><td>${f.bytes ?? '—'}</td><td class="hash">${escapeHtml(f.sha256 ?? '—')}</td></tr>`).join('\n')}
    </tbody>
  </table>
  <h3 style="margin-top:16px">Unresolved items</h3>
  <ul class="unresolved">
${data.files.filter(f => f.status !== 'matched').map(f => `    <li>${escapeHtml(f.filename)} — ${escapeHtml(STATUS_LABEL[f.status])}</li>`).join('\n') || '    <li class="muted">None.</li>'}
  </ul>
</section>
<script id="data" type="application/json">${payload}</script>
<script>${SCRIPT}</script>
</body>
</html>`
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export async function buildReader(
  fixture: Fixture,
  available: Partial<Record<AttachmentId, Uint8Array>>,
  inspection: Inspection,
): Promise<ReaderArtifact> {
  const data = await buildReaderData(fixture, available, inspection)
  const digest = await sha256(new TextEncoder().encode(JSON.stringify(data)))
  return {
    caseId: fixture.runId,
    digest,
    filename: readerFilename(fixture.runId),
    html: readerHtml(data, digest),
  }
}
