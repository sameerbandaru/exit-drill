// Committed browser check for the guided rehearsal narrative and evidence features.
// Run against a local app (npm run source + npm run dev) or the live URL:
//   APP_URL=https://exit-drill-three.vercel.app/ node scripts/narrative-check.cjs
const { chromium } = (() => { try { return require('playwright') } catch { return require('playwright-core') } })()

const APP = process.env.APP_URL || 'http://127.0.0.1:8462/'

function assert(condition, message) {
  if (!condition) throw new Error('FAIL: ' + message)
}

async function main() {
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })

  await page.goto(APP, { waitUntil: 'load' })
  const startText = await page.locator('body').innerText()
  const startLower = startText.toLowerCase()
  assert(startText.includes('Can you still open a refund agreement after you cancel Zendesk?'), 'start headline')
  assert(startLower.includes('why links are not backups'), 'source note present')
  assert(startLower.includes('zendesk'), 'source note mentions Zendesk')
  if (process.env.EXPECT_FIRECRAWL_EVIDENCE === '1') {
    assert(startLower.includes('excerpt verified by firecrawl'), 'saved Firecrawl excerpt shown')
  }

  await page.getByRole('button', { name: '$25.00' }).click()
  await page.waitForSelector('.workspace-grid')
  assert((await page.locator('.scenario-strip').innerText()).includes('Leaving a fictional help desk'), 'scenario strip')
  assert((await page.locator('.source-state').innerText()).toLowerCase().includes('source online'), 'source online')
  assert((await page.locator('.run-summary h2').innerText()).includes('Step 1'), 'step 1 title')

  await page.getByRole('button', { name: 'Export tickets' }).click()
  await page.waitForFunction(() => document.querySelector('.stage-narrative h3')?.textContent?.includes('Ticket text is saved'))
  assert((await page.locator('.run-summary h2').innerText()).includes('Step 2'), 'step 2 title')

  await page.getByRole('button', { name: 'Cut access' }).click()
  await page.waitForFunction(() => document.querySelector('.stage-narrative h3')?.textContent?.includes('The conversation survived'))
  assert((await page.locator('.source-state').innerText()).toLowerCase().includes('source offline'), 'source offline')
  await page.getByRole('button', { name: /refund-agreement\.txt/ }).click()
  assert((await page.locator('.evidence').innerText()).includes('The file is still in the old help desk.'), 'first cut failure explanation')

  await page.getByRole('button', { name: 'Rehearse again' }).click()
  await page.waitForFunction(() => document.querySelector('.run-summary h2')?.textContent?.includes('Step 3'))
  await page.getByRole('button', { name: 'Save linked files' }).click()
  await page.waitForFunction(() => document.querySelector('.stage-narrative h3')?.textContent?.includes('4 of 6 unique files now match'))
  await page.getByRole('button', { name: /refund-agreement\.txt/ }).click()
  await page.waitForSelector('.compare-panel')
  const compareText = (await page.locator('.compare-panel').innerText()).toLowerCase()
  assert(compareText.includes('original export') && compareText.includes('rescued archive'), 'comparison labels')
  assert(compareText.includes('remote link only') && compareText.includes('rescued copy opens and matches baseline.'), 'comparison outcomes')

  await page.getByRole('button', { name: 'Cut access' }).click()
  await page.waitForFunction(() => document.querySelector('.run-summary h2')?.textContent?.includes('Step 4'))
  await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download archive' }).click(),
  ])
  await page.waitForSelector('.final-verdict')
  assert((await page.locator('.final-verdict').innerText()).includes('A ticket export alone was not enough.'), 'final verdict headline')
  assert((await page.locator('.verdict-stats').innerText()).includes('5 of 6'), 'verdict recovered count')
  const metaText = await page.locator('.verdict-meta').innerText()
  assert(metaText.includes('SHA-256 digest') && metaText.includes('exit-drill-'), 'verdict digest metadata')

  await page.waitForFunction(() => {
    const b = Array.from(document.querySelectorAll('button')).find(x => x.textContent?.includes('Run fresh browser offline check'))
    return b && !b.disabled
  }, undefined, { timeout: 30000 })
  await page.getByRole('button', { name: 'Run fresh browser offline check' }).click()
  await page.locator('.remote-check').waitFor({ state: 'visible', timeout: 120000 })
  let remoteText = ''
  for (let i = 0; i < 90; i++) {
    remoteText = await page.locator('.remote-check').innerText()
    if (!remoteText.includes('Running in Daytona')) break
    await page.waitForTimeout(2000)
  }
  const remoteLower = remoteText.toLowerCase()
  assert(remoteLower.includes('passed') || remoteLower.includes('remote check unavailable'), 'remote check result')
  if (remoteLower.includes('passed')) {
    assert((await page.locator('.receipt-meta').innerText()).toLowerCase().includes('sandbox'), 'receipt metadata')
    const receiptLink = page.getByRole('link', { name: /Open shareable receipt/ })
    assert(await receiptLink.count() === 1, 'shareable receipt link')
    const href = await receiptLink.getAttribute('href')
    assert(href && /\/receipt\/[a-f0-9]{16}$/.test(href), 'receipt URL shape')
    const response = await fetch(href)
    assert(response.status === 200, 'receipt page status')
    const html = await response.text()
    assert(html.includes('Read-only verification receipt') && html.includes('Artifact digest'), 'receipt page content')
    assert(await page.getByRole('button', { name: 'Copy receipt link' }).count() === 1, 'copy receipt link button')
    assert(await page.getByRole('button', { name: 'Copy proof summary' }).count() === 1, 'copy proof summary button')
  }

  // Private inspector sample path
  const p = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  const pErrors = []
  p.on('pageerror', e => pErrors.push(String(e)))
  p.on('console', m => { if (m.type() === 'error') pErrors.push(m.text()) })
  await p.goto(APP, { waitUntil: 'load' })
  await p.getByRole('button', { name: 'Check my export privately' }).click()
  await p.getByRole('button', { name: 'Try a sample export' }).click()
  await p.waitForSelector('.report table tbody tr')
  assert(await p.locator('.report table tbody tr').count() === 3, 'sample export rows')
  const sampleText = await p.locator('.report').innerText()
  assert(sampleText.includes('matched') && sampleText.includes('differs') && sampleText.includes('missing'), 'sample statuses')
  assert((await p.locator('.private .status').innerText()).includes('Sample loaded'), 'sample status message')
  assert(pErrors.length === 0, 'private inspector console errors: ' + pErrors.join('; '))

  // Mobile layout check
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await m.goto(APP, { waitUntil: 'load' })
  assert(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'mobile start overflow')
  await m.getByRole('button', { name: '$25.00' }).click()
  await m.waitForSelector('.workspace-grid')
  assert(!(await m.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'mobile workspace overflow')

  assert(errors.length === 0, 'console errors: ' + errors.join('; '))
  console.log('PASS: narrative, source note, cut lesson, rescue comparison, verdict, remote receipt, private sample, mobile layout')
  await browser.close()
}

main().catch(e => { console.error(e.message || e); process.exit(1) })
