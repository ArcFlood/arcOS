import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { WorkspaceNotices } = await import('./WorkspaceShell')
const { useWorkspaceStore } = await import('../../stores/workspaceStore')

it('announces the notices and not the buttons beside them', () => {
  useWorkspaceStore.setState({ notices: [{ level: 'error', text: 'Routing failed to initialize and was isolated.' }] })
  render(<WorkspaceNotices />)
  expect(screen.getByRole('status').textContent).toBe('Routing failed to initialize and was isolated.')
  expect(screen.getByRole('button', { name: 'Clear' })).toBeTruthy()
})
