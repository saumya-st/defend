import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

interface Inflight {
  file: string
  backup: string
  sha1: string
}

const sha1 = (data: Buffer) => createHash('sha1').update(data).digest('hex')

let active: { root: string; record: Inflight } | null = null
let handlersInstalled = false

function stateDir(root: string): string {
  return join(root, '.defend')
}

function inflightPath(root: string): string {
  return join(stateDir(root), 'inflight.json')
}

/** Put the original file back and remove the in-flight marker. Synchronous so it works in signal handlers. */
function restore(root: string, record: Inflight): void {
  const original = readFileSync(record.backup)
  writeFileSync(join(root, record.file), original)
  const now = sha1(readFileSync(join(root, record.file)))
  if (now !== record.sha1) throw new Error(`Defend could not restore ${record.file}. A copy of the original is at ${record.backup}`)
  rmSync(record.backup, { force: true })
  rmSync(inflightPath(root), { force: true })
}

function installSignalHandlers(): void {
  if (handlersInstalled) return
  handlersInstalled = true
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      if (active) restore(active.root, active.record)
      process.exit(130)
    })
  }
}

/**
 * If an earlier run was interrupted while a mutant was on disk, put the
 * original back. Returns the path that was restored, if any.
 */
export function recover(root: string): string | null {
  const path = inflightPath(root)
  if (!existsSync(path)) return null
  const record = JSON.parse(readFileSync(path, 'utf8')) as Inflight
  restore(root, record)
  return record.file
}

/**
 * Write `mutated` over `file`, run `fn`, and always restore the original,
 * even if `fn` throws or the process is interrupted.
 */
export async function withMutatedFile<T>(root: string, file: string, mutated: string, fn: () => Promise<T>): Promise<T> {
  if (active) throw new Error('Only one file can be mutated at a time')
  recover(root)
  installSignalHandlers()

  const target = join(root, file)
  const original = readFileSync(target)
  const backupDir = join(stateDir(root), 'backup')
  mkdirSync(backupDir, { recursive: true })
  const record: Inflight = { file, backup: join(backupDir, `${sha1(Buffer.from(file))}.orig`), sha1: sha1(original) }

  writeFileSync(record.backup, original)
  writeFileSync(inflightPath(root), JSON.stringify(record))
  active = { root, record }
  try {
    writeFileSync(target, mutated)
    return await fn()
  } finally {
    active = null
    restore(root, record)
  }
}
