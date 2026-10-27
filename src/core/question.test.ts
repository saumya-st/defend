import { describe, expect, it } from 'vitest'
import { generateMutants } from './mutate.ts'
import { buildSpotBug, buildWhichTest, NO_TEST_FAILS, RUN_CRASHES, relevance } from './question.ts'
import { createRng } from './random.ts'
import type { TestCase, TestRun } from './runner.ts'
import { orderMutants, rankUnits } from './select.ts'
import { recordAnswer } from './schedule.ts'
import { emptyState } from './state.ts'
import { findUnits } from './units.ts'

const SRC = [
  'export function shipping(amount) {',
  '  if (amount >= 499) return 0',
  '  const fee = 49',
  '  return fee',
  '}',
  'export const subtotal = (items) => items.length',
].join('\n')

const units = findUnits(SRC, 'src/cart.js')
const shipping = units[0]
const boundary = generateMutants(SRC, 'src/cart.js', [shipping]).find((m) => m.operator === 'boundary')!

const test = (name: string, status: 'passed' | 'failed' = 'passed', message?: string): TestCase => ({ name, file: 'test/cart.test.js', status, message })
const baseline: TestRun = {
  status: 'passed',
  tests: [test('shipping is free from 499'), test('small orders pay shipping'), test('subtotal counts items'), test('users have names')],
  failed: [],
  exitCode: 0,
  durationMs: 10,
  output: '',
}
const runWith = (status: TestRun['status'], failed: TestCase[]): TestRun => ({ ...baseline, status, failed, tests: baseline.tests, output: 'SyntaxError: boom' })

describe('buildWhichTest', () => {
  it('uses the failing test as the answer and passing tests as distractors', () => {
    const run = runWith('failed', [test('shipping is free from 499', 'failed', 'expected 49 to equal 0')])
    const q = buildWhichTest(shipping, boundary, run, baseline, createRng(1))!
    expect(q.prompt).toBe('In shipping(), line 2: `>=` changed to `>`. What happens when you run your tests?')
    expect(q.choices.filter((c) => c.correct).map((c) => c.label)).toEqual(['shipping is free from 499'])
    expect(q.choices.at(-1)!.label).toBe(NO_TEST_FAILS)
    expect(q.choices).toHaveLength(4)
    expect(q.verdict).toBe('Caught by 1 test.')
    expect(q.explanation[0]).toBe('"shipping is free from 499" fails: expected 49 to equal 0')
  })

  it('makes "no test fails" the answer for a surviving mutant, with a hint', () => {
    const q = buildWhichTest(shipping, boundary, runWith('passed', []), baseline, createRng(1))!
    expect(q.choices.find((c) => c.correct)!.label).toBe(NO_TEST_FAILS)
    expect(q.explanation).toContain('Add a test for the exact boundary value.')
  })

  it('handles a crashed run', () => {
    const q = buildWhichTest(shipping, boundary, runWith('failed', []), baseline, createRng(1))!
    expect(q.choices.find((c) => c.correct)!.label).toBe(RUN_CRASHES)
    expect(q.explanation).toEqual(['SyntaxError: boom'])
  })

  it('skips runs that timed out', () => {
    expect(buildWhichTest(shipping, boundary, runWith('timeout', []), baseline, createRng(1))).toBeNull()
  })
})

describe('buildSpotBug', () => {
  it('offers the changed line among other real lines', () => {
    const q = buildSpotBug(shipping, boundary, SRC, createRng(2))!
    expect(q.choices.find((c) => c.correct)!.label).toBe('line 2: if (amount > 499) return 0')
    expect(q.choices.length).toBeGreaterThanOrEqual(3)
    expect(q.choices.every((c) => /^line \d+: \S/.test(c.label))).toBe(true)
    expect(q.explanation[1]).toBe('  if (amount >= 499) return 0')
  })

  it('needs a function with a few lines', () => {
    const [m] = generateMutants('const f = (a) => a > 1', 'a.js', findUnits('const f = (a) => a > 1', 'a.js'))
    expect(buildSpotBug(findUnits('const f = (a) => a > 1', 'a.js')[0], m, 'const f = (a) => a > 1', createRng(1))).toBeNull()
  })
})

describe('relevance', () => {
  it('prefers tests that mention the function', () => {
    expect(relevance(shipping, test('shipping is free from 499'))).toBeGreaterThan(relevance(shipping, test('users have names')))
  })
})

describe('rankUnits', () => {
  const now = new Date('2026-10-28T10:00:00Z')

  it('puts recently changed code before untouched code', () => {
    const changes = new Map([['src/cart.js', new Set([6])]])
    const ranked = rankUnits(units, emptyState(), changes, now, createRng(1))
    expect(ranked.map((c) => [c.unit.name, c.reason])).toEqual([
      ['subtotal', 'changed'],
      ['shipping', 'new'],
    ])
  })

  it('leaves out understood units that are not due', () => {
    const state = emptyState()
    const attempt = { kind: 'which-test' as const, mutantId: 'x', correct: true }
    recordAnswer(state, shipping, attempt, now)
    recordAnswer(state, shipping, attempt, now)
    expect(rankUnits(units, state, new Map(), now, createRng(1)).map((c) => c.unit.name)).toEqual(['subtotal'])
  })

  it('brings units back when they are due', () => {
    const state = emptyState()
    recordAnswer(state, shipping, { kind: 'which-test', mutantId: 'x', correct: false }, now)
    expect(rankUnits(units, state, new Map(), now, createRng(1))[0]).toMatchObject({ reason: 'due' })
  })
})

describe('orderMutants', () => {
  it('tries changed lines first and varies the operators', () => {
    const all = generateMutants(SRC, 'src/cart.js', [shipping])
    const ordered = orderMutants(all, new Set([2]), createRng(3))
    expect(ordered[0].line).toBe(2)
    const firstTwoOnLine2 = ordered.filter((m) => m.line === 2).slice(0, 2).map((m) => m.operator)
    expect(new Set(firstTwoOnLine2).size).toBe(firstTwoOnLine2.length)
  })
})
