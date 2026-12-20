export interface GaugeValue {
  text: string
  /** How full the bar is, from 0 to 1. null means there is nothing true to draw. */
  fraction: number | null
  over: boolean
}

const isNumber = (value: number | null | undefined): value is number => Number.isFinite(value)

export function gaugeValue(
  value: number | null | undefined,
  limit: number | null | undefined,
  format: (amount: number) => string = (amount) => amount.toLocaleString('en-US')
): GaugeValue {
  if (!isNumber(value)) return { text: 'Not recorded', fraction: null, over: false }
  if (!isNumber(limit) || limit <= 0) return { text: format(value), fraction: null, over: false }
  return { text: `${format(value)} of ${format(limit)}`, fraction: Math.min(1, Math.max(0, value / limit)), over: value > limit }
}
