import { applyMutant, type Mutant, type Operator } from './mutate.ts'
import { shuffle, type Rng } from './random.ts'
import type { TestCase, TestRun } from './runner.ts'
import type { QuestionKind } from './state.ts'
import type { Unit } from './units.ts'

export interface Choice {
  label: string
  correct: boolean
}

export interface Question {
  kind: QuestionKind
  unit: Unit
  mutant: Mutant
  prompt: string
  choices: Choice[]
  /** One line shown after answering, e.g. "Caught by 1 test". */
  verdict: string
  /** Shown after answering: the evidence behind the right answer. */
  explanation: string[]
}

export const NO_TEST_FAILS = 'No test fails: this bug would slip through'
export const RUN_CRASHES = 'The test run crashes before tests can report'

/** What to test so a surviving mutant would be caught. */
export const HINTS: Record<Operator, string> = {
  boundary: 'Add a test for the exact boundary value.',
  equality: 'Add one test where both sides are equal and one where they differ.',
  arithmetic: 'Assert the exact number this calculation should produce.',
  logical: 'Add a test where only one of the two conditions is true.',
  nullish: 'Add a test where the value is 0, "" or false: `??` keeps those, `||` replaces them.',
  'remove-not': 'Add a test for the case this `!` guards against.',
  'negate-condition': 'Add tests that go down both branches of this if.',
  boolean: 'Assert the value this flag leads to.',
  assignment: 'Assert the value right after it is updated.',
  update: 'Assert the value right after it is updated.',
  'optional-chain': 'Add a test where this value is null or undefined.',
  'remove-call': 'Assert that this call actually happened, with a spy or by checking its effect.',
  'method-swap': 'Add a test where the two methods give different answers.',
}

function words(text: string): Set<string> {
  return new Set(
    text
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2),
  )
}

const stem = (path: string) => (path.split(/[\\/]/).pop() ?? '').split('.')[0].toLowerCase()

/** How likely a test is to be about this unit, from shared words and file names. */
export function relevance(unit: Unit, test: TestCase): number {
  const unitWords = words(unit.name)
  let score = 0
  for (const w of words(test.name)) if (unitWords.has(w)) score += 2
  if (test.file && stem(test.file) === stem(unit.file)) score += 1
  return score
}

function relatedTests(unit: Unit, tests: TestCase[], exclude: Set<string>, rng: Rng): string[] {
  const names = new Map<string, number>()
  for (const t of shuffle(tests, rng)) {
    if (exclude.has(t.name) || names.has(t.name)) continue
    names.set(t.name, relevance(unit, t))
  }
  return [...names.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name)
}

const where = (unit: Unit, m: Mutant) => `${unit.name}(), line ${m.line}`

/**
 * "Which test fails?" The options are real test names; the answer key is the
 * test run on the mutant. Returns null when the run gives no usable answer.
 */
export function buildWhichTest(unit: Unit, mutant: Mutant, run: TestRun, baseline: TestRun, rng: Rng): Question | null {
  if (run.status === 'timeout') return null
  const failedNames = [...new Set(run.failed.map((t) => t.name))]
  const crashed = run.status === 'failed' && failedNames.length === 0
  const survived = run.status === 'passed'
  const others = relatedTests(unit, baseline.tests, new Set(failedNames), rng)

  let correct: string
  let distractors: string[]
  if (survived) {
    correct = NO_TEST_FAILS
    distractors = others.slice(0, 3)
  } else if (crashed) {
    correct = RUN_CRASHES
    distractors = [...others.slice(0, 2), NO_TEST_FAILS]
  } else {
    const ranked = relatedTests(unit, run.failed, new Set(), rng)
    correct = ranked[0]
    distractors = [...others.slice(0, 2), NO_TEST_FAILS]
  }

  const tests = shuffle([correct, ...distractors].filter((c) => c !== NO_TEST_FAILS && c !== RUN_CRASHES), rng)
  const fixed = [correct, ...distractors].filter((c) => c === RUN_CRASHES || c === NO_TEST_FAILS)
  const choices = [...tests, ...fixed].map((label) => ({ label, correct: label === correct }))

  let verdict: string
  const explanation: string[] = []
  if (survived) {
    verdict = 'No test caught this change.'
    explanation.push('Every test still passes, so nothing in your tests checks this line.', HINTS[mutant.operator])
  } else if (crashed) {
    verdict = 'The change crashes the test run.'
    const firstError = run.output.split(/\r?\n/).find((l) => /error/i.test(l))
    if (firstError) explanation.push(firstError.trim())
  } else {
    verdict = `Caught by ${failedNames.length} test${failedNames.length === 1 ? '' : 's'}.`
    for (const t of run.failed.slice(0, 3)) explanation.push(`"${t.name}" fails${t.message ? `: ${t.message}` : ''}`)
    if (failedNames.length > 3) explanation.push(`...and ${failedNames.length - 3} more`)
    if (failedNames.length > 1) explanation.push('Any of the failing tests counts as a right answer.')
  }

  const failedSet = new Set(failedNames)
  return {
    kind: 'which-test',
    unit,
    mutant,
    prompt: `In ${where(unit, mutant)}: ${mutant.description}. What happens when you run your tests?`,
    choices: choices.map((c) => ({ ...c, correct: c.correct || failedSet.has(c.label) })),
    verdict,
    explanation,
  }
}

const TRIVIAL_LINE = /^[\s{}()[\];,]*$/

/**
 * "Spot the bug": the function with one change and no hint. The answer key is
 * the line Defend changed. Returns null when the function is too small.
 */
export function buildSpotBug(unit: Unit, mutant: Mutant, src: string, rng: Rng): Question | null {
  if (mutant.operator === 'remove-call') return null
  const mutatedLines = applyMutant(src, mutant).split(/\r?\n/)
  const originalLines = src.split(/\r?\n/)
  const candidates: number[] = []
  for (let n = unit.startLine; n <= unit.endLine; n++) {
    if (n !== mutant.line && !TRIVIAL_LINE.test(mutatedLines[n - 1] ?? '')) candidates.push(n)
  }
  if (candidates.length < 2) return null

  const picked = [mutant.line, ...shuffle(candidates, rng).slice(0, 3)].sort((a, b) => a - b)
  const label = (n: number) => {
    const text = (mutatedLines[n - 1] ?? '').trim()
    return `line ${n}: ${text.length > 70 ? `${text.slice(0, 67)}...` : text}`
  }

  return {
    kind: 'spot-bug',
    unit,
    mutant,
    prompt: `One small change was made to ${unit.name}(). Which line now has the bug?`,
    choices: picked.map((n) => ({ label: label(n), correct: n === mutant.line })),
    verdict: `The bug is on line ${mutant.line}.`,
    explanation: [`${mutant.description}. The original line was:`, `  ${(originalLines[mutant.line - 1] ?? '').trim()}`],
  }
}
