export type Comparison = {
  name: string
  result: 'missing' | 'changed' | 'matched' | 'extra'
  original: string | null
  copy: string | null
}
function index(files: File[], side: string): Map<string, File> {
  const entries = new Map<string, File>()
  for (const file of files) {
    if (entries.has(file.name)) throw new Error('Duplicate filename in ' + side + ': ' + file.name)
    entries.set(file.name, file)
  }
  return entries
}
async function hash(file: File | undefined): Promise<string | null> {
  if (!file) return null
  return Array.from(
    new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())),
    byte => byte.toString(16).padStart(2, '0'),
  ).join('')
}
export async function compare(originals: File[], copies: File[]): Promise<Comparison[]> {
  if (!originals.length) throw new Error('Select at least one original file.')
  if (originals.length > 100 || copies.length > 100) throw new Error('Select at most 100 files per side.')
  if ([...originals, ...copies].reduce((sum, file) => sum + file.size, 0) > 50_000_000) {
    throw new Error('The two sets of files must total 50 MB or less.')
  }
  const sources = index(originals, 'originals')
  const recovered = index(copies, 'copies')
  const rows: Comparison[] = []
  for (const name of new Set([...sources.keys(), ...recovered.keys()])) {
    const original = await hash(sources.get(name))
    const copy = await hash(recovered.get(name))
    const result = original === null ? 'extra' : copy === null ? 'missing' : original === copy ? 'matched' : 'changed'
    rows.push({ name, result, original, copy })
  }
  return rows
}
