import { parse, type ParserPlugin } from '@babel/parser'
import type { File, Node } from '@babel/types'

const TS_FILE = /\.[cm]?tsx?$/
const JSX_FILE = /\.[jt]sx$/

/** Parse JavaScript or TypeScript source into a Babel syntax tree. */
export function parseSource(code: string, filename: string): File {
  const plugins: ParserPlugin[] = []
  if (TS_FILE.test(filename)) plugins.push('typescript')
  if (JSX_FILE.test(filename) || !TS_FILE.test(filename)) plugins.push('jsx')
  return parse(code, { sourceType: 'unambiguous', plugins })
}

/** True when the source parses without errors. */
export function parses(code: string, filename: string): boolean {
  try {
    parseSource(code, filename)
    return true
  } catch {
    return false
  }
}

const SKIP_KEYS = new Set(['loc', 'start', 'end', 'extra', 'range', 'leadingComments', 'trailingComments', 'innerComments'])

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && typeof (value as { type?: unknown }).type === 'string'
}

/** Direct child nodes of a node, in source order. */
export function children(node: Node): Node[] {
  const out: Node[] = []
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue
    const value = (node as unknown as Record<string, unknown>)[key]
    if (Array.isArray(value)) {
      for (const item of value) if (isNode(item)) out.push(item)
    } else if (isNode(value)) {
      out.push(value)
    }
  }
  return out.sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
}

/** Visit every node under `root`, depth first, with its parent. */
export function walk(root: Node, visit: (node: Node, parent: Node | null) => void): void {
  const stack: [Node, Node | null][] = [[root, null]]
  while (stack.length > 0) {
    const [node, parent] = stack.pop()!
    visit(node, parent)
    const kids = children(node)
    for (let i = kids.length - 1; i >= 0; i--) stack.push([kids[i], node])
  }
}
