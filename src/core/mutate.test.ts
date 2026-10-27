import { describe, expect, it } from 'vitest'
import { applyMutant, generateMutants } from './mutate.ts'
import { findUnits } from './units.ts'

function mutantsOf(src: string, file = 'a.ts') {
  return generateMutants(src, file, findUnits(src, file))
}

function results(src: string, file = 'a.ts') {
  return mutantsOf(src, file).map((m) => applyMutant(src, m))
}

describe('generateMutants', () => {
  it('shifts comparison boundaries', () => {
    expect(results('function f(a) { return a >= 10 }')).toEqual(['function f(a) { return a > 10 }'])
  })

  it('flips equality, logic and arithmetic', () => {
    const src = 'const f = (a, b) => a === b && a * 2'
    expect(results(src)).toEqual([
      'const f = (a, b) => a !== b && a * 2',
      'const f = (a, b) => a === b || a * 2',
      'const f = (a, b) => a === b && a / 2',
    ])
  })

  it('leaves string concatenation alone', () => {
    expect(mutantsOf('const f = (n) => "id-" + n')).toEqual([])
  })

  it('removes negation and keeps parentheses', () => {
    expect(results('function f(a, b) { return !(a && b) }')).toContain('function f(a, b) { return (a && b) }')
  })

  it('flips if-conditions without double negating', () => {
    expect(results('function f(a) { if (a) return 1 }')).toEqual(['function f(a) { if (!(a)) return 1 }'])
    expect(results('function f(a) { if (!a) return 1 }')).toEqual(['function f(a) { if (a) return 1 }'])
  })

  it('removes optional chaining', () => {
    expect(results('const f = (u) => u?.name')).toEqual(['const f = (u) => u.name'])
    expect(results('const f = (u) => u?.[0]')).toEqual(['const f = (u) => u[0]'])
    expect(results('const f = (cb) => cb?.()')).toContain('const f = (cb) => cb()')
  })

  it('removes call statements but not logging', () => {
    const src = 'async function f(db) {\n  console.log("saving")\n  await db.save()\n}'
    const mutants = mutantsOf(src)
    expect(mutants.map((m) => m.operator)).toEqual(['remove-call'])
    expect(mutants[0].line).toBe(3)
  })

  it('swaps well-known method pairs', () => {
    expect(results('const f = (xs) => xs.some(Boolean)')).toEqual(['const f = (xs) => xs.every(Boolean)'])
    expect(results('const f = (a, b) => Math.min(a, b)')).toEqual(['const f = (a, b) => Math.max(a, b)'])
  })

  it('handles update and compound assignment', () => {
    expect(results('function f() { let i = 0; i++; i += 2 }')).toEqual([
      'function f() { let i = 0; i--; i += 2 }',
      'function f() { let i = 0; i++; i -= 2 }',
    ])
  })

  it('records where each mutant is and which unit it belongs to', () => {
    const src = 'function a() { return 1 }\n\nfunction b(x) {\n  return x > 1\n}'
    const [m] = mutantsOf(src)
    expect(m).toMatchObject({
      unitId: 'a.ts#b',
      line: 4,
      column: 12,
      original: '>',
      replacement: '>=',
      description: '`>` changed to `>=`',
    })
  })

  it('ignores code outside units', () => {
    expect(mutantsOf('const LIMIT = 1 > 0')).toEqual([])
  })

  it('does not touch type annotations', () => {
    expect(results('function f(a: number | null): boolean { return a !== null }')).toEqual([
      'function f(a: number | null): boolean { return a === null }',
    ])
  })
})
