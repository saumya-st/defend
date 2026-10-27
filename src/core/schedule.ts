import type { Attempt, State, UnitState } from './state.ts'
import type { Unit } from './units.ts'

/** Days until the next review for each Leitner box. */
export const INTERVAL_DAYS = [0, 1, 3, 7, 14, 30]
/** A unit counts as understood from this box on: answered right at least twice in a row. */
export const UNDERSTOOD_BOX = 2

const DAY = 24 * 60 * 60 * 1000

export type UnitStatus = 'new' | 'learning' | 'understood' | 'stale'

export function statusOf(unit: Unit, us: UnitState | undefined): UnitStatus {
  if (!us) return 'new'
  if (us.hash !== unit.hash) return 'stale'
  return us.box >= UNDERSTOOD_BOX ? 'understood' : 'learning'
}

export function isDue(us: UnitState | undefined, now: Date): boolean {
  return !!us && new Date(us.due).getTime() <= now.getTime()
}

/**
 * Record an answer and schedule the next review. A right answer moves the
 * unit up one box; a wrong one sends it back to box 0. If the code changed
 * since the last answer, earlier progress only partly carries over.
 */
export function recordAnswer(state: State, unit: Unit, attempt: Omit<Attempt, 'at'>, now: Date): UnitState {
  const previous = state.units[unit.id]
  let box = previous?.box ?? 0
  if (previous && previous.hash !== unit.hash) box = Math.max(0, box - 2)
  box = attempt.correct ? Math.min(box + 1, INTERVAL_DAYS.length - 1) : 0

  const next: UnitState = {
    box,
    due: new Date(now.getTime() + INTERVAL_DAYS[box] * DAY).toISOString(),
    hash: unit.hash,
    attempts: [...(previous?.attempts ?? []), { ...attempt, at: now.toISOString() }],
  }
  state.units[unit.id] = next
  return next
}
