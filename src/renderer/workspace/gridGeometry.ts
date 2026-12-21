// Pure grid maths for the workspace. Cells are 0-based; x + w never passes COLUMNS, rows grow without limit.
// Callers pass docked modules only: detached ones take no space.

export const COLUMNS = 24
export const MIN_W = 3
export const MIN_H = 5
const GRID = { columns: COLUMNS, minW: MIN_W, minH: MIN_H }

export interface Box {
  id: string
  x: number
  y: number
  w: number
  h: number
}

export type Side = -1 | 0 | 1

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** One axis of a resize, in pixels. Crossing the opposite edge restores the dragged edge and continues from the other side. */
export function span(side: Side, start: number, end: number, delta: number, min: number, max: number): [number, number] {
  if (side === 0) {
    const moved = Math.min(Math.max(start + delta, 0), max - (end - start))
    return [moved, moved + end - start]
  }
  const pointer = Math.min(Math.max((side === 1 ? end : start) + delta, 0), max)
  if (side === 1) return pointer < start ? [pointer, end] : [start, Math.max(pointer, start + min)]
  return pointer > end ? [start, pointer] : [Math.min(pointer, end - min), end]
}

/** Keeps a box inside the sides, below the top and at least the minimum size. Numbers must be finite: reject damaged ones first. */
export function clamp<T extends Omit<Box, 'id'>>(box: T, grid = GRID): T {
  const w = Math.min(Math.max(box.w, grid.minW), grid.columns)
  return { ...box, w, h: Math.max(box.h, grid.minH), x: Math.min(Math.max(box.x, 0), grid.columns - w), y: Math.max(box.y, 0) }
}

/** True when the box lies inside the sides and covers none of the others. */
export function fits(boxes: Box[], box: Box): boolean {
  return box.x >= 0 && box.y >= 0 && box.x + box.w <= COLUMNS && !boxes.some((b) => b.id !== box.id && overlaps(b, box))
}

/** Puts `active` in place and moves every module in the way down by just enough. Always start from the drag's start layout. */
export function push<T extends Box>(start: T[], active: T): T[] {
  const placed: Box[] = [active]
  const order = start.filter((b) => b.id !== active.id).sort((a, b) => a.y - b.y || a.x - b.x)
  const moved = new Map<string, T>([[active.id, active]])
  for (const box of order) {
    const hits = (y: number) => placed.filter((p) => overlaps(p, { ...box, y }))
    let y = box.y
    for (let hit = hits(y); hit.length; hit = hits(y)) y = Math.max(...hit.map((p) => p.y + p.h))
    const next = y === box.y ? box : { ...box, y }
    placed.push(next)
    moved.set(box.id, next)
  }
  return start.map((b) => moved.get(b.id) ?? b)
}

/**
 * Moves or resizes one module by whole cells, then pushes what it lands on. Sides 0, 0 is a move.
 * Distances are rounded to cells and a non-finite one counts as 0. Boxes in `start` must already be clamped.
 * `grid` defaults to the workspace's; Hestia passes its own.
 */
export function drag<T extends Box>(
  start: T[], id: string, sideX: Side, sideY: Side, distanceX: number, distanceY: number,
  grid = GRID,
): T[] {
  const box = start.find((b) => b.id === id)
  if (!box) return start
  const [dx, dy] = [distanceX, distanceY].map((d) => (Number.isFinite(d) ? Math.round(d) : 0))
  const [x, right] = span(sideX, box.x, box.x + box.w, dx, grid.minW, grid.columns)
  const [y, bottom] = span(sideY, box.y, box.y + box.h, dy, grid.minH, Infinity)
  return push(start, { ...box, x, y, w: right - x, h: bottom - y })
}

/** Exchanges the places and sizes of two modules. */
export function swap<T extends Box>(boxes: T[], a: string, b: string): T[] {
  const boxA = boxes.find((m) => m.id === a)
  const boxB = boxes.find((m) => m.id === b)
  if (!boxA || !boxB) return boxes
  const place = ({ x, y, w, h }: Box) => ({ x, y, w, h })
  return boxes.map((m) => (m.id === a ? { ...m, ...place(boxB) } : m.id === b ? { ...m, ...place(boxA) } : m))
}

/** Closes the gaps by moving every module as far up as it can go. Never moves one sideways or down. */
export function tidy<T extends Box>(boxes: T[]): T[] {
  const placed: Box[] = []
  const moved = new Map<string, T>()
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const tops = [0, ...placed.map((p) => p.y + p.h)].filter((y) => y <= box.y).sort((a, b) => a - b)
    const y = tops.find((top) => !placed.some((p) => overlaps(p, { ...box, y: top }))) ?? box.y
    const next = { ...box, y }
    placed.push(next)
    moved.set(box.id, next)
  }
  return boxes.map((b) => moved.get(b.id) ?? b)
}

/** First place, top to bottom then left to right, where a w × h module fits; otherwise the bottom. Never fails. Needs MIN_W <= w <= COLUMNS. */
export function firstGap(boxes: Box[], w: number, h: number): { x: number; y: number } {
  const bottom = Math.max(0, ...boxes.map((b) => b.y + b.h))
  for (let y = 0; y < bottom; y++)
    for (let x = 0; x + w <= COLUMNS; x++) if (fits(boxes, { id: '', x, y, w, h })) return { x, y }
  return { x: 0, y: bottom }
}
