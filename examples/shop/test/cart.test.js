import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyCoupon, shipping, subtotal, total } from '../src/cart.js'

const NEXT_YEAR = new Date(Date.now() + 365 * 24 * 3600 * 1000)
const LAST_YEAR = new Date(Date.now() - 365 * 24 * 3600 * 1000)

test('subtotal multiplies price by quantity', () => {
  assert.equal(subtotal([{ price: 100, qty: 2 }, { price: 50, qty: 1 }]), 250)
})

test('shipping is free from exactly 499', () => {
  assert.equal(shipping(499), 0)
})

test('small orders pay the shipping fee', () => {
  assert.equal(shipping(100), 49)
})

test('coupon takes a percentage off', () => {
  assert.equal(applyCoupon(1000, { percent: 10, expires: NEXT_YEAR }), 900)
})

test('coupon discount is capped at maxOff', () => {
  assert.equal(applyCoupon(1000, { percent: 50, maxOff: 100, expires: NEXT_YEAR }), 900)
})

test('expired coupons are ignored', () => {
  assert.equal(applyCoupon(1000, { percent: 10, expires: LAST_YEAR }), 1000)
})

test('total adds shipping after the discount', () => {
  assert.equal(total([{ price: 500, qty: 1 }], { percent: 10, expires: NEXT_YEAR }), 499)
})
