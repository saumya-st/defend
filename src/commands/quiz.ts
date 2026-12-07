import * as p from '@clack/prompts'
import pc from 'picocolors'
import { runnerOptions } from '../core/config.ts'
import { computeCoverage } from '../core/coverage.ts'
import { recentChanges } from '../core/git.ts'
import { recover, withMutatedFile } from '../core/guard.ts'
import { applyMutant, generateMutants } from '../core/mutate.ts'
import { buildSpotBug, buildWhichTest, type Question } from '../core/question.ts'
import { createRng } from '../core/random.ts'
import { runTests, type TestRun } from '../core/runner.ts'
import { recordAnswer } from '../core/schedule.ts'
import { orderMutants, rankUnits, type Candidate, type Reason } from '../core/select.ts'
import { loadState, saveState, type QuestionKind } from '../core/state.ts'
import { renderSnippet } from '../ui/render.ts'
import { loadProject } from './project.ts'

export interface QuizOptions {
  count: number
  files?: string[]
  kind?: QuestionKind
  seed?: number
}

const REASONS: Record<Reason, string> = {
  due: 'due for review',
  changed: 'changed recently',
  stale: 'changed since you last proved it',
  new: 'not asked yet',
  learning: 'still learning',
}

/** How many mutants to try per function before moving on to the next one. */
const TRIES_PER_UNIT = 3

function failingSummary(run: TestRun): string {
  if (run.status === 'timeout') return 'The test run timed out.'
  const names = run.failed.slice(0, 5).map((t) => `  ✗ ${t.name}${t.message ? pc.dim(` (${t.message})`) : ''}`)
  return names.length > 0 ? names.join('\n') : run.output.split(/\r?\n/).slice(-15).join('\n')
}

export async function quiz(root: string, options: QuizOptions): Promise<number> {
  p.intro(pc.inverse(' defend quiz '))
  const restored = recover(root)
  if (restored) p.log.warn(`Restored ${restored}, which an interrupted run had left changed.`)

  const project = loadProject(root, options.files)
  for (const s of project.skipped) p.log.warn(`Skipped ${s.file}: ${s.reason}`)
  if (project.units.length === 0) {
    p.outro('No functions found to ask about. Check "sources" in defend.config.json.')
    return 1
  }

  const spin = p.spinner()
  spin.start('Running your tests once to get the answer key')
  const baseline = await runTests(root, runnerOptions(project.config))
  if (baseline.status !== 'passed') {
    spin.error('Your tests need to pass first')
    p.log.message(failingSummary(baseline))
    p.outro('Defend uses your passing test suite as the answer key. Fix the failures above and try again.')
    return 1
  }
  spin.stop(`${baseline.tests.length || 'All'} tests pass (${(baseline.durationMs / 1000).toFixed(1)}s)`)

  const namedTests = baseline.tests.length > 0
  if (!namedTests && options.kind === 'which-test') {
    p.outro('Your test runner does not report test names, so Defend cannot ask which test fails. Try --kind spot-bug.')
    return 1
  }
  if (!namedTests && options.kind !== 'spot-bug') {
    p.log.warn('Your test runner does not report test names, so questions will be about spotting bugs.')
  }
  const mutantTimeout = Math.min(project.config.timeoutMs, Math.max(10_000, baseline.durationMs * 3 + 5_000))

  const state = loadState(root)
  const rng = createRng(options.seed)
  const before = computeCoverage(project.units, state).percent
  const candidates = rankUnits(project.units, state, recentChanges(root), new Date(), rng)

  const nextQuestion = async (candidate: Candidate, asked: number): Promise<Question | null> => {
    const { unit, changedLines } = candidate
    const src = project.sources.get(unit.file)!
    const mutants = orderMutants(generateMutants(src, unit.file, [unit]), changedLines, rng)
    if (mutants.length === 0) return null

    const spotBug = options.kind === 'spot-bug' || (options.kind === undefined && (!namedTests || asked % 3 === 2))
    if (spotBug || !namedTests) {
      for (const m of mutants) {
        const q = buildSpotBug(unit, m, src, rng)
        if (q) return q
      }
      if (options.kind === 'spot-bug' || !namedTests) return null
    }

    for (const m of mutants.slice(0, TRIES_PER_UNIT)) {
      spin.start(`Trying a change in ${unit.name}()`)
      const run = await withMutatedFile(root, unit.file, applyMutant(src, m), () =>
        runTests(root, runnerOptions(project.config, mutantTimeout, unit.file)),
      )
      spin.stop(`Prepared a question about ${unit.name}()`)
      const q = buildWhichTest(unit, m, run, baseline, rng)
      if (q) return q
    }
    return null
  }

  let asked = 0
  let right = 0
  for (const candidate of candidates) {
    if (asked >= options.count) break
    const q = await nextQuestion(candidate, asked)
    if (!q) continue
    asked++

    const src = project.sources.get(q.unit.file)!
    const srcLines = src.split(/\r?\n/)
    p.log.step(`${pc.bold(`Question ${asked} of ${options.count}`)}  ${pc.dim(`${q.unit.file} · ${REASONS[candidate.reason]}`)}`)
    if (q.kind === 'which-test') {
      const after = applyMutant(src, q.mutant).split(/\r?\n/)[q.mutant.line - 1] ?? ''
      p.log.message(renderSnippet(src, q.unit, { line: q.mutant.line, before: srcLines[q.mutant.line - 1] ?? '', after }))
    } else {
      p.log.message(renderSnippet(applyMutant(src, q.mutant), q.unit))
    }

    const answer = await p.select({
      message: q.prompt,
      options: q.choices.map((c, i) => ({ value: i, label: c.label })),
    })
    if (p.isCancel(answer)) {
      saveState(root, state)
      p.cancel('Stopped. Your progress so far is saved.')
      return 0
    }

    const correct = q.choices[answer].correct
    if (correct) {
      right++
      p.log.success(`${pc.green('Right.')} ${q.verdict}`)
    } else {
      const answers = q.choices.filter((c) => c.correct).map((c) => c.label)
      p.log.error(`${pc.red('Not quite.')} ${q.verdict} The answer: ${answers.join(' / ')}`)
    }
    p.log.message(pc.dim(q.explanation.join('\n')))

    recordAnswer(state, q.unit, { kind: q.kind, mutantId: q.mutant.id, correct }, new Date())
    saveState(root, state)
  }

  if (asked === 0) {
    p.outro('Nothing to ask right now: every function is either understood and not due, or has nothing to mutate.')
    return 0
  }
  const after = computeCoverage(project.units, state).percent
  const change = after === before ? '' : pc.green(` (${after > before ? '+' : ''}${(after - before).toFixed(1)})`)
  p.outro(`${right}/${asked} right · understanding coverage ${pc.bold(`${after}%`)}${change}`)
  return 0
}
