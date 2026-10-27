import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { RunnerKind, RunnerOptions } from './runner.ts'

export const CONFIG_FILE = 'defend.config.json'

export interface Config {
  runner: RunnerKind
  /** Shell command for the `command` runner. */
  command?: string
  /** Folders to look for source files in, relative to the project root. */
  sources: string[]
  /** Kill a test run after this long. */
  timeoutMs: number
}

const SOURCE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/
const NOT_SOURCE = /(?:\.d\.ts|\.(?:test|spec)\.[^.]+|\.config\.[^.]+)$/
const SKIP_DIRS = new Set(['node_modules', '.git', '.defend', 'dist', 'build', 'out', 'coverage', '.next', 'test', 'tests', '__tests__', '__mocks__', 'examples'])

interface PackageJson {
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
}

function readPackage(root: string): PackageJson | null {
  const path = join(root, 'package.json')
  return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as PackageJson) : null
}

/** Guess the test runner from package.json. */
export function detectRunner(root: string): Pick<Config, 'runner' | 'command'> {
  const pkg = readPackage(root)
  const deps = { ...pkg?.dependencies, ...pkg?.devDependencies }
  const testScript = pkg?.scripts?.test ?? ''
  if ('vitest' in deps || /\bvitest\b/.test(testScript)) return { runner: 'vitest' }
  if ('jest' in deps || /\bjest\b/.test(testScript)) return { runner: 'jest' }
  if (/node\s+(?:[^|&;]*\s)?--test\b/.test(testScript)) return { runner: 'node' }
  if (testScript && !/no test specified/.test(testScript)) return { runner: 'command', command: 'npm test' }
  return { runner: 'node' }
}

export function defaultConfig(root: string): Config {
  return {
    ...detectRunner(root),
    sources: existsSync(join(root, 'src')) ? ['src'] : ['.'],
    timeoutMs: 60_000,
  }
}

export function loadConfig(root: string): { config: Config; fromFile: boolean } {
  const path = join(root, CONFIG_FILE)
  if (!existsSync(path)) return { config: defaultConfig(root), fromFile: false }
  const saved = JSON.parse(readFileSync(path, 'utf8')) as Partial<Config>
  return { config: { ...defaultConfig(root), ...saved }, fromFile: true }
}

export function saveConfig(root: string, config: Config): void {
  writeFileSync(join(root, CONFIG_FILE), `${JSON.stringify(config, null, 2)}\n`)
}

export function runnerOptions(config: Config, timeoutMs = config.timeoutMs, related?: string): RunnerOptions {
  return { kind: config.runner, command: config.command, timeoutMs, related }
}

/** Source files under the configured folders, relative to root with forward slashes. Tests are left out. */
export function listSourceFiles(root: string, config: Config): string[] {
  const files: string[] = []
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') && entry.name !== '.') continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) visit(path)
      } else if (SOURCE_FILE.test(entry.name) && !NOT_SOURCE.test(entry.name)) {
        files.push(relative(root, path).split(sep).join('/'))
      }
    }
  }
  for (const source of config.sources) {
    const dir = join(root, source)
    if (existsSync(dir)) visit(dir)
  }
  return [...new Set(files)].sort()
}
