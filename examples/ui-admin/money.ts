export const orderCardMarker = 'order-tracking-card'

export function formatMoney(total: number): string {
  return `$${total.toFixed(2)}`
}
