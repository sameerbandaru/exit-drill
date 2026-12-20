// Browser smoke test for the visitor flow.
// Requires: the controlled source on :8470, Vite on :8462, Playwright + Chrome.
// Run: node scripts/flow-smoke.cjs
const { chromium } = (() => { try { return require('playwright') } catch { return require('playwright-core') } })()

const APP = process.env.APP_URL || 'http://127.0.0.1:8462/'

async function main() {
  const browser = await chromium.launch({ channel: 'chrome' })
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(String(e)))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()) })
  page.on('response', async r => { if (r.status() >= 400) console.log('HTTP', r.status(), r.url(), await r.text().catch(() => '')) })

  const waitCounts = async (substr) => {
    await page.waitForFunction(
      (s) => (document.querySelector('.counts')?.textContent || '').includes(s),
      substr,
      { timeout: 10000 },
    )
    return page.locator('.counts').innerText()
  }

  await page.goto(APP)
  await page.getByRole('button', { name: '$25.00' }).click()
  await page.getByRole('button', { name: 'Export tickets' }).click()
  const afterExport = await waitCounts('2 link only')
  console.log('after export:', afterExport)

  await page.getByRole('button', { name: 'Cut access' }).click()
  const afterCut = await waitCounts('3 missing')
  console.log('after cut:', afterCut)

  await page.getByRole('button', { name: 'Rehearse again' }).click()
  await waitCounts('2 link only')
  await page.getByRole('button', { name: 'Save linked files' }).click()
  const afterRescue = await waitCounts('4 matched')
  console.log('after rescue:', afterRescue)

  await page.getByRole('button', { name: 'Cut access' }).click()
  const afterCut2 = await waitCounts('4 matched')
  console.log('after second cut:', afterCut2)

  await page.getByRole('button', { name: /#4821/ }).click()
  await page.getByRole('button', { name: /refund-agreement\.txt/ }).click()
  const preview = await page.locator('pre.preview').innerText()
  console.log('preview has amount:', preview.includes('$25.00'))

  const expect = (cond, msg) => { if (!cond) throw new Error('FAIL: ' + msg) }
  expect(afterExport.includes('1 matched') && afterExport.includes('2 link only'), 'first pass counts')
  expect(afterCut.includes('1 matched') && afterCut.includes('3 missing'), 'cut counts')
  expect(afterRescue.includes('4 matched') && afterRescue.includes('1 missing') && afterRescue.includes('1 unverified'), 'rescue counts')
  expect(afterCut2.includes('4 matched') && afterCut2.includes('0 link only'), 'rescued copies survive second cut')
  expect(preview.includes('$25.00'), 'preview shows exact amount')
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download archive' }).click(),
  ])
  expect(download.suggestedFilename().endsWith('.html'), 'downloads reader artifact')
  await page.getByRole('button', { name: 'Run fresh browser offline check' }).click()
  await page.locator('.remote-check').waitFor({ state: 'visible', timeout: 120000 })
  let remoteText = ''
  for (let i = 0; i < 90; i++) {
    remoteText = await page.locator('.remote-check').innerText()
    if (!remoteText.includes('Running in Daytona')) break
    await page.waitForTimeout(2000)
  }
  const remoteLower = remoteText.toLowerCase()
  expect(remoteLower.includes('passed') || remoteLower.includes('remote check unavailable'), 'remote check reports a result: ' + remoteText.slice(0, 200))
  expect(errors.length === 0, 'no console errors: ' + errors.join('; '))
  console.log('OK')
  await browser.close()
}

main().catch(e => { console.error(e.message); process.exit(1) })
