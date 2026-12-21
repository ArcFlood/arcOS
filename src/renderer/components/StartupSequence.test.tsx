import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import StartupSequence from './StartupSequence'

it('closes by a named button, and does not claim the workspace is ready', () => {
  vi.stubGlobal('electron', {})
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  render(<StartupSequence />)
  expect(screen.queryByText(/workspace ready/i)).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Close start screen' }))
  expect(screen.queryByRole('button', { name: 'Close start screen' })).toBeNull()
  vi.unstubAllGlobals()
})
