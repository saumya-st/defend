import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export type RunnerKind = 'node' | 'vitest' | 'jest' | 'command'

export interface RunnerOptions {
  kind: RunnerKind
  /** Shell command, used when `kind` is `command`. */
  command?: string
  timeoutMs: number
  /**
   * Only run tests that depend on this file (vitest and jest). Much faster
   * when checking a mutant; ignored by other runners.
   */
  related?: string
}

export interface TestCase {
  name: string
  file?: string
  status: 'passed' | 'failed'
  message?: string
}

export interface TestRun {
  /** `failed` covers both failing tests and a crashed test run. */
  status: 'passed' | 'failed' | 'timeout'
  tests: TestCase[]
  failed: TestCase[]
  exitCode: number | null
  durationMs: number
  output: string
}

interface Spawned {
  code: number | null
  output: string
  timedOut: boolean
}

function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // already gone
    }
  }
}

const quote = (arg: string) => (/^[\w./:=@-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '\\"')}"`)

function run(command: string, args: string[], cwd: string, timeoutMs: number, shell: boolean): Promise<Spawned> {
  return new Promise((resolve, reject) => {
    // With a shell, pass one command line: Node deprecates separate args there.
    const child = spawn(shell ? [command, ...args.map(quote)].join(' ') : command, shell ? [] : args, {
      cwd,
      shell,
      detached: process.platform !== 'win32',
      env: { ...process.env, CI: '1', NO_COLOR: '1', FORCE_COLOR: '0' },
    })
    let output = ''
    let timedOut = false
    child.stdout.on('data', (chunk) => (output += chunk))
    child.stderr.on('data', (chunk) => (output += chunk))
    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) killTree(child.pid)
    }, timeoutMs)
    child.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, output, timedOut })
    })
  })
}

const reporterUrl = () => {
  const ext = import.meta.url.endsWith('.ts') ? '.ts' : '.js'
  return new URL(`./reporters/node-json${ext}`, import.meta.url).href
}

function parseNodeLines(output: string): TestCase[] {
  const tests: TestCase[] = []
  for (const line of output.split(/\r?\n/)) {
    if (!line.startsWith('{"status"')) continue
    try {
      tests.push(JSON.parse(line) as TestCase)
    } catch {
      // not one of ours
    }
  }
  return tests
}

interface JestJson {
  testResults?: {
    name?: string
    assertionResults?: { fullName?: string; title?: string; status?: string; failureMessages?: string[] }[]
  }[]
}

/** Vitest and Jest share this JSON report format. */
export function parseJestJson(text: string): TestCase[] {
  const report = JSON.parse(text) as JestJson
  const tests: TestCase[] = []
  for (const file of report.testResults ?? []) {
    for (const a of file.assertionResults ?? []) {
      if (a.status !== 'passed' && a.status !== 'failed') continue
      tests.push({
        name: a.fullName ?? a.title ?? '(unnamed test)',
        file: file.name,
        status: a.status,
        message: a.status === 'failed' ? (a.failureMessages ?? []).join('\n').split('\n')[0] : undefined,
      })
    }
  }
  return tests
}

/** Run the project's tests once and report which tests passed and failed. */
export async function runTests(root: string, options: RunnerOptions): Promise<TestRun> {
  const started = Date.now()
  let spawned: Spawned
  let tests: TestCase[] = []

  if (options.kind === 'node') {
    const args = ['--test', `--test-reporter=${reporterUrl()}`, '--test-reporter-destination=stdout']
    spawned = await run(process.execPath, args, root, options.timeoutMs, false)
    tests = parseNodeLines(spawned.output)
  } else if (options.kind === 'vitest' || options.kind === 'jest') {
    const dir = mkdtempSync(join(tmpdir(), 'defend-run-'))
    const outFile = join(dir, 'report.json')
    const args =
      options.kind === 'vitest'
        ? ['--no-install', 'vitest', ...(options.related ? ['related', options.related, '--run'] : ['run']), '--reporter=json', `--outputFile=${outFile}`]
        : ['--no-install', 'jest', ...(options.related ? ['--findRelatedTests', options.related] : []), '--json', `--outputFile=${outFile}`]
    try {
      spawned = await run('npx', args, root, options.timeoutMs, true)
      try {
        tests = parseJestJson(readFileSync(outFile, 'utf8'))
      } catch {
        tests = []
      }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  } else {
    if (!options.command) throw new Error('The "command" runner needs a test command in defend.config.json')
    spawned = await run(options.command, [], root, options.timeoutMs, true)
  }

  const failed = tests.filter((t) => t.status === 'failed')
  const status = spawned.timedOut ? 'timeout' : spawned.code === 0 && failed.length === 0 ? 'passed' : 'failed'
  return { status, tests, failed, exitCode: spawned.code, durationMs: Date.now() - started, output: spawned.output }
}
