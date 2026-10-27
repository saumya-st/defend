export const FREE_SHIPPING_FROM = 499
export const SHIPPING_FEE = 49

export function subtotal(items) {
  return items.reduce((sum, item) => sum + item.price * item.qty, 0)
}

export function shipping(amount) {
  if (amount >= FREE_SHIPPING_FROM) return 0
  return SHIPPING_FEE
}

export function applyCoupon(amount, coupon, today = new Date()) {
  if (!coupon) return amount
  if (coupon.expires < today) return amount
  const off = Math.min((amount * coupon.percent) / 100, coupon.maxOff ?? Infinity)
  return Math.round(amount - off)
}

export function total(items, coupon, today) {
  const discounted = applyCoupon(subtotal(items), coupon, today)
  return discounted + shipping(discounted)
}
