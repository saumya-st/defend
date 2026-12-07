import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadProject } from '../src/commands/project.ts'
import { quiz } from '../src/commands/quiz.ts'
import { NO_TEST_FAILS, type Question } from '../src/core/question.ts'
import { recordAnswer } from '../src/core/schedule.ts'
import { emptyState, loadState, saveState } from '../src/core/state.ts'
import { copyShop } from './helpers.ts'

/** How the scripted user answers each question, in order. */
type Answer = 'right' | 'wrong' | 'cancel'

const ui = vi.hoisted(() => ({
  answers: [] as string[],
  asked: [] as unknown[],
  lines: [] as string[],
  outro: '',
  cancelled: '',
}))

vi.mock('@clack/prompts', () => {
  const say = (kind: string) => (msg: string) => void ui.lines.push(`${kind} ${msg}`)
  return {
    intro: vi.fn(),
    outro: vi.fn((msg: string) => void (ui.outro = msg)),
    cancel: vi.fn((msg: string) => void (ui.cancelled = msg)),
    log: { warn: say('warn'), step: say('step'), message: say('message'), success: say('success'), error: say('error'), info: say('info') },
    spinner: () => ({ start: say('spin'), stop: say('done'), error: say('spin-error') }),
    isCancel: (value: unknown) => typeof value === 'symbol',
    select: vi.fn(async () => {
      const q = ui.asked.at(-1) as Question
      const answer = ui.answers.shift() ?? 'right'
      if (answer === 'cancel') return Symbol.for('cancel')
      return q.choices.findIndex((c) => c.correct === (answer === 'right'))
    }),
  }
})

// Record each question the quiz builds, so the scripted user knows the answer key.
vi.mock('../src/core/question.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/core/question.ts')>()
  const record = <A extends unknown[]>(build: (...args: A) => Question | null) => (...args: A) => {
    const q = build(...args)
    if (q) ui.asked.push(q)
    return q
  }
  return { ...real, buildWhichTest: record(real.buildWhichTest), buildSpotBug: record(real.buildSpotBug) }
})

const plain = (s: string) => stripVTControlCharacters(s)
const output = () => ui.lines.map(plain).join('\n')
const questions = () => ui.asked as Question[]

function script(...answers: Answer[]) {
  ui.answers = answers
}

function snapshot(root: string) {
  return ['src/cart.js', 'src/users.js'].map((f) => readFileSync(join(root, f), 'utf8'))
}

beforeEach(() => {
  ui.answers = []
  ui.asked = []
  ui.lines = []
  ui.outro = ''
  ui.cancelled = ''
})

describe('defend quiz', () => {
  it('grades right answers against the test run and saves progress', async () => {
    const root = copyShop()
    const before = snapshot(root)
    script('right', 'right')

    expect(await quiz(root, { count: 2, seed: 1 })).toBe(0)

    expect(questions()).toHaveLength(2)
    expect(plain(ui.outro)).toMatch(/^2\/2 right · understanding coverage 0%$/)
    expect(output()).toContain('Question 1 of 2')
    expect(output()).toContain('Right.')
    const units = Object.values(loadState(root).units)
    expect(units).toHaveLength(2)
    expect(units.every((u) => u.box === 1 && u.attempts[0].correct)).toBe(true)
    expect(snapshot(root)).toEqual(before)
    expect(existsSync(join(root, '.defend', 'inflight.json'))).toBe(false)
  })

  it('uses real test names as the answers to which-test questions', async () => {
    const root = copyShop()
    script('right')
    await quiz(root, { count: 1, seed: 1, kind: 'which-test' })

    const [q] = questions()
    expect(q.kind).toBe('which-test')
    const testNames = ['cart', 'users'].map((f) => readFileSync(join(root, 'test', `${f}.test.js`), 'utf8')).join('\n')
    for (const c of q.choices) {
      if (c.label !== NO_TEST_FAILS) expect(testNames).toContain(`test('${c.label}'`)
    }
  })

  it('shows the answer after a wrong one and sends the function back to box 0', async () => {
    const root = copyShop()
    script('wrong')

    expect(await quiz(root, { count: 1, seed: 2 })).toBe(0)

    const [q] = questions()
    const answer = q.choices.filter((c) => c.correct).map((c) => c.label).join(' / ')
    expect(output()).toContain(`Not quite. ${q.verdict} The answer: ${answer}`)
    expect(plain(ui.outro)).toMatch(/^0\/1 right/)
    expect(loadState(root).units[q.unit.id]).toMatchObject({ box: 0, attempts: [{ correct: false, kind: q.kind, mutantId: q.mutant.id }] })
  })

  it('asks due reviews first and shows the coverage gain', async () => {
    const root = copyShop()
    const { units } = loadProject(root)
    const shipping = units.find((u) => u.name === 'shipping')!
    const state = emptyState()
    recordAnswer(state, shipping, { kind: 'which-test', mutantId: 'x', correct: true }, new Date(Date.now() - 2 * 86_400_000))
    saveState(root, state)
    script('right')

    await quiz(root, { count: 1, seed: 3 })

    expect(questions()[0].unit.name).toBe('shipping')
    expect(output()).toContain('src/cart.js · due for review')
    expect(loadState(root).units[shipping.id].box).toBe(2)
    expect(plain(ui.outro)).toMatch(/understanding coverage 14\.3% \(\+14\.3\)$/)
  })

  it('saves answers given before the user stops', async () => {
    const root = copyShop()
    script('right', 'cancel')

    expect(await quiz(root, { count: 3, seed: 4 })).toBe(0)

    expect(ui.cancelled).toBe('Stopped. Your progress so far is saved.')
    expect(Object.keys(loadState(root).units)).toEqual([questions()[0].unit.id])
  })

  it('every third question is spot-the-bug by default', async () => {
    script('right', 'right', 'right')
    await quiz(copyShop(), { count: 3, seed: 5 })
    expect(questions().map((q) => q.kind)).toEqual(['which-test', 'which-test', 'spot-bug'])
  })

  it('asks spot-the-bug questions without running mutants', async () => {
    const root = copyShop()
    script('right', 'right')

    await quiz(root, { count: 2, seed: 6, kind: 'spot-bug' })

    expect(questions().map((q) => q.kind)).toEqual(['spot-bug', 'spot-bug'])
    expect(output()).not.toContain('Trying a change')
    expect(Object.values(loadState(root).units).flatMap((u) => u.attempts.map((a) => a.kind))).toEqual(['spot-bug', 'spot-bug'])
  })

  it('only asks spot-the-bug when the runner does not name tests', async () => {
    const root = copyShop()
    writeFileSync(join(root, 'defend.config.json'), JSON.stringify({ runner: 'command', command: 'node --test' }))
    script('right')

    expect(await quiz(root, { count: 1, seed: 7 })).toBe(0)

    expect(output()).toContain('does not report test names')
    expect(questions().map((q) => q.kind)).toEqual(['spot-bug'])
  })

  it('refuses which-test questions when the runner does not name tests', async () => {
    const root = copyShop()
    writeFileSync(join(root, 'defend.config.json'), JSON.stringify({ runner: 'command', command: 'node --test' }))

    expect(await quiz(root, { count: 1, kind: 'which-test' })).toBe(1)

    expect(questions()).toEqual([])
    expect(plain(ui.outro)).toContain('--kind spot-bug')
  })

  it('stops before asking anything when the tests fail', async () => {
    const root = copyShop()
    const cart = join(root, 'src/cart.js')
    writeFileSync(cart, readFileSync(cart, 'utf8').replace('return SHIPPING_FEE', 'return 0'))

    expect(await quiz(root, { count: 1 })).toBe(1)

    expect(output()).toContain('spin-error Your tests need to pass first')
    expect(output()).toContain('small orders pay the shipping fee')
    expect(questions()).toEqual([])
    expect(existsSync(join(root, '.defend', 'state.json'))).toBe(false)
  })

  it('says so when there is nothing to ask', async () => {
    const root = copyShop()
    const state = emptyState()
    for (const unit of loadProject(root).units) {
      recordAnswer(state, unit, { kind: 'spot-bug', mutantId: 'x', correct: true }, new Date())
      recordAnswer(state, unit, { kind: 'spot-bug', mutantId: 'x', correct: true }, new Date())
    }
    saveState(root, state)

    expect(await quiz(root, { count: 3 })).toBe(0)

    expect(ui.outro).toMatch(/^Nothing to ask right now/)
  })

  it('reports files it cannot read and stops when no functions are left', async () => {
    expect(await quiz(copyShop(), { count: 1, files: ['src/missing.js'] })).toBe(1)
    expect(output()).toContain('warn Skipped src/missing.js')
    expect(ui.outro).toMatch(/^No functions found/)
  })

  it('restores a file an interrupted run left mutated', async () => {
    const root = copyShop()
    const cart = join(root, 'src/cart.js')
    const original = readFileSync(cart)
    const backup = join(root, '.defend', 'backup', 'cart.orig')
    mkdirSync(join(root, '.defend', 'backup'), { recursive: true })
    writeFileSync(backup, original)
    const { createHash } = await import('node:crypto')
    writeFileSync(join(root, '.defend', 'inflight.json'), JSON.stringify({ file: 'src/cart.js', backup, sha1: createHash('sha1').update(original).digest('hex') }))
    writeFileSync(cart, 'export const broken = true\n')
    script('right')

    await quiz(root, { count: 1, seed: 8 })

    expect(output()).toContain('warn Restored src/cart.js')
    expect(readFileSync(cart)).toEqual(original)
  })

  it('asks the same questions for the same seed', async () => {
    script('right', 'right')
    await quiz(copyShop(), { count: 2, seed: 9 })
    const first = questions().map((q) => q.prompt)
    ui.asked = []
    script('right', 'right')
    await quiz(copyShop(), { count: 2, seed: 9 })
    expect(questions().map((q) => q.prompt)).toEqual(first)
  })
})
