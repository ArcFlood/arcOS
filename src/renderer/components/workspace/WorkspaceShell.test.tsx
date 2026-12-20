import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { default: WorkspaceShell } = await import('./WorkspaceShell')
const { useWorkspaceStore } = await import('../../stores/workspaceStore')

it('shows the recovery screen instead of the grid while the saved pages cannot be read, then puts focus on the grid', () => {
  useWorkspaceStore.setState({ unreadable: 'Unexpected token n in JSON', layout: { modules: [] } })
  const open = () => {}
  const { container } = render(<WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} />)
  expect(screen.getByRole('alert').textContent).toContain('could not read your saved pages')
  expect(container.querySelector('[data-arcos-grid-shell]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Start empty' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(document.activeElement).not.toBe(document.body)
  expect(document.activeElement?.contains(container.querySelector('[data-arcos-grid-shell]'))).toBe(true)
})
