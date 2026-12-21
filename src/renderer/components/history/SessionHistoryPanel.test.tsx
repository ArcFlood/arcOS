import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import SessionHistoryPanel from './SessionHistoryPanel'

it('shows the History screen with its icon tabs, and closes from a named button', async () => {
  Object.assign(window, { electron: { sessionList: async () => ({ success: false, sessions: [], error: 'disk unreadable' }) } })
  const onClose = vi.fn()
  const { container } = render(<SessionHistoryPanel open onClose={onClose} />)
  expect(screen.getByRole('dialog', { name: 'Session History' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Routing Logs' })).toBeTruthy()
  expect(await screen.findByText(/disk unreadable/)).toBeTruthy()
  expect(container.querySelector('[title]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Close session history' }))
  expect(onClose).toHaveBeenCalled()
})
