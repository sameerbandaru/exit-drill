// Fixed Playwright check shared by the local command and the Daytona sandbox.
// Kept as a string so the Convex Node action can upload the exact same script.
export const OFFLINE_CHECK_SCRIPT = String.raw`'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');

function loadPlaywright() {
  try { return require('playwright'); } catch (_) {}
  try { return require('playwright-core'); } catch (_) {}
  throw new Error('Playwright is not installed in this environment.');
}

async function launchBrowser(chromium) {
  if (process.env.PLAYWRIGHT_CHANNEL) {
    return chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL, headless: true, args: ['--no-sandbox'] });
  }
  try {
    return await chromium.launch({ headless: true, args: ['--no-sandbox'] });
  } catch (_) {
    return chromium.launch({ channel: 'chrome', headless: true, args: ['--no-sandbox'] });
  }
}

async function main() {
  const artifactPath = process.argv[2];
  const expectedPath = process.argv[3];
  const outDir = process.argv[4] || '.';
  if (!artifactPath || !expectedPath) throw new Error('Usage: node offline-check.cjs <artifact.html> <expected.json> <outDir>');
  fs.mkdirSync(outDir, { recursive: true });

  const startedAt = new Date().toISOString();
  const artifact = fs.readFileSync(artifactPath);
  const fileDigest = crypto.createHash('sha256').update(artifact).digest('hex');
  const htmlText = artifact.toString('utf8');
  let digest = null;
  const embeddedMatch = htmlText.match(/<script id="data" type="application\/json">([\s\S]*?)<\/script>/);
  if (embeddedMatch) {
    try {
      const embedded = JSON.parse(embeddedMatch[1]);
      delete embedded.statusLabels;
      digest = crypto.createHash('sha256').update(JSON.stringify(embedded)).digest('hex');
    } catch (_) {}
  }
  const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

  add('digest matches expected artifact', digest === expected.digest, 'actual ' + digest + ' expected ' + expected.digest);
  add('expected values supplied separately', Boolean(expected.amounts && expected.amounts['4821'] && expected.amounts['4822']), 'separate expected file');

  const { chromium } = loadPlaywright();
  const browser = await launchBrowser(chromium);
  const attemptedRequests = [];
  try {
    const context = await browser.newContext({ offline: true, serviceWorkers: 'block', viewport: { width: 1280, height: 900 } });
    context.on('request', req => {
      const u = req.url();
      if (!u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('blob:')) attemptedRequests.push(u);
    });
    const page = await context.newPage();
    await page.goto(pathToFileURL(path.resolve(artifactPath)).href, { waitUntil: 'load' });
    const search = page.locator('#search');
    const list = page.locator('#list');

    async function openTicket(id) {
      await search.fill(String(id));
      const row = list.locator('button', { hasText: '#' + id }).first();
      await row.waitFor({ state: 'visible', timeout: 5000 });
      await row.click();
    }
    async function openFile(filename) {
      const button = page.locator('#pane .files button', { hasText: filename }).first();
      await button.waitFor({ state: 'visible', timeout: 5000 });
      await button.click();
    }

    for (const id of ['4821', '4822']) {
      const item = expected.tickets && expected.tickets[id];
      if (!item) continue;
      await openTicket(id);
      const text = await page.locator('#pane').innerText();
      add('search opens ticket #' + id, text.includes('#' + id), 'ticket pane');
      await openFile(item.filename);
      const preview = await page.locator('#pane pre.preview').innerText();
      add('duplicate filename on #' + id + ' shows expected amount', preview.includes(item.amount), item.filename + ' contains ' + item.amount);
      if (item.otherAmount) {
        add('duplicate filename on #' + id + ' keeps other amount separate', !preview.includes(item.otherAmount), 'no ' + item.otherAmount);
      }
    }

    if (expected.missing) {
      await openTicket(expected.missing.ticketId);
      await openFile(expected.missing.filename);
      const pane = await page.locator('#pane').innerText();
      add('missing file remains unresolved', pane.includes('No copy is available in this archive.'), expected.missing.filename);
    }
    if (expected.altered) {
      await openTicket(expected.altered.ticketId);
      await openFile(expected.altered.filename);
      const pane = await page.locator('#pane').innerText();
      add('altered bytes are flagged', pane.includes('Differs from baseline'), expected.altered.filename);
    }
    if (expected.longText) {
      await openTicket(expected.longText.ticketId);
      const pane = await page.locator('#pane').innerText();
      add('long text stays readable', pane.includes(expected.longText.contains), 'long ticket text');
      await openFile(expected.longText.filename);
      const preview = await page.locator('#pane pre.preview').innerText();
      add('non-Latin filename preview works', preview.includes(expected.longText.fileContains), expected.longText.filename);
    }

    const screenshotPath = path.join(outDir, 'offline.png');
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await context.close();
  } finally {
    await browser.close();
  }

  add('no external network requests attempted', attemptedRequests.length === 0, attemptedRequests.join(', '));
  const finishedAt = new Date().toISOString();
  const ok = checks.every(c => c.ok);
  const result = {
    ok,
    label: 'Fresh browser offline',
    mode: 'Playwright browser context offline mode (browser emulation, not sandbox-wide isolation)',
    digest,
    fileDigest,
    expectedDigest: expected.digest,
    startedAt,
    finishedAt,
    checks,
    attemptedRequests,
    screenshot: 'offline.png',
  };
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
  if (!ok) process.exitCode = 1;
}

main().catch(err => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
});
`;
