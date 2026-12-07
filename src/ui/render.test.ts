import { stripVTControlCharacters as plain } from 'node:util'
import { describe, expect, it } from 'vitest'
import { findUnits } from '../core/units.ts'
import { bar, renderSnippet } from './render.ts'

const SRC = ['export function shipping(amount) {', '  if (amount >= 499) return 0', '  return 49', '}'].join('\n')
const [unit] = findUnits(SRC, 'cart.js')

describe('renderSnippet', () => {
  it('numbers the lines of a function', () => {
    expect(plain(renderSnippet(SRC, unit)).split('\n')).toEqual([
      '1   export function shipping(amount) {',
      '2     if (amount >= 499) return 0',
      '3     return 49',
      '4   }',
    ])
  })

  it('shows a marked line as a diff', () => {
    const out = plain(renderSnippet(SRC, unit, { line: 2, before: '  if (amount >= 499) return 0', after: '  if (amount > 499) return 0' }))
    expect(out.split('\n').slice(1, 3)).toEqual(['2 -   if (amount >= 499) return 0', '  +   if (amount > 499) return 0'])
  })

  it('shows a window around the mark in a long function', () => {
    const body = Array.from({ length: 60 }, (_, i) => `  const v${i} = ${i}`)
    const src = ['function long() {', ...body, '}'].join('\n')
    const [long] = findUnits(src, 'long.js')
    const lines = plain(renderSnippet(src, long, { line: 40, before: 'a', after: 'b' })).split('\n')
    expect(lines[0].trim()).toBe('...')
    expect(lines.at(-1)!.trim()).toBe('...')
    expect(lines.some((l) => l.startsWith('40 - a'))).toBe(true)
    expect(lines).toHaveLength(24 + 3)
  })
})

describe('bar', () => {
  it('fills in proportion to the percentage', () => {
    expect(plain(bar(50, 10))).toBe('█████░░░░░')
    expect(plain(bar(0, 4))).toBe('░░░░')
    expect(plain(bar(100, 4))).toBe('████')
  })
})
