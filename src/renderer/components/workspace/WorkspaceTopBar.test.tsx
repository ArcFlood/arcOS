import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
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
