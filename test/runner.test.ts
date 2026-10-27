import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { withMutatedFile } from '../src/core/guard.ts'
import { applyMutant, generateMutants } from '../src/core/mutate.ts'
import { parseJestJson, runTests } from '../src/core/runner.ts'
import { findUnits } from '../src/core/units.ts'
import { copyShop } from './helpers.ts'

const NODE = { kind: 'node', timeoutMs: 20_000 } as const

async function runMutant(root: string, file: string, unitName: string, original: string) {
  const src = readFileSync(join(root, file), 'utf8')
  const units = findUnits(src, file).filter((u) => u.name === unitName)
  const mutant = generateMutants(src, file, units).find((m) => m.original === original)!
  return withMutatedFile(root, file, applyMutant(src, mutant), () => runTests(root, NODE))
}

describe('runTests with node:test', () => {
  it('reports every test of a passing suite', async () => {
    const run = await runTests(copyShop(), NODE)
    expect(run.status).toBe('passed')
    expect(run.tests).toHaveLength(11)
    expect(run.failed).toEqual([])
  })

  it('names the test that kills a mutant, with its assertion message', async () => {
    const root = copyShop()
    const run = await runMutant(root, 'src/cart.js', 'shipping', '>=')
    expect(run.status).toBe('failed')
    expect(run.failed.map((t) => t.name)).toEqual(['shipping is free from exactly 499'])
    expect(run.failed[0].message).toMatch(/49/)
    expect(readFileSync(join(root, 'src/cart.js'), 'utf8')).toContain('amount >= FREE_SHIPPING_FROM')
  })

  it('reports a surviving mutant as passed', async () => {
    const run = await runMutant(copyShop(), 'src/users.js', 'canCheckout', '>')
    expect(run.status).toBe('passed')
  })
})

describe('parseJestJson', () => {
  it('reads vitest and jest reports', () => {
    const report = JSON.stringify({
      testResults: [
        {
          name: '/p/cart.test.ts',
          assertionResults: [
            { fullName: 'cart > adds items', status: 'passed', failureMessages: [] },
            { fullName: 'cart > free shipping', status: 'failed', failureMessages: ['AssertionError: expected 49 to be 0\n    at ...'] },
            { fullName: 'cart > later', status: 'pending' },
          ],
        },
      ],
    })
    expect(parseJestJson(report)).toEqual([
      { name: 'cart > adds items', file: '/p/cart.test.ts', status: 'passed', message: undefined },
      { name: 'cart > free shipping', file: '/p/cart.test.ts', status: 'failed', message: 'AssertionError: expected 49 to be 0' },
    ])
  })
})
