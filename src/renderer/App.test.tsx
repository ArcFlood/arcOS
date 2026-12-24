import { render } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import App from './App'
import { useSettingsStore } from './stores/settingsStore'

vi.mock('./components/Layout', () => ({ default: () => null }))

it('never lets a personal colour replace a status colour', () => {
  useSettingsStore.setState((state) => ({
    settings: { ...state.settings, appearanceAccentColor: '#123456', appearanceAccentSecondaryColor: '#654321' },
  }))
  render(<App />)
  const { style } = document.documentElement
  for (const status of ['success', 'warning', 'danger', 'busy']) expect(style.getPropertyValue(`--arcrelay-${status}`)).toBe('')
  expect(style.getPropertyValue('--arcrelay-accent-secondary')).toBe('#654321')
})
