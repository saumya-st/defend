import { statusOf, type UnitStatus } from './schedule.ts'
import type { State } from './state.ts'
import type { Unit } from './units.ts'

export interface UnitCoverage {
  unit: Unit
  status: UnitStatus
  lines: number
}

export interface FileCoverage {
  file: string
  lines: number
  understoodLines: number
  percent: number
  units: UnitCoverage[]
}

export interface Coverage {
  lines: number
  understoodLines: number
  /** Share of function lines in units you have proven you understand, 0 to 100. */
  percent: number
  counts: Record<UnitStatus, number>
  files: FileCoverage[]
}

const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 1000) / 10)

/** Understanding coverage: like test coverage, but for the author's understanding. */
export function computeCoverage(units: Unit[], state: State): Coverage {
  const counts: Record<UnitStatus, number> = { new: 0, learning: 0, understood: 0, stale: 0 }
  const byFile = new Map<string, UnitCoverage[]>()
  for (const unit of units) {
    const status = statusOf(unit, state.units[unit.id])
    counts[status]++
    const list = byFile.get(unit.file) ?? []
    list.push({ unit, status, lines: unit.endLine - unit.startLine + 1 })
    byFile.set(unit.file, list)
  }

  const files = [...byFile.entries()].map(([file, list]) => {
    const lines = list.reduce((n, u) => n + u.lines, 0)
    const understoodLines = list.filter((u) => u.status === 'understood').reduce((n, u) => n + u.lines, 0)
    return { file, lines, understoodLines, percent: pct(understoodLines, lines), units: list }
  })
  files.sort((a, b) => a.file.localeCompare(b.file))

  const lines = files.reduce((n, f) => n + f.lines, 0)
  const understoodLines = files.reduce((n, f) => n + f.understoodLines, 0)
  return { lines, understoodLines, percent: pct(understoodLines, lines), counts, files }
}
