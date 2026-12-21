import { act, fireEvent, render, screen } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { useSettingsStore } from '../stores/settingsStore'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { WORKSPACE_KEY } from '../workspace/layoutStorage'
import Layout from './Layout'

vi.mock('../hooks/useAppBootstrap', () => ({ default: function useAppBootstrap() { useEffect(() => useWorkspaceStore.getState().hydrate(), []) } }))
vi.mock('./workspace/WorkspaceShell', () => ({ default: () => null }))
vi.mock('./workspace/WorkspaceTopBar', () => ({ default: () => null }))
vi.mock('./StartupSequence', () => ({ default: () => null }))
vi.mock('./settings/SettingsPanel', () => ({ default: ({ covered }: { covered?: boolean }) => <p>{covered ? 'Settings covered' : 'Settings on top'}</p> }))
vi.mock('./debug/ErrorLogPanel', () => ({ default: () => null }))
vi.mock('./history/SessionHistoryPanel', () => ({ default: () => null }))
vi.mock('./memory/MemoryPanel', () => ({ default: () => null }))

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

it.each([['l', 'Error Log'], ['h', 'History'], ['m', 'Memory']])('tells Settings it is covered while %s opens the %s over it', (key) => {
  Object.assign(window, { electron: { workspaceSyncDetachedPanels: vi.fn() } })
  useSettingsStore.setState({ settingsPanelOpen: true })
  render(<Layout />)
  expect(screen.getByText('Settings on top')).toBeTruthy()
  fireEvent.keyDown(window, { key, metaKey: true, shiftKey: true })
  expect(screen.getByText('Settings covered')).toBeTruthy()
  fireEvent.keyDown(window, { key: 'Escape' })
  expect(screen.getByText('Settings on top')).toBeTruthy()
  act(() => useSettingsStore.setState({ settingsPanelOpen: false }))
})

it('keeps the Settings Escape guard while the Bug Report is open over it, since Layout does not close the Bug Report on Escape', () => {
  const handlers: Record<string, () => void> = {}
  Object.assign(window, { electron: {
    workspaceSyncDetachedPanels: vi.fn(),
    onMenuEvent: (name: string, fn: () => void) => { handlers[name] = fn; return () => {} },
  } })
  useSettingsStore.setState({ settingsPanelOpen: true })
  render(<Layout />)
  act(() => handlers['menu:open-bug-report']())
  expect(screen.getByText('Settings on top')).toBeTruthy()
  act(() => useSettingsStore.setState({ settingsPanelOpen: false }))
})
