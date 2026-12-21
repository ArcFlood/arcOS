import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import SettingsPanel from './SettingsPanel'

const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Tools module shortcut' })

it.each([
  [{ key: 'k', metaKey: true }, '⌘K is already used by New Terminal Session'],
  // On a Mac, Option changes the key: ⌥⌘Z gives Ω and ⌥⌘H gives ˙.
  [{ key: 'Ω', code: 'KeyZ', metaKey: true, altKey: true }, '⌘⌥Z is already used by Undo layout change'],
  [{ key: '˙', code: 'KeyH', metaKey: true, altKey: true }, '⌘⌥H is already used by Close, hide, minimise or quit'],
  [{ key: 'f', code: 'KeyF', metaKey: true, ctrlKey: true }, '⌘F is already used by Full screen'],
  [{ key: 'ArrowUp', shiftKey: true }, '⇧↑ is already used by Resize while arranging'],
  [{ key: 'c', metaKey: true }, '⌘C is already used by Copy'],
])('refuses a module shortcut ARCOS already uses, and says which', (press, message) => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), press)
  expect(field().value).toBe('None')
  expect(screen.getByRole('status').textContent).toBe(message)
})

it('takes a free shortcut', () => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), { key: 'j', metaKey: true })
  expect(field().value).toBe('⌘J')
  expect(screen.getByRole('status').textContent).toBe('')
})

it('stores an Option shortcut by its letter, so the module toggle can match it', () => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), { key: '∆', code: 'KeyJ', metaKey: true, altKey: true })
  expect(field().value).toBe('⌘⌥J')
})

it('clears the refusal when the field is cleared', () => {
  render(<SettingsPanel />)
  fireEvent.keyDown(field(), { key: 'k', metaKey: true })
  fireEvent.keyDown(field(), { key: 'Backspace' })
  expect(screen.getByRole('status').textContent).toBe('')
})
