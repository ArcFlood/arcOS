import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { WORKSPACE_KEY } from '../../workspace/layoutStorage'
import DetachedPanelWindow from './DetachedPanelWindow'

vi.mock('../../hooks/useAppBootstrap', () => ({ default: () => {} }))
vi.mock('./WorkspacePanelContent', () => ({ default: () => null }))

const saved = (modules: unknown[]) => JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules } }] })
const tools = { id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11, detached: true }

afterEach(() => {
  localStorage.clear()
  useWorkspaceStore.setState({ following: false })
})

it('re-docks the module itself before closing, so it works when the main window is closed', () => {
  localStorage.setItem(WORKSPACE_KEY, saved([tools]))
  const close = vi.spyOn(window, 'close').mockImplementation(() => {})
  const redock = vi.fn()
  Object.assign(window, { electron: { workspaceRedockPanel: redock } })
  render(<DetachedPanelWindow panelId="tools" moduleId="a" />)
  fireEvent.click(screen.getByRole('button', { name: 'Re-dock' }))
  expect(redock).toHaveBeenCalledWith('a')
  expect(close).toHaveBeenCalled()
  expect(JSON.parse(localStorage.getItem(WORKSPACE_KEY)!).pages[0].layout.modules[0].detached).toBeFalsy()
})

it('follows changes the main window saves', () => {
  render(<DetachedPanelWindow panelId="tools" moduleId="a" />)
  expect(useWorkspaceStore.getState().following).toBe(true)
  localStorage.setItem(WORKSPACE_KEY, saved([{ ...tools, title: 'Renamed' }]))
  act(() => { window.dispatchEvent(new StorageEvent('storage', { key: WORKSPACE_KEY })) })
  expect(useWorkspaceStore.getState().layout.modules[0].title).toBe('Renamed')
})
