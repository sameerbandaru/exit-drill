// Explicit LF separators keep the fixture identical on Windows and Unix.
export const sampleText = [
  'REFUND AGREEMENT | Ticket #4821',
  'Synthetic record for Exit Drill',
  '',
  'Both parties agree to a full refund to the original payment method.',
  'Signed by: Alex Park (customer)',
  'Signed by: Sam Lee (support)',
  '',
].join('\n')

export const expectedHash = 'd5174586167239786f7e8fcb1c1f796013768cef300515c6b42e68e28696b109'

export const initialArchive = {
  sourceLink: 'https://support.invalid/tickets/4821/refund-agreement.txt',
  expectedHash,
  text: null,
} as const

export type CheckResult = 'missing' | 'changed' | 'verified'

// Never resolve the source link or silently substitute the recovery fixture.
export async function check(text: string | null): Promise<CheckResult> {
  if (text === null) return 'missing'
  return verify(new TextEncoder().encode(text))
}

// File.text() strips a UTF-8 BOM. Check the original bytes instead.
export async function checkFile(file: Blob): Promise<CheckResult> {
  return verify(await file.arrayBuffer())
}

async function verify(bytes: BufferSource): Promise<CheckResult> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
  return hex === expectedHash ? 'verified' : 'changed'
}

export function download(name: string, text: string): void {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }))
  try {
    link.href = url
    link.download = name
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
