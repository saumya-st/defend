#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import pc from 'picocolors'
import { init } from './commands/init.ts'
import { mutants } from './commands/mutants.ts'
import { toProjectPath } from './commands/project.ts'
import { quiz } from './commands/quiz.ts'
import { status } from './commands/status.ts'
import type { QuestionKind } from './core/state.ts'

const HELP = `
${pc.bold('defend')}: vibe code freely, but prove you understand it.

Defend makes small changes to your code, runs your tests, and asks you what
breaks. The test run is the answer key, so a grade is a fact, not an opinion.

${pc.bold('Usage')}
  defend init                      detect your test runner and write defend.config.json
  defend quiz [-n 3] [files...]    answer questions about your code
  defend status [--json]           show your understanding coverage
  defend mutants <file> [--run]    list every mutant in a file, and test them with --run

${pc.bold('Options')}
  -n, --count <n>     questions per quiz (default 3)
  --kind <kind>       only ask "which-test" or "spot-bug" questions
  --seed <n>          make question choice repeatable
  -C, --cwd <dir>     run in another folder; file paths are relative to it
  -h, --help          show this help
  -v, --version       show the version

Start with ${pc.cyan('defend init')} in the project you want to be quizzed on.
More: https://github.com/saumya-st/defend
`

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }
  return pkg.version
}

async function main(argv: string[]): Promise<number> {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      count: { type: 'string', short: 'n' },
      kind: { type: 'string' },
      seed: { type: 'string' },
      cwd: { type: 'string', short: 'C' },
      json: { type: 'boolean' },
      run: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  })

  if (values.version) {
    console.log(version())
    return 0
  }
  const [command, ...rest] = positionals
  if (values.help || !command) {
    console.log(HELP)
    return values.help ? 0 : 1
  }

  const root = resolve(values.cwd ?? '.')
  const files = rest.map((f) => toProjectPath(root, f))

  switch (command) {
    case 'init':
      return init(root)
    case 'quiz': {
      const count = values.count ? Number(values.count) : 3
      if (!Number.isInteger(count) || count < 1) throw new Error('--count must be a whole number of at least 1')
      if (values.kind && values.kind !== 'which-test' && values.kind !== 'spot-bug') throw new Error('--kind must be "which-test" or "spot-bug"')
      const seed = values.seed === undefined ? undefined : Number(values.seed)
      if (seed !== undefined && !Number.isInteger(seed)) throw new Error('--seed must be a whole number')
      return quiz(root, {
        count,
        files: files.length > 0 ? files : undefined,
        kind: values.kind as QuestionKind | undefined,
        seed,
      })
    }
    case 'status':
      return status(root, { json: values.json })
    case 'mutants':
      if (files.length !== 1) throw new Error('Usage: defend mutants <file> [--run]')
      return mutants(root, files[0], { run: values.run })
    default:
      throw new Error(`Unknown command "${command}". Run "defend --help" to see the commands.`)
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code
  },
  (err: unknown) => {
    console.error(pc.red(err instanceof Error ? err.message : String(err)))
    process.exitCode = 1
  },
)
