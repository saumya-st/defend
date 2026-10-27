import pc from 'picocolors'
import type { UnitStatus } from '../core/schedule.ts'
import type { Unit } from '../core/units.ts'

const MAX_LINES = 24

export interface Mark {
  line: number
  before: string
  after: string
}

/**
 * Show a function with line numbers. With a mark, the marked line is shown
 * twice, as a diff: the original in red and the changed version in green.
 */
export function renderSnippet(src: string, unit: Unit, mark?: Mark): string {
  const lines = src.split(/\r?\n/)
  let from = unit.startLine
  let to = unit.endLine
  if (to - from + 1 > MAX_LINES) {
    const centre = mark?.line ?? from
    from = Math.max(unit.startLine, centre - Math.floor(MAX_LINES / 2))
    to = Math.min(unit.endLine, from + MAX_LINES - 1)
  }
  const width = String(to).length
  const out: string[] = []
  if (from > unit.startLine) out.push(pc.dim(`${' '.repeat(width)}   ...`))
  for (let n = from; n <= to; n++) {
    const num = String(n).padStart(width)
    if (mark && n === mark.line) {
      out.push(pc.red(`${num} - ${mark.before}`))
      out.push(pc.green(`${' '.repeat(width)} + ${mark.after}`))
    } else {
      out.push(`${pc.dim(num)}   ${lines[n - 1] ?? ''}`)
    }
  }
  if (to < unit.endLine) out.push(pc.dim(`${' '.repeat(width)}   ...`))
  return out.join('\n')
}

export function bar(percent: number, width = 20): string {
  const filled = Math.round((percent / 100) * width)
  return pc.green('█'.repeat(filled)) + pc.dim('░'.repeat(width - filled))
}

export const STATUS_STYLE: Record<UnitStatus, { symbol: string; color: (s: string) => string; label: string }> = {
  understood: { symbol: '✓', color: pc.green, label: 'understood' },
  learning: { symbol: '~', color: pc.yellow, label: 'learning' },
  stale: { symbol: '!', color: pc.magenta, label: 'changed since' },
  new: { symbol: '·', color: pc.dim, label: 'not asked yet' },
}
