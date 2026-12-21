/** Whole cents. Under a cent reads "<$0.01": put formatCurrencyExact in a tooltip beside it. */
export function formatCurrency(amount: number): string {
  if (amount > 0 && amount < 0.01) return '<$0.01'
  return `$${amount.toFixed(2)}`
}

/** Every digit worth showing, to six places. */
export function formatCurrencyExact(amount: number): string {
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: false })}`
}

export function formatCostBadge(amount: number): string {
  if (amount === 0) return 'Free'
  if (amount < 0.001) return '<$0.001'
  return `$${amount.toFixed(3)}`
}
