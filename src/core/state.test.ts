import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { emptyState, loadState, saveState } from './state.ts'

const tempRoot = () => mkdtempSync(join(tmpdir(), 'defend-state-'))

describe('state', () => {
  it('starts empty when nothing is saved', () => {
    expect(loadState(tempRoot())).toEqual(emptyState())
  })

  it('saves and loads progress without leaving a temp file', () => {
    const root = tempRoot()
    const state = emptyState()
    state.units['src/a.js#f'] = { box: 2, due: '2026-11-01T00:00:00.000Z', hash: 'abc', attempts: [] }
    saveState(root, state)
    expect(loadState(root)).toEqual(state)
    expect(readdirSync(join(root, '.defend'))).toEqual(['state.json'])
    expect(readFileSync(join(root, '.defend', 'state.json'), 'utf8')).toMatch(/\n$/)
  })

  it('refuses a state file from another version', () => {
    const root = tempRoot()
    saveState(root, emptyState())
    writeFileSync(join(root, '.defend', 'state.json'), '{"version":2,"units":{}}')
    expect(() => loadState(root)).toThrow(/Unsupported state version 2/)
  })
})
