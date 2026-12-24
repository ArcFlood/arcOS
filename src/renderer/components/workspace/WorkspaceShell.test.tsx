import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./WorkspacePanelContent', () => ({ default: () => null }))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
// Layout changes tell detached windows; that does not matter here.
Object.assign(window, { electron: {} })
const { default: WorkspaceShell } = await import('./WorkspaceShell')
const { default: WorkspaceTopBar } = await import('./WorkspaceTopBar')
const { useWorkspaceStore } = await import('../../stores/workspaceStore')

it('shows the recovery screen instead of the grid while the saved pages cannot be read, then puts focus on Add when the page is empty', () => {
  useWorkspaceStore.setState({ unreadable: 'Unexpected token n in JSON', layout: { modules: [] } })
  const open = () => {}
  const { container } = render(<><WorkspaceTopBar onOpenSettings={open} /><WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} /></>)
  expect(screen.getByRole('alert').textContent).toContain('could not read your saved pages')
  expect(container.querySelector('[data-arcrelay-grid-shell]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Start empty' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Add' }))
})

it('puts focus on the first module\'s move button once a recovery choice brings modules back', () => {
  useWorkspaceStore.setState({ unreadable: 'Unexpected token n in JSON', layout: { modules: [] } })
  const open = () => {}
  render(<WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} />)
  act(() => useWorkspaceStore.setState({ unreadable: null, layout: { modules: [{ id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 }] } }))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tools' }))
})

it('is the page\'s main landmark, named Workspace grid', () => {
  useWorkspaceStore.setState({ unreadable: null, layout: { modules: [] } })
  const open = () => {}
  render(<WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} />)
  expect(screen.getByRole('main', { name: 'Workspace grid' })).toBeTruthy()
})

describe('adding on empty space', () => {
  // 24 columns by 32 rows of 10 px each.
  beforeEach(() => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const size = (this as HTMLElement).dataset.arcrelayGridShell ? { width: 240, height: 320 } : { width: 0, height: 0 }
      return { left: 0, top: 0, x: 0, y: 0, right: size.width, bottom: size.height, ...size, toJSON: () => ({}) }
    })
  })
  afterEach(() => vi.restoreAllMocks())

  const show = () => {
    useWorkspaceStore.setState({ unreadable: null, layout: { modules: [{ id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 }] } })
    const open = () => {}
    const { container } = render(<WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} />)
    return container.querySelector('[data-arcrelay-grid-shell]')!
  }
  const plus = () => screen.queryByRole('button', { name: 'Add a module here' })

  it('shows "+" under the pointer on empty space only', () => {
    const grid = show()
    fireEvent.mouseMove(grid, { clientX: 105, clientY: 25 })
    expect((plus() as HTMLElement).style.gridColumn).toBe('11 / span 1')
    expect((plus() as HTMLElement).style.gridRow).toBe('3 / span 1')
    fireEvent.mouseMove(grid, { clientX: 5, clientY: 5 })
    expect(plus()).toBeNull()
    fireEvent.mouseMove(grid, { clientX: 105, clientY: 25 })
    fireEvent.mouseLeave(grid)
    expect(plus()).toBeNull()
  })

  it('places the module picked from "+" there', () => {
    const grid = show()
    fireEvent.mouseMove(grid, { clientX: 105, clientY: 25 })
    fireEvent.click(plus()!)
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search modules' }))
    fireEvent.click(screen.getByRole('button', { name: 'Routing' }))
    expect(useWorkspaceStore.getState().layout.modules[1]).toMatchObject({ panelId: 'routing', x: 10, y: 2, w: 6, h: 11 })
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it('closes the list on Escape and puts focus on the first module\'s move button, leaving other panels open', () => {
    const grid = show()
    const appEscape = vi.fn()
    window.addEventListener('keydown', appEscape)
    fireEvent.mouseMove(grid, { clientX: 105, clientY: 25 })
    fireEvent.click(plus()!)
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' })
    window.removeEventListener('keydown', appEscape)
    expect(appEscape).not.toHaveBeenCalled()
    expect(screen.queryByRole('searchbox')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tools' }))
  })

  it('drops "+" once a module covers its cell, as after undo or Tidy', () => {
    const grid = show()
    fireEvent.mouseMove(grid, { clientX: 105, clientY: 25 })
    act(() => useWorkspaceStore.setState({ layout: { modules: [{ id: 'a', panelId: 'tools', x: 8, y: 0, w: 6, h: 11 }] } }))
    expect(plus()).toBeNull()
  })

  it('closes the Add list when the page changes, so nothing is added to the wrong page', () => {
    const grid = show()
    fireEvent.mouseMove(grid, { clientX: 105, clientY: 25 })
    fireEvent.click(plus()!)
    act(() => useWorkspaceStore.setState({ activePageId: 'other' }))
    expect(screen.queryByRole('searchbox')).toBeNull()
  })
})

it('reveals a just-added module once, so coming back to its page does not take focus again', () => {
  useWorkspaceStore.setState({ unreadable: null, revealModuleId: 'a', layout: { modules: [{ id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 }] } })
  const open = () => {}
  render(<WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} />)
  expect(document.activeElement?.hasAttribute('data-move')).toBe(true)
  expect(useWorkspaceStore.getState().revealModuleId).toBeNull()
})
