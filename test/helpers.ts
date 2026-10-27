import { cpSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/** A fresh copy of examples/shop that tests can mutate freely. */
export function copyShop(): string {
  const root = mkdtempSync(join(tmpdir(), 'defend-shop-'))
  cpSync(join(import.meta.dirname, '..', 'examples', 'shop'), root, { recursive: true })
  return root
}
