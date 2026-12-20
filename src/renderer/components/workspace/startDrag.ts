import type React from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { COLUMNS, drag, swap } from '../../workspace/gridGeometry'

export type Side = -1 | 0 | 1

/**
 * Moves (sides 0, 0) or resizes a module by whole cells with the grid maths, always from the layout at the start.
 * A move onto another module's title bar, as it was at the start, swaps the two.
 */
export function startDrag(event: React.MouseEvent<HTMLElement>, moduleId: string, sideX: Side, sideY: Side) {
  if ((event.target as HTMLElement).closest('button')) return
  event.preventDefault()
  event.stopPropagation()
  const grid = event.currentTarget.closest<HTMLElement>('[data-arcos-grid-shell]')
  if (!grid) return

  const styles = window.getComputedStyle(grid)
  const gap = parseFloat(styles.columnGap) || 0
  const rows = styles.gridTemplateRows.split(' ').length
  const rect = grid.getBoundingClientRect()
  const cellX = (rect.width + gap) / COLUMNS
  const cellY = (rect.height + gap) / rows
  const headHeight = event.currentTarget.getBoundingClientRect().height
  const { arrangeModules, layout } = useWorkspaceStore.getState()
  const start = layout.modules.filter((module) => !module.detached)
  const [startX, startY] = [event.clientX, event.clientY]
  // The same result for the preview and the drop, so a drop never does something the preview did not show.
  const result = (pointer: MouseEvent) => {
    const [x, y] = [pointer.clientX - rect.left, pointer.clientY - rect.top]
    const target = sideX === 0 && sideY === 0
      ? start.find((box) => box.id !== moduleId && x >= box.x * cellX && x < (box.x + box.w) * cellX && y >= box.y * cellY && y < box.y * cellY + headHeight)
      : undefined
    return target
      ? swap(start, moduleId, target.id)
      : drag(start, moduleId, sideX, sideY, (pointer.clientX - startX) / cellX, (pointer.clientY - startY) / cellY)
  }
  let frame = 0

  const onMove = (pointer: MouseEvent) => {
    window.cancelAnimationFrame(frame)
    frame = window.requestAnimationFrame(() => arrangeModules(result(pointer)))
  }

  const onUp = (pointer: MouseEvent) => {
    window.cancelAnimationFrame(frame)
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
    arrangeModules(result(pointer))
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
