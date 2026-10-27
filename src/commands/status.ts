import pc from 'picocolors'
import { computeCoverage } from '../core/coverage.ts'
import { isDue } from '../core/schedule.ts'
import { loadState } from '../core/state.ts'
import { bar, STATUS_STYLE } from '../ui/render.ts'
import { loadProject } from './project.ts'

export function status(root: string, options: { json?: boolean }): number {
  const project = loadProject(root)
  const state = loadState(root)
  const coverage = computeCoverage(project.units, state)
  const now = new Date()
  const due = project.units.filter((u) => isDue(state.units[u.id], now)).length

  if (options.json) {
    const files = coverage.files.map((f) => ({
      ...f,
      units: f.units.map((u) => ({ id: u.unit.id, name: u.unit.name, startLine: u.unit.startLine, endLine: u.unit.endLine, status: u.status })),
    }))
    console.log(JSON.stringify({ ...coverage, due, files }, null, 2))
    return 0
  }

  if (project.units.length === 0) {
    console.log('No functions found. Check "sources" in defend.config.json.')
    return 1
  }

  console.log()
  console.log(`  ${pc.bold('Understanding coverage')}  ${bar(coverage.percent)} ${pc.bold(`${coverage.percent}%`)}`)
  console.log(pc.dim(`  ${coverage.understoodLines} of ${coverage.lines} lines in functions you have proven you understand`))
  console.log()

  const counts = (Object.keys(STATUS_STYLE) as (keyof typeof STATUS_STYLE)[])
    .map((s) => STATUS_STYLE[s].color(`${STATUS_STYLE[s].symbol} ${coverage.counts[s]} ${STATUS_STYLE[s].label}`))
    .join(pc.dim('  ·  '))
  console.log(`  ${counts}`)
  console.log()

  const width = Math.max(...coverage.files.map((f) => f.file.length))
  for (const file of coverage.files) {
    console.log(`  ${file.file.padEnd(width)}  ${bar(file.percent, 10)} ${String(file.percent).padStart(5)}%`)
    const names = file.units.map((u) => STATUS_STYLE[u.status].color(`${STATUS_STYLE[u.status].symbol} ${u.unit.name}`))
    console.log(`  ${' '.repeat(width)}  ${names.join('  ')}`)
  }
  console.log()
  if (due > 0) console.log(`  ${due} function${due === 1 ? ' is' : 's are'} due for review. Run ${pc.cyan('defend quiz')}.`)
  else console.log(`  Run ${pc.cyan('defend quiz')} to raise your coverage.`)
  console.log()
  return 0
}
