import { describe, expect, it } from 'vitest'
import { computeCoverage } from './coverage.ts'
import { isDue, recordAnswer, statusOf } from './schedule.ts'
import { emptyState } from './state.ts'
import type { Unit } from './units.ts'

const unit = (name: string, lines: number, hash = 'h1', file = 'src/a.js'): Unit => ({
  id: `${file}#${name}`,
  name,
  file,
  start: 0,
  end: 1,
  startLine: 1,
  endLine: lines,
  hash,
})

const NOW = new Date('2026-10-28T10:00:00Z')
const days = (iso: string) => (new Date(iso).getTime() - NOW.getTime()) / 86_400_000
const answer = (correct: boolean) => ({ kind: 'which-test' as const, mutantId: '1:1:boundary', correct })

describe('recordAnswer', () => {
  it('moves up one box per right answer and spaces reviews out', () => {
    const state = emptyState()
    const u = unit('f', 5)
    expect(days(recordAnswer(state, u, answer(true), NOW).due)).toBe(1)
    expect(days(recordAnswer(state, u, answer(true), NOW).due)).toBe(3)
    expect(days(recordAnswer(state, u, answer(true), NOW).due)).toBe(7)
    expect(state.units[u.id].box).toBe(3)
    expect(state.units[u.id].attempts).toHaveLength(3)
  })

  it('sends a unit back to box 0 on a wrong answer, due immediately', () => {
    const state = emptyState()
    const u = unit('f', 5)
    recordAnswer(state, u, answer(true), NOW)
    recordAnswer(state, u, answer(true), NOW)
    const after = recordAnswer(state, u, answer(false), NOW)
    expect(after.box).toBe(0)
    expect(isDue(after, NOW)).toBe(true)
  })

  it('only partly keeps progress when the code has changed', () => {
    const state = emptyState()
    for (let i = 0; i < 4; i++) recordAnswer(state, unit('f', 5, 'old'), answer(true), NOW)
    expect(state.units['src/a.js#f'].box).toBe(4)
    recordAnswer(state, unit('f', 5, 'new'), answer(true), NOW)
    expect(state.units['src/a.js#f']).toMatchObject({ box: 3, hash: 'new' })
  })
})

describe('statusOf', () => {
  it('is new, learning, understood, then stale when the code changes', () => {
    const state = emptyState()
    const u = unit('f', 5)
    expect(statusOf(u, state.units[u.id])).toBe('new')
    recordAnswer(state, u, answer(true), NOW)
    expect(statusOf(u, state.units[u.id])).toBe('learning')
    recordAnswer(state, u, answer(true), NOW)
    expect(statusOf(u, state.units[u.id])).toBe('understood')
    expect(statusOf({ ...u, hash: 'h2' }, state.units[u.id])).toBe('stale')
  })
})

describe('computeCoverage', () => {
  it('weights units by their number of lines', () => {
    const state = emptyState()
    const big = unit('big', 30)
    const small = unit('small', 10, 'h1', 'src/b.js')
    recordAnswer(state, big, answer(true), NOW)
    recordAnswer(state, big, answer(true), NOW)
    const cov = computeCoverage([big, small], state)
    expect(cov).toMatchObject({ lines: 40, understoodLines: 30, percent: 75 })
    expect(cov.counts).toEqual({ new: 1, learning: 0, understood: 1, stale: 0 })
    expect(cov.files.map((f) => [f.file, f.percent])).toEqual([
      ['src/a.js', 100],
      ['src/b.js', 0],
    ])
  })

  it('is zero for an empty project', () => {
    expect(computeCoverage([], emptyState()).percent).toBe(0)
  })
})

describe('recordAnswer at the top box', () => {
  it('stays in the last box with a 30-day interval', () => {
    const state = emptyState()
    const u = unit('f', 5)
    for (let i = 0; i < 8; i++) recordAnswer(state, u, answer(true), NOW)
    expect(state.units[u.id].box).toBe(5)
    expect(days(state.units[u.id].due)).toBe(30)
  })
})
