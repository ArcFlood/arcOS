import { act, render } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { WORKSPACE_KEY } from '../workspace/layoutStorage'
import Layout from './Layout'

vi.mock('../hooks/useAppBootstrap', () => ({ default: function useAppBootstrap() { useEffect(() => useWorkspaceStore.getState().hydrate(), []) } }))
vi.mock('./workspace/WorkspaceShell', () => ({ default: () => null }))
vi.mock('./workspace/WorkspaceTopBar', () => ({ default: () => null }))
vi.mock('./StartupSequence', () => ({ default: () => null }))

const tools = { id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11, detached: true }

afterEach(() => localStorage.clear())

it('sends the list of detached windows only once it is read and when it changes, so open windows stay where they are', () => {
  const sync = vi.fn()
  Object.assign(window, { electron: { workspaceSyncDetachedPanels: sync } })
  localStorage.setItem(WORKSPACE_KEY, JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules: [tools] } }] }))
  render(<Layout />)
  act(() => useWorkspaceStore.setState({ revealModuleId: 'x', notices: [{ level: 'info', text: 'redraw' }] }))
  expect(sync.mock.calls).toEqual([[[{ moduleId: 'a', panelId: 'tools' }]]])
  act(() => useWorkspaceStore.getState().redockPanel('a'))
  expect(sync).toHaveBeenLastCalledWith([])
})
