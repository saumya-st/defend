import { readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { listSourceFiles, loadConfig, type Config } from '../core/config.ts'
import { findUnits, type Unit } from '../core/units.ts'

export interface Project {
  root: string
  config: Config
  sources: Map<string, string>
  units: Unit[]
  /** Files that could not be parsed, with the reason. */
  skipped: { file: string; reason: string }[]
}

/** Read the config, the source files and the functions in them. */
export function loadProject(root: string, only?: string[]): Project {
  const { config } = loadConfig(root)
  const files = only ?? listSourceFiles(root, config)
  const sources = new Map<string, string>()
  const units: Unit[] = []
  const skipped: Project['skipped'] = []
  for (const file of files) {
    try {
      const src = readFileSync(join(root, file), 'utf8')
      units.push(...findUnits(src, file))
      sources.set(file, src)
    } catch (err) {
      skipped.push({ file, reason: err instanceof Error ? err.message.split('\n')[0] : String(err) })
    }
  }
  return { root, config, sources, units, skipped }
}

/** Turn a path typed by the user into the root-relative, forward-slash form units use. */
export function toProjectPath(root: string, file: string): string {
  return relative(root, resolve(file)).split(sep).join('/')
}
