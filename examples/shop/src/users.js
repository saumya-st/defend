export function displayName(user) {
  return user?.nickname ?? user?.name ?? 'Guest'
}

export function canCheckout(user, cart) {
  return Boolean(user) && !user.banned && cart.items.length > 0
}

export function rememberLastOrder(user, order, store) {
  user.lastOrderId = order.id
  store.save(user)
  return user
}
