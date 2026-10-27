import { createHash } from 'node:crypto'
import type { Node } from '@babel/types'
import { children, parseSource } from './parse.ts'

/** One function or method: the smallest thing Defend asks you to understand. */
export interface Unit {
  /** `path/to/file.ts#name`, stable across runs. */
  id: string
  name: string
  /** Path relative to the project root, with forward slashes. */
  file: string
  /** Character range of the whole declaration, including `export`. */
  start: number
  end: number
  startLine: number
  endLine: number
  /** Fingerprint of the source, ignoring whitespace. Changes when the code changes. */
  hash: string
}

export function hashSource(text: string): string {
  return createHash('sha1').update(text.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 12)
}

function isFunction(node: Node | null | undefined): boolean {
  return !!node && (node.type === 'ArrowFunctionExpression' || node.type === 'FunctionExpression')
}

function keyName(key: Node): string | null {
  if (key.type === 'Identifier') return key.name
  if (key.type === 'StringLiteral') return key.value
  if (key.type === 'PrivateName') return `#${key.id.name}`
  return null
}

/**
 * Find the functions in a file. Nested functions belong to the function
 * around them, so every line of code is counted in at most one unit.
 */
export function findUnits(code: string, file: string): Unit[] {
  const ast = parseSource(code, file)
  const units: Unit[] = []
  const seen = new Map<string, number>()

  const add = (name: string, outer: Node) => {
    const count = seen.get(name) ?? 0
    seen.set(name, count + 1)
    const unique = count === 0 ? name : `${name}~${count + 1}`
    const start = outer.start!
    const end = outer.end!
    units.push({
      id: `${file}#${unique}`,
      name: unique,
      file,
      start,
      end,
      startLine: outer.loc!.start.line,
      endLine: outer.loc!.end.line,
      hash: hashSource(code.slice(start, end)),
    })
  }

  const visit = (node: Node, outer: Node, prefix: string): void => {
    switch (node.type) {
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
        if (node.declaration) {
          if (node.type === 'ExportDefaultDeclaration' && isFunction(node.declaration)) {
            add('default', node)
            return
          }
          visit(node.declaration, node, prefix)
        }
        return
      case 'FunctionDeclaration':
        add(prefix + (node.id?.name ?? 'default'), outer)
        return
      case 'VariableDeclaration': {
        const single = node.declarations.length === 1
        for (const decl of node.declarations) {
          if (decl.id.type === 'Identifier' && isFunction(decl.init)) {
            add(prefix + decl.id.name, single ? outer : decl)
          } else if (decl.init?.type === 'ObjectExpression' && decl.id.type === 'Identifier') {
            visit(decl.init, decl.init, `${prefix}${decl.id.name}.`)
          } else if (decl.init) {
            visit(decl.init, decl.init, prefix)
          }
        }
        return
      }
      case 'ClassDeclaration':
      case 'ClassExpression': {
        const className = node.id?.name ?? 'Class'
        for (const member of node.body.body) {
          if (member.type === 'ClassMethod' || member.type === 'ClassPrivateMethod') {
            const name = keyName(member.key)
            if (name) add(`${prefix}${className}.${name}`, member)
          } else if ((member.type === 'ClassProperty' || member.type === 'ClassPrivateProperty') && isFunction(member.value)) {
            const name = keyName(member.key)
            if (name) add(`${prefix}${className}.${name}`, member)
          }
        }
        return
      }
      case 'ObjectExpression':
        for (const prop of node.properties) {
          if (prop.type === 'ObjectMethod') {
            const name = keyName(prop.key)
            if (name) add(prefix + name, prop)
          } else if (prop.type === 'ObjectProperty' && isFunction(prop.value)) {
            const name = keyName(prop.key)
            if (name) add(prefix + name, prop)
          }
        }
        return
      default:
        for (const child of children(node)) visit(child, child, prefix)
    }
  }

  for (const statement of ast.program.body) visit(statement, statement, '')
  return units.sort((a, b) => a.start - b.start)
}
