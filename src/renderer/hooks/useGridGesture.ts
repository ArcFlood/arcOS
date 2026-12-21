import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { drag, MIN_H, MIN_W, span, swap, type Side } from '../workspace/gridGeometry'
import type { WorkspaceGridModule } from '../workspace/types'

/** A press on a title bar or handle, or a key on a title bar's move button. */
export type StartGesture = (
  event: React.MouseEvent<HTMLElement> | React.KeyboardEvent<HTMLElement>, moduleId: string, sideX: Side, sideY: Side,
) => void

/** A press becomes a drag only after this many pixels, so a click on a title bar moves nothing. */
export const DRAG_AFTER_PX = 4
/** Within this many pixels of the page's top or bottom, a drag scrolls the page by STEP each frame. */
const SCROLL_EDGE_PX = 40
const SCROLL_STEP_PX = 12
export const ARROW_STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

export type Handle = 'left' | 'right' | 'top' | 'bottom' | 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right'

export const RESIZE_HANDLES: Array<[Handle, Side, Side]> = [
  ['left', -1, 0], ['right', 1, 0], ['top', 0, -1], ['bottom', 0, 1],
  ['top_left', -1, -1], ['top_right', 1, -1], ['bottom_left', -1, 1], ['bottom_right', 1, 1],
]

/** Where every docked module would be if the drag of `id` ended now. */
export interface GridPreview {
  id: string
  modules: WorkspaceGridModule[]
}

/** Places and sizes of the current page's docked modules, so a change to only a title or chat is not a layout change. */
const placesKey = () => {
  const { activePageId, layout } = useWorkspaceStore.getState()
  return JSON.stringify([activePageId, layout.modules.filter((m) => !m.detached).map(({ id, x, y, w, h }) => [id, x, y, w, h])])
}

/** Calls `end` on any other layout change. That change has already been applied, so ending restores nothing over it. */
const endOnOtherChange = (end: () => void) => {
  const startKey = placesKey()
  return useWorkspaceStore.subscribe((state, before) => {
    if ((state.layout !== before.layout || state.activePageId !== before.activePageId) && placesKey() !== startKey) end()
  })
}

/**
 * Moves (sides 0, 0) or resizes a module. The module follows the pointer by the pixel, and the preview holds where it
 * and the modules it pushes will land. The store changes once, on drop. A move onto another module's title bar, as it
 * was at the start, swaps the two. Escape, losing the pointer or the window, or any other layout change, such as a
 * shortcut, cancels it and restores the start.
 * By keyboard, Enter on the move button starts arranging: arrows move, Shift+arrows resize, Enter keeps, and Escape,
 * leaving the button or another layout change cancels. Each result is announced in the module's status line.
 */
export function useGridGesture(): { preview: GridPreview | null; start: StartGesture } {
  const [preview, setPreview] = useState<GridPreview | null>(null)
  const stop = useRef<() => void>()
  useEffect(() => () => stop.current?.(), [])

  const arrange = useCallback((event: React.KeyboardEvent<HTMLElement>, moduleId: string) => {
    const button = event.currentTarget
    const status = button.closest('[data-grid-module]')?.querySelector('[role="status"]')
    const startLayout = useWorkspaceStore.getState().layout.modules.filter((module) => !module.detached)
    if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey || !status || !startLayout.some((module) => module.id === moduleId)) return
    // Also stops the Enter from clicking the button.
    event.preventDefault()
    event.stopPropagation()
    stop.current?.()
    const title = button.textContent ?? ''
    const say = (text: string) => { status.textContent = text }
    let modules = startLayout

    const end = () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', cancel)
      button.removeEventListener('blur', cancel)
      unsubscribe()
      setPreview(null)
      stop.current = undefined
    }
    const cancel = () => {
      end()
      say(`${title} move cancelled`)
    }

    // On window and capturing, so these keys reach nothing else: the app-wide arrow keys that move focus pause meanwhile.
    const onKey = (next: KeyboardEvent) => {
      const step = ARROW_STEPS[next.key]
      if (next.metaKey || next.ctrlKey || next.altKey || (!step && next.key !== 'Enter' && next.key !== 'Escape')) return
      next.stopImmediatePropagation()
      next.preventDefault()
      if (next.key === 'Escape') return cancel()
      if (next.key === 'Enter') {
        end()
        if (JSON.stringify(modules) !== JSON.stringify(startLayout)) useWorkspaceStore.getState().arrangeModules(modules)
        return say(`${title} placed`)
      }
      const side = next.shiftKey ? 1 : 0
      const box = modules.find((module) => module.id === moduleId)!
      // From the start layout with only this module changed, so modules it no longer covers go back.
      modules = drag(startLayout.map((module) => (module.id === moduleId ? box : module)), moduleId, side, side, ...step)
      const placed = modules.find((module) => module.id === moduleId)!
      // A live region does not read the same text twice, so a key that changes nothing says so.
      if (placed.x === box.x && placed.y === box.y && placed.w === box.w && placed.h === box.h) return say(`${title} cannot go further`)
      setPreview({ id: moduleId, modules })
      say(`${title}: column ${placed.x + 1}, row ${placed.y + 1}, ${placed.w} by ${placed.h}`)
    }

    const unsubscribe = endOnOtherChange(cancel)
    stop.current = cancel
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', cancel)
    button.addEventListener('blur', cancel)
    setPreview({ id: moduleId, modules })
    say(`Arranging ${title}. Arrows move, Shift+arrows resize, Enter keeps, Escape cancels.`)
  }, [])

  const start = useCallback<StartGesture>((event, moduleId, sideX, sideY) => {
    if ('key' in event) return arrange(event, moduleId)
    if (event.button !== 0 || (event.target as HTMLElement).closest('button:not([data-move]), [data-keyboard-menu]')) return
    const frame = event.currentTarget.closest<HTMLElement>('[data-grid-module]')
    const grid = frame?.closest<HTMLElement>('[data-arcos-grid-shell]')
    const scroller = grid?.parentElement
    const startLayout = useWorkspaceStore.getState().layout.modules.filter((module) => !module.detached)
    const box = startLayout.find((module) => module.id === moduleId)
    if (!frame || !grid || !scroller || !box) return
    event.preventDefault()
    stop.current?.()

    const gap = parseFloat(window.getComputedStyle(grid).columnGap) || 0
    const gridRect = grid.getBoundingClientRect()
    const own = frame.getBoundingClientRect()
    const [cellX, cellY] = [(own.width + gap) / box.w, (own.height + gap) / box.h]
    const headHeight = frame.querySelector('header')?.getBoundingClientRect().height ?? 0
    const [left, top] = [own.left - gridRect.left, own.top - gridRect.top]
    const [startX, startY, startScroll] = [event.clientX, event.clientY, scroller.scrollTop]
    // The page itself does not move during a drag, so its edges are read once.
    const view = scroller.getBoundingClientRect()
    const scrollStep = (y: number) => {
      if (y < view.top + SCROLL_EDGE_PX) return -SCROLL_STEP_PX
      return y > view.bottom - SCROLL_EDGE_PX ? SCROLL_STEP_PX : 0
    }
    // A press inside an edge zone, such as a bottom handle in a full window, scrolls only once the pointer has left it.
    let armed = !scrollStep(startY)
    let pointer = { clientX: startX, clientY: startY }
    let dragging = false
    let shown = ''
    let raf = 0

    // The same result for the outline and the drop, so a drop never does something the outline did not show.
    const result = () => {
      const scrolled = scroller.scrollTop - startScroll
      const [dx, dy] = [pointer.clientX - startX, pointer.clientY - startY + scrolled]
      // The grid moves only by the page's scroll, so no layout is read after the style writes.
      const [x, y] = [pointer.clientX - gridRect.left, pointer.clientY - gridRect.top + scrolled]
      const target = sideX === 0 && sideY === 0
        ? startLayout.find((b) => b.id !== moduleId && x >= b.x * cellX && x < (b.x + b.w) * cellX && y >= b.y * cellY && y < b.y * cellY + headHeight)
        : undefined
      const modules = target ? swap(startLayout, moduleId, target.id) : drag(startLayout, moduleId, sideX, sideY, dx / cellX, dy / cellY)
      return { dx, dy, modules }
    }

    const update = () => {
      const { dx, dy, modules } = result()
      if (!dragging && Math.hypot(dx, dy) < DRAG_AFTER_PX) return false
      dragging = true
      // The module keeps its start cells and is drawn over them by the pixel, so it is never rebuilt.
      const [l, r] = span(sideX, left, left + own.width, dx, MIN_W * cellX - gap, gridRect.width)
      const [t, b] = span(sideY, top, top + own.height, dy, MIN_H * cellY - gap, Infinity)
      Object.assign(frame.style, {
        position: 'absolute', zIndex: '30', transition: 'none', opacity: '0.9',
        left: `${l - left}px`, top: `${t - top}px`, width: `${r - l}px`, height: `${b - t}px`,
      })
      const next = JSON.stringify(modules)
      if (next === shown) return false
      shown = next
      setPreview({ id: moduleId, modules })
      return true
    }

    // Draws, then scrolls when the pointer is near an edge and keeps going each frame until the page stops moving.
    const tick = () => {
      const changed = update()
      const step = scrollStep(pointer.clientY)
      if (!step) armed = true
      const scrolling = dragging && armed && step !== 0
      const before = scroller.scrollTop
      if (scrolling) scroller.scrollTop += step
      // A new preview can add the rows the page needs to scroll on, so try again next frame.
      raf = scroller.scrollTop !== before || (scrolling && changed) ? window.requestAnimationFrame(tick) : 0
    }

    const onMove = (next: MouseEvent) => {
      // The left button is up, so its release went somewhere else.
      if (!(next.buttons & 1)) return end()
      pointer = next
      if (!raf) raf = window.requestAnimationFrame(tick)
    }

    const end = () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', end)
      unsubscribe()
      for (const key of ['position', 'zIndex', 'transition', 'opacity', 'left', 'top', 'width', 'height'] as const) frame.style[key] = ''
      setPreview(null)
      stop.current = undefined
    }

    const onUp = (next: MouseEvent) => {
      pointer = next
      const { dx, dy, modules } = result()
      const moved = (dragging || Math.hypot(dx, dy) >= DRAG_AFTER_PX) && JSON.stringify(modules) !== JSON.stringify(startLayout)
      end()
      if (moved) useWorkspaceStore.getState().arrangeModules(modules)
    }

    // On window and capturing, so the key cancels the drag and nothing behind it.
    const onKey = (next: KeyboardEvent) => {
      if (next.key !== 'Escape') return
      next.stopImmediatePropagation()
      next.preventDefault()
      end()
    }

    const unsubscribe = endOnOtherChange(end)

    stop.current = end
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', end)
  }, [arrange])

  return { preview, start }
}
