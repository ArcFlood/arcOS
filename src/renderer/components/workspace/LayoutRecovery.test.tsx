import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { default: LayoutRecovery } = await import('./LayoutRecovery')
const { useWorkspaceStore } = await import('../../stores/workspaceStore')

it('says the saved workspace could not be read, and offers Try again and Start empty', () => {
  const hydrate = vi.fn()
  const startEmpty = vi.fn()
  useWorkspaceStore.setState({ unreadable: 'Unexpected token n in JSON', hydrate, startEmpty })
  render(<LayoutRecovery />)
  expect(screen.getByRole('alert').textContent).toContain('Unexpected token n in JSON')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(hydrate).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Start empty' }))
  expect(startEmpty).toHaveBeenCalledOnce()
})

it('says so again on each Try again that still cannot read it', () => {
  useWorkspaceStore.setState({ unreadable: 'Unexpected token n in JSON', hydrate: () => {} })
  render(<LayoutRecovery />)
  const first = screen.getByRole('alert')
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  const second = screen.getByRole('alert')
  // A new alert element, so a screen reader announces it again.
  expect(second).not.toBe(first)
  expect(second.textContent).toContain('Still could not read it.')
})
