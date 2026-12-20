import { expect, it, vi } from 'vitest'
import { compare } from '../src/compare'

const file = (name: string, content = '') => new File([content], name)

it('compares exact names and byte hashes, including empty and binary files', async () => {
  const binary = () => new File([new Uint8Array([0, 255])], 'binary')
  const rows = await compare(
    [file('readme'), binary(), file('Signed', 'a'), file('Only original')],
    [binary(), file('readme'), file('Signed', 'b'), file('only original')],
  )
  expect(rows.map(({name, result}) => [name, result])).toEqual([
    ['readme', 'matched'], ['binary', 'matched'], ['Signed', 'changed'],
    ['Only original', 'missing'], ['only original', 'extra'],
  ])
  expect(rows[0]?.original).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
  expect(rows[3]?.copy).toBeNull()
  expect(rows[4]?.original).toBeNull()
})

it('enforces preflight limits before reading bytes', async () => {
  const source = file('a')
  const read = vi.spyOn(source, 'arrayBuffer')
  const oversized = file('large')
  Object.defineProperty(oversized, 'size', { value: 50_000_001 })
  await expect(compare([], [source])).rejects.toThrow('original')
  await expect(compare([source], [source, source])).rejects.toThrow('Duplicate')
  await expect(compare([source, source], [])).rejects.toThrow('Duplicate')
  await expect(compare([source], Array(101).fill(source))).rejects.toThrow('100')
  await expect(compare([source], [oversized])).rejects.toThrow('50 MB')
  expect(read).not.toHaveBeenCalled()
})
it('reports every original missing when no copies were recovered', async () => {
  const rows = await compare([file('a'),file('b')], [])
  expect(rows.map(row=>[row.name,row.result,row.copy])).toEqual([['a','missing',null],['b','missing',null]])
})
