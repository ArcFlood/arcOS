import { fireEvent, render, screen, waitFor } from '@testing-library/react'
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
