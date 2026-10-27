import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canCheckout, displayName } from '../src/users.js'

test('nickname wins over name', () => {
  assert.equal(displayName({ nickname: 'sam', name: 'Samarth' }), 'sam')
})

test('signed-out visitors are called Guest', () => {
  assert.equal(displayName(null), 'Guest')
})

test('banned users cannot check out', () => {
  assert.equal(canCheckout({ banned: true }, { items: [1] }), false)
})

test('a signed-in user with items can check out', () => {
  assert.equal(canCheckout({ banned: false }, { items: [1] }), true)
})
