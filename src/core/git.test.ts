import { describe, expect, it } from 'vitest'
import { parseDiff } from './git.ts'

describe('parseDiff', () => {
  it('collects added and changed lines per file', () => {
    const diff = [
      'diff --git a/src/cart.js b/src/cart.js',
      '--- a/src/cart.js',
      '+++ b/src/cart.js',
      '@@ -3,0 +4,2 @@ export function subtotal',
      '+  const x = 1',
      '+  return x',
      '@@ -10 +12 @@',
      '-old',
      '+new',
      '@@ -20,3 +21,0 @@',
      'diff --git a/gone.js b/gone.js',
      '--- a/gone.js',
      '+++ /dev/null',
      '@@ -1,2 +0,0 @@',
    ].join('\n')
    const changes = parseDiff(diff)
    expect([...changes.keys()]).toEqual(['src/cart.js'])
    expect([...changes.get('src/cart.js')!]).toEqual([4, 5, 12])
  })
})
