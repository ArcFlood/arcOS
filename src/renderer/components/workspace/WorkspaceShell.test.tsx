import type React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { swap } from '../../workspace/gridGeometry'
import type { WorkspaceGridModule } from '../../workspace/types'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
const { startDrag } = await import('./startDrag')
const { default: WorkspaceShell } = await import('./WorkspaceShell')
const { useWorkspaceStore } = await import('../../stores/workspaceStore')

it('shows a swap while dragging a title bar onto another, and drops what it showed', () => {
  // A grid of 24 columns and 32 rows, 10px each, with title bars 20px high.
  const grid = document.createElement('div')
  grid.dataset.arcosGridShell = 'true'
  const head = grid.appendChild(document.createElement('header'))
  grid.getBoundingClientRect = () => ({ left: 0, top: 0, width: 240, height: 320 }) as DOMRect
  head.getBoundingClientRect = () => ({ height: 20 }) as DOMRect
  vi.spyOn(window, 'getComputedStyle').mockReturnValue({ columnGap: '0px', gridTemplateRows: Array(32).fill('10px').join(' ') } as CSSStyleDeclaration)
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
  const a: WorkspaceGridModule = { id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 }
  const b: WorkspaceGridModule = { id: 'b', panelId: 'routing', x: 0, y: 11, w: 6, h: 11 }
  useWorkspaceStore.setState({ layout: { modules: [a, b] } })
  const swapped = swap([a, b], 'a', 'b')

  startDrag({ target: head, currentTarget: head, clientX: 5, clientY: 5, preventDefault() {}, stopPropagation() {} } as unknown as React.MouseEvent<HTMLElement>, 'a', 0, 0)
  // 11 rows down: the pointer is now on B's title bar.
  window.dispatchEvent(new MouseEvent('mousemove', { clientX: 5, clientY: 115 }))
  expect(useWorkspaceStore.getState().layout.modules).toEqual(swapped)
  window.dispatchEvent(new MouseEvent('mouseup', { clientX: 5, clientY: 115 }))
  expect(useWorkspaceStore.getState().layout.modules).toEqual(swapped)
})

it('shows the recovery screen instead of the grid while the saved pages cannot be read, then puts focus on the grid', () => {
  vi.restoreAllMocks()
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
