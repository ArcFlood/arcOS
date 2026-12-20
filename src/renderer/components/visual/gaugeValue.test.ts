import { expect, it } from 'vitest'
import { gaugeValue } from './gaugeValue'

it.each([
  ['nothing used yet', 0, 10, { text: '0 of 10', fraction: 0, over: false }],
  ['part used', 2500, 10_000, { text: '2,500 of 10,000', fraction: 0.25, over: false }],
  ['exactly at the limit', 10, 10, { text: '10 of 10', fraction: 1, over: false }],
  ['over the limit', 15, 10, { text: '15 of 10', fraction: 1, over: true }],
  ['below zero', -1, 10, { text: '-1 of 10', fraction: 0, over: false }],
  ['no limit set', 5, 0, { text: '5', fraction: null, over: false }],
  ['negative limit', 5, -10, { text: '5', fraction: null, over: false }],
  ['limit missing', 5, null, { text: '5', fraction: null, over: false }],
  ['value missing', null, 10, { text: 'Not recorded', fraction: null, over: false }],
  ['broken value', Number.NaN, 10, { text: 'Not recorded', fraction: null, over: false }],
] as const)('%s', (_name, value, limit, expected) => {
  expect(gaugeValue(value, limit)).toEqual(expected)
})

it('writes both numbers in the unit it is given', () => {
  expect(gaugeValue(1.5, 10, (amount) => `$${amount.toFixed(2)}`).text).toBe('$1.50 of $10.00')
})
