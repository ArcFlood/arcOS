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

it.each(['transparency', 'routing', 'services', 'tools', 'prompt_inspector'] as const)('says %s shows this window only, because it keeps its data in memory', (panelId) => {
  render(<DetachedPanelWindow panelId={panelId} moduleId="a" />)
  expect(screen.getByText('This window only')).toBeTruthy()
})

it('does not say "this window only" for a panel that reads shared data', () => {
  render(<DetachedPanelWindow panelId="hestia" moduleId="a" />)
  expect(screen.queryByText('This window only')).toBeNull()
})

it('keeps every control and the "this window only" note out of the window drag area, so its tooltip opens by hover and keyboard', () => {
  render(<DetachedPanelWindow panelId="tools" moduleId="a" />)
  const note = screen.getByText('This window only')
  expect(note.tabIndex).toBe(0)
  for (const control of [...screen.getAllByRole('button'), note]) {
    expect(control.closest('.titlebar-drag, .titlebar-no-drag')!.classList.contains('titlebar-no-drag')).toBe(true)
  }
})

it('titles the window with the module name as a heading, apart from its badge', () => {
  render(<DetachedPanelWindow panelId="tools" moduleId="a" />)
  const heading = screen.getByRole('heading', { level: 2 })
  expect(heading.textContent).toBeTruthy()
  expect(heading.textContent).not.toMatch(/This window only/)
})
