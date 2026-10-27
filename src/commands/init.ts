import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as p from '@clack/prompts'
import pc from 'picocolors'
import { CONFIG_FILE, loadConfig, runnerOptions, saveConfig } from '../core/config.ts'
import { runTests } from '../core/runner.ts'
import { loadProject } from './project.ts'

function ignoreStateFolder(root: string): boolean {
  const path = join(root, '.gitignore')
  const current = existsSync(path) ? readFileSync(path, 'utf8') : ''
  if (/^\/?\.defend\/?$/m.test(current)) return false
  appendFileSync(path, `${current === '' || current.endsWith('\n') ? '' : '\n'}.defend/\n`)
  return true
}

export async function init(root: string): Promise<number> {
  p.intro(pc.inverse(' defend init '))

  const { config, fromFile } = loadConfig(root)
  if (fromFile) {
    p.log.info(`Using the existing ${CONFIG_FILE}.`)
  } else {
    saveConfig(root, config)
    p.log.success(`Wrote ${CONFIG_FILE} (test runner: ${config.runner}${config.command ? `, "${config.command}"` : ''}).`)
  }
  if (ignoreStateFolder(root)) p.log.success('Added .defend/ to .gitignore. Your progress stays on your machine.')

  const project = loadProject(root)
  const fileCount = project.sources.size
  p.log.info(`Found ${project.units.length} functions in ${fileCount} file${fileCount === 1 ? '' : 's'} under ${config.sources.join(', ')}.`)
  for (const s of project.skipped) p.log.warn(`Skipped ${s.file}: ${s.reason}`)

  const spin = p.spinner()
  spin.start('Running your tests')
  const run = await runTests(root, runnerOptions(config))
  if (run.status !== 'passed') {
    spin.error('Some tests fail')
    p.outro('Defend needs a passing test suite to use as its answer key. Fix the failing tests, then run `defend quiz`.')
    return 1
  }
  spin.stop(`${run.tests.length > 0 ? `${run.tests.length} tests pass` : 'Tests pass'} in ${(run.durationMs / 1000).toFixed(1)}s`)
  p.outro(`Ready. Run ${pc.cyan('defend quiz')} to start.`)
  return 0
}
