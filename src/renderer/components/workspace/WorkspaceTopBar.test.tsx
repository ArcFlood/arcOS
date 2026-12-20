import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import WorkspaceTopBar from './WorkspaceTopBar'

const renamePageTo = (name: string) => {
  render(<WorkspaceTopBar onOpenSettings={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /^Pages:/ }))
  fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Page name' }), { target: { value: name } })
}

it('renames a page', () => {
  renamePageTo('Research')
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(useWorkspaceStore.getState().pages[0].label).toBe('Research')
})

it('does not offer to save a blank page name', () => {
  renamePageTo('   ')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true)
})

it('closes only the name form on Escape, and returns focus to the menu button', () => {
  renamePageTo('Research')
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Page name' }), { key: 'Escape' })
  expect(screen.queryByRole('textbox')).toBeNull()
  const menu = screen.getByRole('button', { name: /^Pages:/ })
  expect(menu.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement).toBe(menu)
})

it('has no Rows or Columns steppers, because the grid no longer has a fixed size', () => {
  render(<WorkspaceTopBar onOpenSettings={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Workspace' }))
  expect(screen.getByRole('button', { name: /Re-dock All Windows/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /rows|columns/i })).toBeNull()
})

describe('asking before replacing the page', () => {
  const kept = { id: 'keep', panelId: 'tools' as const, x: 0, y: 0, w: 6, h: 11 }
  const file = { label: 'Theirs', version: 2, product: 'ARCOS', layout: { modules: [{ ...kept, id: 'new', panelId: 'routing' }] } }
  const openLayouts = (answer: boolean) => {
    Object.assign(window, { electron: { layoutImport: async () => ({ success: true, payload: file }) } })
    useWorkspaceStore.setState({ layout: { modules: [kept] }, savedLayouts: [{ id: 'lab', label: 'Lab', createdAt: 0, layout: { modules: [{ ...kept, id: 'lab-1', panelId: 'hestia' }] } }] })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(answer)
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Layouts' }))
    return confirm
  }
  afterEach(() => vi.restoreAllMocks())
  const panels = () => useWorkspaceStore.getState().layout.modules.map((module) => module.panelId)

  it.each([
    ['Reset To Empty', 'Reset this page? It replaces every module on this page with an empty grid.'],
    ['Lab', 'Open "Lab"? It replaces every module on this page.'],
    ['Import Layout', 'Import "Theirs"? It replaces every module on this page.'],
  ])('%s asks first, and cancelling keeps the page', async (button, question) => {
    const confirm = openLayouts(false)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${button}`) }))
    await waitFor(() => expect(confirm).toHaveBeenCalledWith(question))
    expect(panels()).toEqual(['tools'])
  })

  it.each([
    ['Reset To Empty', []],
    ['Lab', ['hestia']],
    ['Import Layout', ['routing']],
  ])('%s replaces the page once agreed', async (button, after) => {
    openLayouts(true)
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${button}`) }))
    await waitFor(() => expect(panels()).toEqual(after))
  })
})

describe('Undo button', () => {
  const before = { id: 'tools-1', panelId: 'tools' as const, x: 0, y: 0, w: 6, h: 11 }
  const undoButton = () => screen.getByRole('button', { name: 'Undo layout change' })
  const changeLayout = () => {
    useWorkspaceStore.getState().createPage()
    useWorkspaceStore.setState({ layout: { modules: [before] } })
    useWorkspaceStore.getState().arrangeModules([{ ...before, x: 6 }])
  }

  it('undoes the last layout change', () => {
    changeLayout()
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
    fireEvent.click(undoButton())
    expect(useWorkspaceStore.getState().layout.modules[0].x).toBe(0)
  })

  it('says why it does nothing when there is nothing to undo on this page', () => {
    changeLayout()
    useWorkspaceStore.getState().createPage()
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
    expect(undoButton().getAttribute('aria-disabled')).toBe('true')
    expect(undoButton().getAttribute('aria-description')).toBe('Nothing to undo on this page')
  })

  it('closes an open menu', () => {
    changeLayout()
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Pages:/ }))
    fireEvent.click(undoButton())
    expect(screen.getByRole('button', { name: /^Pages:/ }).getAttribute('aria-expanded')).toBe('false')
  })

  it('undoes the last layout change from the Edit menu', () => {
    let menuUndo = () => {}
    Object.assign(window, { electron: { onMenuEvent: (channel: string, callback: () => void) => {
      if (channel === 'menu:undo-layout') menuUndo = callback
      return () => {}
    } } })
    changeLayout()
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
    act(() => menuUndo())
    expect(useWorkspaceStore.getState().layout.modules[0].x).toBe(0)
  })
})

describe('Add', () => {
  const tools = { id: 'tools-1', panelId: 'tools' as const, x: 0, y: 0, w: 6, h: 11 }
  const terminal = { id: 'chat-1', panelId: 'chat' as const, x: 0, y: 11, w: 6, h: 11 }
  const openAdd = (modules: (typeof tools | typeof terminal)[] = [tools]) => {
    useWorkspaceStore.getState().createPage()
    useWorkspaceStore.setState({ layout: { modules } })
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  }
  const offered = () => within(screen.getByRole('list', { name: 'Modules' })).queryAllByRole('button').map((button) => button.textContent)

  it('lists the modules this page can still add, with the search box focused', () => {
    openAdd()
    expect(document.activeElement).toBe(screen.getByRole('searchbox', { name: 'Search modules' }))
    expect(offered()).toContain('Terminal')
    expect(offered()).toContain('Routing')
    expect(offered()).not.toContain('Tools')
  })

  it('still offers Terminal when the page has one', () => {
    openAdd([tools, terminal])
    expect(offered()).toContain('Terminal')
  })

  it('finds modules by name or description', () => {
    openAdd()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'budget' } })
    expect(offered()).toEqual(['Analytics'])
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } })
    expect(offered()).toEqual([])
    expect(screen.getByRole('status').textContent).toBe('No module matches "zzz"')
  })

  it('adds the picked module in the first gap and closes the list, and undo takes it back', () => {
    openAdd()
    fireEvent.click(screen.getByRole('button', { name: 'Routing' }))
    expect(useWorkspaceStore.getState().layout.modules[1]).toMatchObject({ panelId: 'routing', x: 6, y: 0 })
    expect(screen.queryByRole('searchbox')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Undo layout change' }))
    expect(useWorkspaceStore.getState().layout.modules).toEqual([tools])
  })

  it('adds the first match on Enter', () => {
    openAdd()
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'hestia' } })
    fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Enter' })
    expect(useWorkspaceStore.getState().layout.modules.map((module) => module.panelId)).toEqual(['tools', 'hestia'])
  })
})

describe('Tidy', () => {
  const tidyButton = () => screen.getByRole('button', { name: 'Tidy' })
  const showPage = (...ys: number[]) => {
    useWorkspaceStore.getState().createPage()
    useWorkspaceStore.setState({ layout: { modules: ys.map((y, i) => ({ id: `m${i}`, panelId: (['tools', 'routing'] as const)[i], x: 0, y, w: 6, h: 11 })) } })
    render(<WorkspaceTopBar onOpenSettings={() => {}} />)
  }
  const tops = () => useWorkspaceStore.getState().layout.modules.map((module) => module.y)

  it('closes the gaps by moving modules up, and undo puts them back', () => {
    showPage(4, 20)
    fireEvent.click(tidyButton())
    expect(tops()).toEqual([0, 11])
    fireEvent.click(screen.getByRole('button', { name: 'Undo layout change' }))
    expect(tops()).toEqual([4, 20])
  })

  it('says why it does nothing when there are no gaps', () => {
    showPage(0, 11)
    expect(tidyButton().getAttribute('aria-disabled')).toBe('true')
    expect(tidyButton().getAttribute('aria-description')).toBe('No gaps to close on this page')
    fireEvent.click(tidyButton())
    expect(useWorkspaceStore.getState().undoSteps[useWorkspaceStore.getState().activePageId!]).toBeUndefined()
  })
})
