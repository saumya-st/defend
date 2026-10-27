import type { Node } from '@babel/types'
import { parseSource, parses, walk } from './parse.ts'
import type { Unit } from './units.ts'

/** A small, deliberate bug: replace `code.slice(start, end)` with `replacement`. */
export interface Mutant {
  /** `line:column:operator`, unique within a file. */
  id: string
  unitId: string
  file: string
  operator: Operator
  start: number
  end: number
  original: string
  replacement: string
  line: number
  column: number
  /** Plain-English summary, e.g. "`>=` changed to `>`". */
  description: string
}

export type Operator =
  | 'boundary'
  | 'equality'
  | 'arithmetic'
  | 'logical'
  | 'nullish'
  | 'remove-not'
  | 'negate-condition'
  | 'boolean'
  | 'assignment'
  | 'update'
  | 'optional-chain'
  | 'remove-call'
  | 'method-swap'

interface Edit {
  operator: Operator
  start: number
  end: number
  replacement: string
  description: string
}

const BOUNDARY: Record<string, string> = { '>': '>=', '>=': '>', '<': '<=', '<=': '<' }
const EQUALITY: Record<string, string> = { '===': '!==', '!==': '===', '==': '!=', '!=': '==' }
const ARITHMETIC: Record<string, string> = { '+': '-', '-': '+', '*': '/', '/': '*', '%': '*' }
const ASSIGNMENT: Record<string, string> = { '+=': '-=', '-=': '+=', '*=': '/=', '/=': '*=' }
const METHODS: Record<string, string> = {
  some: 'every',
  every: 'some',
  min: 'max',
  max: 'min',
  startsWith: 'endsWith',
  endsWith: 'startsWith',
  floor: 'ceil',
  ceil: 'floor',
}

const code = (s: string) => `\`${s}\``

function isStringy(node: Node): boolean {
  return node.type === 'StringLiteral' || node.type === 'TemplateLiteral'
}

/** Locate an operator token in the gap between two nodes. */
function tokenBetween(src: string, from: number, to: number, token: string): number {
  const at = src.slice(from, to).indexOf(token)
  return at === -1 ? -1 : from + at
}

function swapToken(src: string, left: Node, right: Node, op: string, to: string, operator: Operator): Edit | null {
  const at = tokenBetween(src, left.end!, right.start!, op)
  if (at === -1) return null
  return { operator, start: at, end: at + op.length, replacement: to, description: `${code(op)} changed to ${code(to)}` }
}

function isConsoleCall(node: Node): boolean {
  return (
    node.type === 'CallExpression' &&
    node.callee.type === 'MemberExpression' &&
    node.callee.object.type === 'Identifier' &&
    node.callee.object.name === 'console'
  )
}

function editsFor(node: Node, parent: Node | null, src: string): Edit[] {
  switch (node.type) {
    case 'BinaryExpression': {
      if (node.left.type === 'PrivateName') return []
      const op = node.operator
      if (op in BOUNDARY) return [swapToken(src, node.left, node.right, op, BOUNDARY[op], 'boundary')].filter((e) => e !== null)
      if (op in EQUALITY) return [swapToken(src, node.left, node.right, op, EQUALITY[op], 'equality')].filter((e) => e !== null)
      if (op in ARITHMETIC) {
        if (op === '+' && (isStringy(node.left) || isStringy(node.right))) return []
        return [swapToken(src, node.left, node.right, op, ARITHMETIC[op], 'arithmetic')].filter((e) => e !== null)
      }
      return []
    }
    case 'LogicalExpression': {
      const op = node.operator
      const to = op === '&&' ? '||' : op === '||' ? '&&' : '||'
      const kind: Operator = op === '??' ? 'nullish' : 'logical'
      return [swapToken(src, node.left, node.right, op, to, kind)].filter((e) => e !== null)
    }
    case 'AssignmentExpression': {
      const op = node.operator
      if (!(op in ASSIGNMENT)) return []
      return [swapToken(src, node.left, node.right, op, ASSIGNMENT[op], 'assignment')].filter((e) => e !== null)
    }
    case 'UpdateExpression': {
      const to = node.operator === '++' ? '--' : '++'
      const at = node.prefix ? node.start! : node.argument.end!
      return [{ operator: 'update', start: at, end: at + 2, replacement: to, description: `${code(node.operator)} changed to ${code(to)}` }]
    }
    case 'UnaryExpression': {
      if (node.operator !== '!') return []
      if (node.argument.type === 'UnaryExpression' && node.argument.operator === '!') return []
      if (parent?.type === 'UnaryExpression' && parent.operator === '!') return []
      const inner = src.slice(node.argument.start!, node.argument.end!)
      const wrapped = node.argument.extra?.parenthesized ? `(${inner})` : inner
      return [{ operator: 'remove-not', start: node.start!, end: node.end!, replacement: wrapped, description: `${code('!')} removed` }]
    }
    case 'IfStatement': {
      const test = node.test
      if (test.type === 'UnaryExpression' && test.operator === '!') return []
      const text = src.slice(test.start!, test.end!)
      return [{ operator: 'negate-condition', start: test.start!, end: test.end!, replacement: `!(${text})`, description: 'if-condition flipped' }]
    }
    case 'BooleanLiteral': {
      const to = String(!node.value)
      return [{ operator: 'boolean', start: node.start!, end: node.end!, replacement: to, description: `${code(String(node.value))} changed to ${code(to)}` }]
    }
    case 'OptionalMemberExpression':
    case 'OptionalCallExpression': {
      if (!node.optional) return []
      const from = node.type === 'OptionalMemberExpression' ? node.object.end! : node.callee.end!
      const to = node.type === 'OptionalMemberExpression' ? node.property.start! : node.end!
      const at = tokenBetween(src, from, to, '?.')
      if (at === -1) return []
      const dotNeeded = node.type === 'OptionalMemberExpression' && !node.computed
      const description = dotNeeded ? `${code('?.')} changed to ${code('.')}` : `${code('?.')} removed`
      return [{ operator: 'optional-chain', start: at, end: at + 2, replacement: dotNeeded ? '.' : '', description }]
    }
    case 'ExpressionStatement': {
      let expr = node.expression
      if (expr.type === 'AwaitExpression') expr = expr.argument
      if (expr.type !== 'CallExpression' && expr.type !== 'OptionalCallExpression') return []
      if (isConsoleCall(expr)) return []
      return [{ operator: 'remove-call', start: node.start!, end: node.end!, replacement: '', description: 'call removed' }]
    }
    case 'CallExpression': {
      const callee = node.callee
      if (callee.type !== 'MemberExpression' || callee.computed || callee.property.type !== 'Identifier') return []
      const name = callee.property.name
      const to = METHODS[name]
      if (!to) return []
      return [{ operator: 'method-swap', start: callee.property.start!, end: callee.property.end!, replacement: to, description: `${code(name)} changed to ${code(to)}` }]
    }
    default:
      return []
  }
}

function position(src: string, offset: number): { line: number; column: number } {
  let line = 1
  let lineStart = 0
  for (let i = 0; i < offset; i++) {
    if (src.charCodeAt(i) === 10) {
      line++
      lineStart = i + 1
    }
  }
  return { line, column: offset - lineStart + 1 }
}

export function applyMutant(src: string, m: Pick<Mutant, 'start' | 'end' | 'replacement'>): string {
  return src.slice(0, m.start) + m.replacement + src.slice(m.end)
}

/**
 * Generate every mutant inside the given units. Mutants that would not parse
 * are dropped, so each one is a plausible bug rather than a syntax error.
 */
export function generateMutants(src: string, file: string, units: Unit[]): Mutant[] {
  const ast = parseSource(src, file)
  const mutants: Mutant[] = []
  const unitAt = (offset: number) => units.find((u) => offset >= u.start && offset < u.end)

  walk(ast.program, (node, parent) => {
    for (const edit of editsFor(node, parent, src)) {
      const unit = unitAt(edit.start)
      if (!unit) continue
      const mutated = applyMutant(src, edit)
      if (!parses(mutated, file)) continue
      const { line, column } = position(src, edit.start)
      mutants.push({
        id: `${line}:${column}:${edit.operator}`,
        unitId: unit.id,
        file,
        operator: edit.operator,
        start: edit.start,
        end: edit.end,
        original: src.slice(edit.start, edit.end),
        replacement: edit.replacement,
        line,
        column,
        description: edit.description,
      })
    }
  })

  return mutants.sort((a, b) => a.start - b.start || a.operator.localeCompare(b.operator))
}
