// Pure layout undo. A step holds places and sizes only, plus the one module other than a Terminal that it added or
// removed, so undo never adds or removes a Terminal, and never changes a title, chat or detached state.
import { fits, type Box } from './gridGeometry'
import type { WorkspaceGridModule, WorkspaceLayout } from './types'

/** Steps kept per page, until the app closes. */
export const UNDO_LIMIT = 20

export interface UndoStep {
  /** Every docked module's place and size before the change. */
  boxes: Box[]
  added?: string
  removed?: { index: number; module: WorkspaceGridModule }
}

const place = ({ id, x, y, w, h }: Box): Box => ({ id, x, y, w, h })

/** The step that takes `after` back to `before`, or null when the change moved, added and removed nothing undo covers. */
export function undoStep(before: WorkspaceLayout, after: WorkspaceLayout): UndoStep | null {
  const boxes = before.modules.filter((m) => !m.detached).map(place)
  const was = new Map(boxes.map((b) => [b.id, b]))
  const added = after.modules.find((m) => m.panelId !== 'chat' && !before.modules.some((b) => b.id === m.id))?.id
  const index = before.modules.findIndex((m) => m.panelId !== 'chat' && !after.modules.some((a) => a.id === m.id))
  const moved = after.modules.some((m) => {
    const b = was.get(m.id)
    return b && !m.detached && (b.x !== m.x || b.y !== m.y || b.w !== m.w || b.h !== m.h)
  })
  if (!moved && !added && index < 0) return null
  return { boxes, ...(added && { added }), ...(index >= 0 && { removed: { index, module: before.modules[index] } }) }
}

/** Applies a step to the page as it is now. A module that arrived later stays, and moves down if it is in the way. */
export function undoLayout(layout: WorkspaceLayout, step: UndoStep): WorkspaceLayout {
  let modules = layout.modules.filter((m) => m.id !== step.added)
  const removed = step.removed
  // Every module but a Terminal is allowed once per page, so one opened again since wins.
  if (removed && !modules.some((m) => m.panelId === removed.module.panelId)) {
    const module = removed.module.detached ? { ...removed.module, detached: false } : removed.module
    modules = [...modules.slice(0, removed.index), module, ...modules.slice(removed.index)]
  }
  const was = new Map(step.boxes.map((b) => [b.id, b]))
  modules = modules.map((m) => {
    const b = was.get(m.id)
    return b ? { ...m, x: b.x, y: b.y, w: b.w, h: b.h } : m
  })
  const placed: Box[] = modules.filter((m) => !m.detached && was.has(m.id))
  const moved = new Map<string, WorkspaceGridModule>()
  for (const m of modules.filter((m) => !m.detached && !was.has(m.id)).sort((a, b) => a.y - b.y || a.x - b.x)) {
    let y = m.y
    while (!fits(placed, { ...m, y })) y++
    const next = { ...m, y }
    placed.push(next)
    if (y !== m.y) moved.set(m.id, next)
  }
  return { modules: modules.map((m) => moved.get(m.id) ?? m) }
}

/** Adds a step and keeps only the last UNDO_LIMIT. */
export function addStep(steps: UndoStep[], step: UndoStep): UndoStep[] {
  return [...steps, step].slice(-UNDO_LIMIT)
}
