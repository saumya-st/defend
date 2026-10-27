import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export type QuestionKind = 'which-test' | 'spot-bug'

export interface Attempt {
  at: string
  kind: QuestionKind
  mutantId: string
  correct: boolean
}

export interface UnitState {
  /** Leitner box, 0 (new or just missed) to 5 (well known). */
  box: number
  /** When the unit should be asked about again (ISO date). */
  due: string
  /** Source hash when last answered; a different hash means the code changed since. */
  hash: string
  attempts: Attempt[]
}

export interface State {
  version: 1
  units: Record<string, UnitState>
}

const statePath = (root: string) => join(root, '.defend', 'state.json')

export function emptyState(): State {
  return { version: 1, units: {} }
}

export function loadState(root: string): State {
  const path = statePath(root)
  if (!existsSync(path)) return emptyState()
  const state = JSON.parse(readFileSync(path, 'utf8')) as State
  if (state.version !== 1) throw new Error(`Unsupported state version ${String(state.version)} in ${path}`)
  return state
}

/** Write atomically so a crash never leaves half a file. */
export function saveState(root: string, state: State): void {
  const path = statePath(root)
  mkdirSync(join(root, '.defend'), { recursive: true })
  writeFileSync(`${path}.tmp`, `${JSON.stringify(state, null, 2)}\n`)
  renameSync(`${path}.tmp`, path)
}
