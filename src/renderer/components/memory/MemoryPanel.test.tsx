import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import MemoryPanel from './MemoryPanel'

it('shows the same memory screen as the module, with a failed mark and a dash while the status check fails, and closes from a named button', async () => {
  Object.assign(window, { electron: { memoryStatus: async () => ({ success: false }) } })
  const onClose = vi.fn()
  const { container } = render(<MemoryPanel open onClose={onClose} />)
  expect(screen.getByRole('dialog', { name: 'ARC-Memory' })).toBeTruthy()
  expect(await screen.findByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getAllByText('—')).toHaveLength(3)
  expect(container.querySelector('[title]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Close memory' }))
  expect(onClose).toHaveBeenCalled()
})
