import { execFileSync } from 'node:child_process'

/** The hash of git's empty tree, used to diff against when history is short. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

function git(root: string, args: string[]): string | null {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return null
  }
}

/** Parse `git diff -U0` output into the added or changed line numbers of each file. */
export function parseDiff(diff: string): Map<string, Set<number>> {
  const changed = new Map<string, Set<number>>()
  let current: Set<number> | null = null
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++ ')) {
      const path = line.slice(4).trim()
      if (path === '/dev/null') {
        current = null
        continue
      }
      const file = path.replace(/^b\//, '')
      current = changed.get(file) ?? new Set()
      changed.set(file, current)
      continue
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (hunk && current) {
      const start = Number(hunk[1])
      const count = hunk[2] === undefined ? 1 : Number(hunk[2])
      for (let n = start; n < start + count; n++) current.add(n)
    }
  }
  return changed
}

/**
 * Lines changed in the last `commits` commits plus uncommitted edits.
 * Returns an empty map outside a git repository.
 */
export function recentChanges(root: string, commits = 10): Map<string, Set<number>> {
  const prefix = git(root, ['rev-parse', '--show-prefix'])
  if (prefix === null) return new Map()
  const total = Number(git(root, ['rev-list', '--count', 'HEAD']) ?? '0')
  const base = total > commits ? `HEAD~${commits}` : EMPTY_TREE
  const diff = git(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--relative', base, '--', '.'])
  return diff ? parseDiff(diff) : new Map()
}
