import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import StartupSequence from './StartupSequence'

it('closes by a named button, and does not claim the workspace is ready', () => {
  vi.stubGlobal('electron', {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  render(<StartupSequence />)
  expect(screen.queryByText(/workspace ready/i)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'arcRelay: close start screen' }))
  expect(screen.queryByRole('button', { name: 'arcRelay: close start screen' })).toBeNull()
  vi.unstubAllGlobals()
})

it('names the close button with the arcRelay it shows (WCAG 2.5.3)', () => {
  vi.stubGlobal('electron', {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  render(<StartupSequence />)
  const button = screen.getByRole('button', { name: /close/i })
  expect(button.textContent).toContain('arcRelay')
  expect(button.getAttribute('aria-label')).toContain('arcRelay')
  vi.unstubAllGlobals()
})
