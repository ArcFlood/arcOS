import { expect, it } from 'vitest'
import { shortcutKey } from './shortcutKey'

it('names an Option shortcut by the letter or digit pressed, not the symbol a Mac types', () => {
  expect(shortcutKey({ key: 'Ω', code: 'KeyZ', altKey: true })).toBe('z')
  expect(shortcutKey({ key: 'º', code: 'Digit0', altKey: true })).toBe('0')
})

it('names other keys by the key, so other keyboard layouts keep their letters', () => {
  expect(shortcutKey({ key: 'a', code: 'KeyQ', altKey: false })).toBe('a')
  expect(shortcutKey({ key: 'ArrowUp', code: 'ArrowUp', altKey: true })).toBe('arrowup')
})
