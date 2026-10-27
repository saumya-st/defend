import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { recover, withMutatedFile } from './guard.ts'

let root: string
const ORIGINAL = 'export const ok = (a) => a >= 1\r\n'

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'defend-guard-'))
  writeFileSync(join(root, 'a.js'), ORIGINAL)
})

const read = () => readFileSync(join(root, 'a.js'), 'utf8')

describe('withMutatedFile', () => {
  it('shows the mutant while running and restores the exact bytes after', async () => {
    const seen = await withMutatedFile(root, 'a.js', 'mutated', async () => read())
    expect(seen).toBe('mutated')
    expect(read()).toBe(ORIGINAL)
    expect(existsSync(join(root, '.defend', 'inflight.json'))).toBe(false)
  })

  it('restores when the callback throws', async () => {
    await expect(
      withMutatedFile(root, 'a.js', 'mutated', async () => {
        throw new Error('test runner crashed')
      }),
    ).rejects.toThrow('test runner crashed')
    expect(read()).toBe(ORIGINAL)
  })

  it('refuses to nest', async () => {
    await withMutatedFile(root, 'a.js', 'one', async () => {
      await expect(withMutatedFile(root, 'a.js', 'two', async () => 0)).rejects.toThrow('one file')
    })
    expect(read()).toBe(ORIGINAL)
  })
})

describe('recover', () => {
  it('puts back a file left mutated by a crashed run', async () => {
    let marker = ''
    await withMutatedFile(root, 'a.js', 'mutated', async () => {
      marker = readFileSync(join(root, '.defend', 'inflight.json'), 'utf8')
    })
    // Simulate the crash: the mutant is on disk and the marker and backup still exist.
    const record = JSON.parse(marker)
    writeFileSync(record.backup, ORIGINAL)
    writeFileSync(join(root, '.defend', 'inflight.json'), marker)
    writeFileSync(join(root, 'a.js'), 'mutated')

    expect(recover(root)).toBe('a.js')
    expect(read()).toBe(ORIGINAL)
    expect(recover(root)).toBeNull()
  })
})
