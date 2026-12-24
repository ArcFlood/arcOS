import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../../stores/settingsStore'
import ApiKeyInput from './ApiKeyInput'

afterEach(() => vi.restoreAllMocks())

it('asks before clearing the saved key', () => {
  const setApiKey = vi.fn().mockResolvedValue(true)
  useSettingsStore.setState({ hasApiKey: true, setApiKey })
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  render(<ApiKeyInput />)
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(confirm).toHaveBeenCalled()
  expect(setApiKey).not.toHaveBeenCalled()
  confirm.mockReturnValue(true)
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
  expect(setApiKey).toHaveBeenCalledWith('')
})

it.each([
  [null, 'Not checked yet'],
  [true, 'Key saved, not tested'],
  [false, 'No API key saved'],
])('says what arcRelay knows about the key when it is %s', (hasApiKey, text) => {
  useSettingsStore.setState({ hasApiKey })
  render(<ApiKeyInput />)
  expect(screen.getByText(text)).toBeTruthy()
})

it('names the show-key button by what it does', () => {
  useSettingsStore.setState({ hasApiKey: false })
  render(<ApiKeyInput />)
  fireEvent.click(screen.getByRole('button', { name: 'Show key' }))
  expect(screen.getByRole('button', { name: 'Hide key' })).toBeTruthy()
})
