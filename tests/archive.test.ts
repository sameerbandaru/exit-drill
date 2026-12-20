import { expect, it } from 'vitest'
import { check, checkFile, initialArchive, sampleText } from '../src/archive'

it('requires explicit recovery and keeps the source archive unchanged', async () => {
  expect(await check(initialArchive.text)).toBe('missing')
  const recovered = { ...initialArchive, text: sampleText }
  expect(await check(recovered.text)).toBe('verified')
  expect(initialArchive.text).toBeNull()
})

it('rejects a link, empty file, modified agreement and different line endings', async () => {
  for (const text of [initialArchive.sourceLink, '', sampleText.replace('full', 'partial'), sampleText.replaceAll('\n', '\r\n')]) {
    expect(await check(text)).toBe('changed')
  }
})

it('verifies local files without silently stripping bytes', async () => {
  expect(await checkFile(new Blob([sampleText]))).toBe('verified')
  expect(await checkFile(new Blob(['\uFEFF', sampleText]))).toBe('changed')
})
