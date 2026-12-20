// Records the 60-second Exit Drill walkthrough against the live app.
// Usage: APP_URL=https://exit-drill-three.vercel.app/ node scripts/demo-video.cjs
// Requires playwright-core (or playwright), Chrome, and ffmpeg on PATH.
const { chromium } = (() => { try { return require('playwright') } catch { return require('playwright-core') } })()
const { mkdirSync, rmSync, existsSync, statSync, renameSync } = require('node:fs')
const { spawnSync } = require('node:child_process')
const { join } = require('node:path')

const APP = process.env.APP_URL || 'https://exit-drill-three.vercel.app/'
const rawDir = join('test-results', 'demo-raw')
const outDir = 'docs'
const outFile = join(outDir, 'demo.mp4')

async function main() {
  rmSync(rawDir, { recursive: true, force: true })
  mkdirSync(rawDir, { recursive: true })
  mkdirSync(outDir, { recursive: true })
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome', headless: true })
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: rawDir, size: { width: 1440, height: 900 } },
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  const pause = ms => page.waitForTimeout(ms)

  await page.goto(APP, { waitUntil: 'load' })
  await pause(4500)

  await page.getByRole('button', { name: '$25.00' }).click()
  await page.waitForSelector('.workspace-grid')
  await pause(3500)

  await page.getByRole('button', { name: /refund-agreement\.txt/ }).click()
  await page.waitForSelector('.status-note')
  await pause(3500)

  await page.getByRole('button', { name: 'Export tickets' }).click()
  await page.waitForFunction(() => document.querySelector('.stage-narrative h3')?.textContent?.includes('Ticket text is saved'))
  await pause(3000)

  await page.getByRole('button', { name: 'Cut access' }).click()
  await page.waitForFunction(() => document.querySelector('.stage-narrative h3')?.textContent?.includes('The conversation survived'))
  await page.getByRole('button', { name: /refund-agreement\.txt/ }).click()
  await pause(4500)

  await page.getByRole('button', { name: 'Rehearse again' }).click()
  await page.waitForFunction(() => document.querySelector('.run-summary h2')?.textContent?.includes('Step 3'))
  await pause(2000)

  await page.getByRole('button', { name: 'Save linked files' }).click()
  await page.waitForFunction(() => document.querySelector('.stage-narrative h3')?.textContent?.includes('4 of 6 unique files now match'))
  await page.getByRole('button', { name: /refund-agreement\.txt/ }).click()
  await page.waitForSelector('.compare-panel')
  await pause(4500)

  await page.getByRole('button', { name: 'Cut access' }).click()
  await page.waitForFunction(() => document.querySelector('.run-summary h2')?.textContent?.includes('Step 4'))
  await pause(2500)

  await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download archive' }).click(),
  ])
  await page.waitForSelector('.final-verdict')
  await pause(5000)

  // Private inspector sample
  await page.goto(APP, { waitUntil: 'load' })
  await pause(1800)
  await page.getByRole('button', { name: 'Check my export privately' }).click()
  await pause(2000)
  await page.getByRole('button', { name: 'Try a sample export' }).click()
  await page.waitForSelector('.report table tbody tr')
  await pause(5500)

  const video = page.video()
  await context.close()
  await browser.close()
  const webmPath = join(rawDir, 'raw.webm')
  const recorded = await video.path()
  if (existsSync(recorded)) renameSync(recorded, webmPath)

  const ffmpeg = spawnSync('ffmpeg', [
    '-y', '-i', webmPath,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '26',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
    '-an', outFile,
  ], { stdio: 'pipe' })
  if (ffmpeg.status !== 0) {
    console.error(ffmpeg.stderr?.toString()?.slice(-1500))
    process.exit(1)
  }
  console.log(JSON.stringify({ outFile, bytes: statSync(outFile).size }))
}

main().catch(err => { console.error(err); process.exit(1) })
