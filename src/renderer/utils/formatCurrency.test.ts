import { expect, it } from 'vitest'
import { formatCurrency, formatCurrencyExact } from './formatCurrency'

it('shows an amount under a cent as under a cent, never as thousandths that read like millions', () => {
  expect(formatCurrency(0.0005)).toBe('<$0.01')
  expect(formatCurrency(0.009)).toBe('<$0.01')
  expect(formatCurrency(0)).toBe('$0.00')
  expect(formatCurrency(0.01)).toBe('$0.01')
  expect(formatCurrency(0.0123)).toBe('$0.01')
  expect(formatCurrency(3)).toBe('$3.00')
})

it('keeps the exact amount for the tooltip', () => {
  expect(formatCurrencyExact(0.0005)).toBe('$0.0005')
  expect(formatCurrencyExact(0.0123)).toBe('$0.0123')
  expect(formatCurrencyExact(0.00000123)).toBe('$0.000001')
  expect(formatCurrencyExact(3)).toBe('$3.00')
  expect(formatCurrencyExact(1234.5)).toBe('$1234.50')
})
