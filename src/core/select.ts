import type { Mutant } from './mutate.ts'
import type { Rng } from './random.ts'
import { shuffle } from './random.ts'
import { isDue, statusOf } from './schedule.ts'
import type { State } from './state.ts'
import type { Unit } from './units.ts'

export type Reason = 'due' | 'changed' | 'stale' | 'new' | 'learning'

export interface Candidate {
  unit: Unit
  reason: Reason
  score: number
  /** Lines of this unit changed recently. */
  changedLines: Set<number>
}

const DAY = 24 * 60 * 60 * 1000

/**
 * Order units by how useful a question about them is right now: reviews that
 * are due first, then recently changed code you have not proven, then code
 * that changed since you proved it, then code never asked about. Units you
 * already understand and are not due are left out.
 */
export function rankUnits(units: Unit[], state: State, changes: Map<string, Set<number>>, now: Date, rng: Rng): Candidate[] {
  const candidates: Candidate[] = []
  for (const unit of units) {
    const us = state.units[unit.id]
    const status = statusOf(unit, us)
    const fileChanges = changes.get(unit.file)
    const changedLines = new Set<number>()
    if (fileChanges) for (let n = unit.startLine; n <= unit.endLine; n++) if (fileChanges.has(n)) changedLines.add(n)
    const size = Math.min(unit.endLine - unit.startLine + 1, 40)

    let reason: Reason
    let score: number
    if (status === 'stale') {
      reason = 'stale'
      score = 70 + changedLines.size
    } else if (us && isDue(us, now)) {
      reason = 'due'
      score = 100 + Math.min((now.getTime() - new Date(us.due).getTime()) / DAY, 30)
    } else if (changedLines.size > 0 && status !== 'understood') {
      reason = 'changed'
      score = 80 + Math.min(changedLines.size, 20)
    } else if (status === 'new') {
      reason = 'new'
      score = 40 + size / 2
    } else if (status === 'learning') {
      reason = 'learning'
      score = 10
    } else {
      continue
    }
    candidates.push({ unit, reason, score: score + rng(), changedLines })
  }
  return candidates.sort((a, b) => b.score - a.score)
}

/** Mutants for a unit in the order to try them: recently changed lines first, then a varied mix of operators. */
export function orderMutants(mutants: Mutant[], changedLines: Set<number>, rng: Rng): Mutant[] {
  const shuffled = shuffle(mutants, rng)
  const seen = new Set<string>()
  const fresh: Mutant[] = []
  const repeats: Mutant[] = []
  for (const m of shuffled) {
    if (seen.has(m.operator)) repeats.push(m)
    else {
      seen.add(m.operator)
      fresh.push(m)
    }
  }
  const varied = [...fresh, ...repeats]
  if (changedLines.size === 0) return varied
  return [...varied.filter((m) => changedLines.has(m.line)), ...varied.filter((m) => !changedLines.has(m.line))]
}
