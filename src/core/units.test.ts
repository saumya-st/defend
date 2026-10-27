import { describe, expect, it } from 'vitest'
import { findUnits, hashSource } from './units.ts'

describe('findUnits', () => {
  it('finds declarations, arrow functions, classes and object methods', () => {
    const code = [
      'export function total(items) {',
      '  return items.reduce((sum, i) => sum + i.price, 0)',
      '}',
      'const double = (n) => n * 2',
      'export default function () {}',
      'class Cart {',
      '  add(item) { this.items.push(item) }',
      '  #secret() {}',
      '  remove = (id) => {}',
      '}',
      'const api = { get() {}, post: async () => {} }',
    ].join('\n')

    const names = findUnits(code, 'src/cart.ts').map((u) => u.name)
    expect(names).toEqual(['total', 'double', 'default', 'Cart.add', 'Cart.#secret', 'Cart.remove', 'api.get', 'api.post'])
  })

  it('treats nested functions as part of the outer one', () => {
    const code = 'function outer() {\n  function inner() {}\n  return inner\n}'
    const units = findUnits(code, 'a.js')
    expect(units).toHaveLength(1)
    expect(units[0]).toMatchObject({ id: 'a.js#outer', startLine: 1, endLine: 4 })
  })

  it('includes the export keyword in the range', () => {
    const code = 'export const f = () => 1'
    const [unit] = findUnits(code, 'a.ts')
    expect(code.slice(unit.start, unit.end)).toBe(code)
  })

  it('gives duplicate names distinct ids', () => {
    const code = 'if (a) { function f() {} } else { function f() {} }'
    expect(findUnits(code, 'a.js').map((u) => u.id)).toEqual(['a.js#f', 'a.js#f~2'])
  })

  it('handles TSX', () => {
    const code = 'export const Button = ({ label }: { label: string }) => <button>{label}</button>'
    expect(findUnits(code, 'ui/Button.tsx').map((u) => u.name)).toEqual(['Button'])
  })
})

describe('hashSource', () => {
  it('ignores whitespace but not code', () => {
    expect(hashSource('a  +\n b')).toBe(hashSource('a + b'))
    expect(hashSource('a + b')).not.toBe(hashSource('a - b'))
  })
})
