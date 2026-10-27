import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { copyShop } from './helpers.ts'

const CLI = join(import.meta.dirname, '..', 'src', 'cli.ts')

function defend(cwd: string, ...args: string[]): string {
  return execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } })
}

describe('defend cli', () => {
  it('reports coverage as JSON', () => {
    const report = JSON.parse(defend(copyShop(), 'status', '--json'))
    expect(report).toMatchObject({ percent: 0, lines: 28, counts: { new: 7 } })
    expect(report.files.map((f: { file: string }) => f.file)).toEqual(['src/cart.js', 'src/users.js'])
  })

  it('runs every mutant in a file and leaves the file untouched', () => {
    const root = copyShop()
    const before = readFileSync(join(root, 'src/users.js'), 'utf8')
    const out = defend(root, 'mutants', 'src/users.js', '--run')
    expect(out).toContain('Mutation score 71%: your tests caught 5 of 7 small bugs.')
    expect(out).toMatch(/survived\s+`>` changed to `>=`/)
    expect(readFileSync(join(root, 'src/users.js'), 'utf8')).toBe(before)
    expect(existsSync(join(root, '.defend', 'inflight.json'))).toBe(false)
  })

  it('explains unknown commands', () => {
    expect(() => defend(copyShop(), 'fly')).toThrow(/Unknown command "fly"/)
  })
})
