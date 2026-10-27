import pc from 'picocolors'
import { runnerOptions } from '../core/config.ts'
import { recover, withMutatedFile } from '../core/guard.ts'
import { applyMutant, generateMutants } from '../core/mutate.ts'
import { relevance } from '../core/question.ts'
import { runTests } from '../core/runner.ts'
import { loadProject } from './project.ts'

/** List every mutant in a file and, with `run`, test each one: a small mutation-testing report. */
export async function mutants(root: string, file: string, options: { run?: boolean }): Promise<number> {
  recover(root)
  const project = loadProject(root, [file])
  if (project.skipped.length > 0) {
    console.error(`Could not read ${file}: ${project.skipped[0].reason}`)
    return 1
  }
  const src = project.sources.get(file)!
  const all = generateMutants(src, file, project.units)
  if (all.length === 0) {
    console.log(`No mutants in ${file}.`)
    return 0
  }

  let baselineMs = 0
  if (options.run) {
    const baseline = await runTests(root, runnerOptions(project.config))
    if (baseline.status !== 'passed') {
      console.error('Your tests need to pass before mutants can be judged.')
      return 1
    }
    baselineMs = baseline.durationMs
  }
  const timeoutMs = Math.min(project.config.timeoutMs, Math.max(10_000, baselineMs * 3 + 5_000))

  let killed = 0
  let survived = 0
  console.log()
  for (const unit of project.units) {
    const own = all.filter((m) => m.unitId === unit.id)
    if (own.length === 0) continue
    console.log(`  ${pc.bold(`${unit.name}()`)}`)
    for (const m of own) {
      const where = pc.dim(`${String(m.line).padStart(4)}:${String(m.column).padEnd(3)}`)
      if (!options.run) {
        console.log(`  ${where} ${m.description}`)
        continue
      }
      const run = await withMutatedFile(root, file, applyMutant(src, m), () => runTests(root, runnerOptions(project.config, timeoutMs, file)))
      if (run.status === 'passed') {
        survived++
        console.log(`  ${where} ${pc.yellow('survived')}  ${m.description}`)
      } else {
        killed++
        const best = [...run.failed].sort((a, b) => relevance(unit, b) - relevance(unit, a))[0]
        const by = run.status === 'timeout' ? 'timed out' : best ? `"${best.name}"` : 'a crash'
        console.log(`  ${where} ${pc.green('killed  ')}  ${m.description} ${pc.dim(`by ${by}`)}`)
      }
    }
  }
  console.log()
  if (options.run) {
    const score = Math.round((killed / (killed + survived)) * 100)
    console.log(`  Mutation score ${pc.bold(`${score}%`)}: your tests caught ${killed} of ${killed + survived} small bugs.`)
    if (survived > 0) console.log(pc.dim('  Each survivor is a line your tests do not really check.'))
  } else {
    console.log(pc.dim(`  ${all.length} mutants. Add --run to see which ones your tests catch.`))
  }
  console.log()
  return 0
}
