import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { defaultConfig, detectRunner, listSourceFiles } from './config.ts'

function project(pkg: object | null, files: string[] = []): string {
  const root = mkdtempSync(join(tmpdir(), 'defend-config-'))
  if (pkg) writeFileSync(join(root, 'package.json'), JSON.stringify(pkg))
  for (const file of files) {
    mkdirSync(join(root, file, '..'), { recursive: true })
    writeFileSync(join(root, file), '')
  }
  return root
}

describe('detectRunner', () => {
  it.each([
    [{ devDependencies: { vitest: '^5' } }, { runner: 'vitest' }],
    [{ devDependencies: { jest: '^30' } }, { runner: 'jest' }],
    [{ scripts: { test: 'node --test' } }, { runner: 'node' }],
    [{ scripts: { test: 'node --experimental-strip-types --test src' } }, { runner: 'node' }],
    [{ scripts: { test: 'mocha' } }, { runner: 'command', command: 'npm test' }],
    [{ scripts: { test: 'echo "Error: no test specified" && exit 1' } }, { runner: 'node' }],
    [null, { runner: 'node' }],
  ])('%j', (pkg, expected) => {
    expect(detectRunner(project(pkg))).toEqual(expected)
  })
})

describe('listSourceFiles', () => {
  it('finds source files and skips tests, types, configs and dependencies', () => {
    const root = project({}, [
      'src/cart.ts',
      'src/ui/Button.tsx',
      'src/cart.test.ts',
      'src/types.d.ts',
      'src/__tests__/x.ts',
      'node_modules/lib/index.js',
      'vite.config.ts',
      'README.md',
    ])
    const config = defaultConfig(root)
    expect(config.sources).toEqual(['src'])
    expect(listSourceFiles(root, config)).toEqual(['src/cart.ts', 'src/ui/Button.tsx'])
  })

  it('falls back to the project root without a src folder', () => {
    const root = project({}, ['index.js', 'lib/util.mjs', 'eslint.config.js'])
    expect(listSourceFiles(root, defaultConfig(root))).toEqual(['index.js', 'lib/util.mjs'])
  })
})
