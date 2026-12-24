import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useWorkspaceStore } from '../stores/workspaceStore'
import { drag, MIN_H, MIN_W, span, swap, type Side } from '../workspace/gridGeometry'
import type { WorkspaceGridModule } from '../workspace/types'

/** A press on a title bar or handle, or a key or click on a title bar's move button. */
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

/** Live regions do not read the same text twice, so a repeat gets an invisible character added, then taken off. */
export const reannounce = (previous: string | null, text: string) => (previous === text ? `${text}\u200B` : text)

/**
 * Moves (sides 0, 0) or resizes a module. The module follows the pointer by the pixel, and the preview holds where it
 * and the modules it pushes will land. The store changes once, on drop. A move onto another module's title bar, as it
 * was at the start, swaps the two. Escape, losing the pointer or the window, or any other layout change, such as a
 * shortcut, cancels it and restores the start.
 * By keyboard, Enter on the move button starts arranging: arrows move, Shift+arrows resize, Enter keeps, and Escape,
 * focus leaving the button or another layout change cancels. A click on the move button that is not a drag starts the
 * same arranging and shows `arranging` buttons that press those keys through `arrangeKey`; focus on them is not leaving.
 * Each result is announced in the module's status line.
 */
export function useGridGesture(): { preview: GridPreview | null; start: StartGesture; arranging: string | null; arrangeKey: (key: string, shift: boolean) => void } {
  const [preview, setPreview] = useState<GridPreview | null>(null)
  const [arranging, setArranging] = useState<string | null>(null)
  const stop = useRef<() => void>()
  const press = useRef<(key: string, shift: boolean) => void>()
  /** The module being arranged, so activating its move button again only shows the buttons and keeps the moves. */
  const active = useRef<string | null>(null)
  /** The last press became a drag, so the click that follows it must not start arranging. */
  const dragged = useRef(false)
  useEffect(() => () => stop.current?.(), [])
  const arrangeKey = useCallback((key: string, shift: boolean) => press.current?.(key, shift), [])

  const arrange = useCallback((button: HTMLElement, moduleId: string, withButtons: boolean) => {
    const frame = button.closest<HTMLElement>('[data-grid-module]')
    const status = frame?.querySelector('[role="status"]')
    const startLayout = useWorkspaceStore.getState().layout.modules.filter((module) => !module.detached)
    if (!frame || !status || !startLayout.some((module) => module.id === moduleId)) return
    if (active.current === moduleId) return setArranging(moduleId)
    stop.current?.()
    // A click starts arranging without focus (mousedown is prevented), and the frame's focusout cancel needs it inside.
    button.focus()
    const title = button.textContent ?? ''
    const say = (text: string) => { status.textContent = reannounce(status.textContent, text) }
    const inButtons = (node: EventTarget | null) => node instanceof Node && Boolean(frame.querySelector('[data-arrange-toolbar]')?.contains(node))
    let modules = startLayout

    const end = () => {
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', cancel)
      frame.removeEventListener('focusout', onFocusOut)
      unsubscribe()
      // Done or Cancel on a button: the buttons go away, so focus goes back to the move button.
      if (inButtons(document.activeElement)) button.focus()
      setPreview(null)
      setArranging(null)
      stop.current = undefined
      press.current = undefined
      active.current = null
    }
    const cancel = () => {
      end()
      say(`${title} move cancelled`)
    }
    const onFocusOut = (event: FocusEvent) => {
      if (event.relatedTarget !== button && !inButtons(event.relatedTarget)) cancel()
    }

    const step = (key: string, shift: boolean) => {
      if (key === 'Escape') return cancel()
      if (key === 'Enter') {
        end()
        const placed = JSON.stringify(modules) === JSON.stringify(startLayout) || useWorkspaceStore.getState().arrangeModules(modules)
        return say(placed ? `${title} placed` : `${title} move cancelled: the layout changed in another window`)
      }
      const side = shift ? 1 : 0
      const box = modules.find((module) => module.id === moduleId)!
      // From the start layout with only this module changed, so modules it no longer covers go back.
      modules = drag(startLayout.map((module) => (module.id === moduleId ? box : module)), moduleId, side, side, ...ARROW_STEPS[key])
      const placed = modules.find((module) => module.id === moduleId)!
      if (placed.x === box.x && placed.y === box.y && placed.w === box.w && placed.h === box.h) return say(`${title} cannot go further`)
      setPreview({ id: moduleId, modules })
      say(`${title}: column ${placed.x + 1}, row ${placed.y + 1}, ${placed.w} by ${placed.h}`)
    }

    // On window and capturing, so these keys reach nothing else: the app-wide arrow keys that move focus pause meanwhile.
    const onKey = (next: KeyboardEvent) => {
      if (next.metaKey || next.ctrlKey || next.altKey || (!ARROW_STEPS[next.key] && next.key !== 'Enter' && next.key !== 'Escape')) return
      // Enter or Space on one of the buttons clicks it, so it does what it says and not Done.
      if (next.key === 'Enter' && inButtons(next.target)) return
      next.stopImmediatePropagation()
      next.preventDefault()
      step(next.key, next.shiftKey)
    }

    const unsubscribe = endOnOtherChange(cancel)
    stop.current = cancel
    press.current = step
    active.current = moduleId
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', cancel)
    frame.addEventListener('focusout', onFocusOut)
    setPreview({ id: moduleId, modules })
    setArranging(withButtons ? moduleId : null)
    say(`Arranging ${title}. Arrows move, Shift+arrows resize, Enter keeps, Escape cancels.`)
  }, [])

  const start = useCallback<StartGesture>((event, moduleId, sideX, sideY) => {
    if ('key' in event) {
      if (event.key !== 'Enter' || event.metaKey || event.ctrlKey || event.altKey) return
      // Also stops the Enter from clicking the button.
      event.preventDefault()
      event.stopPropagation()
      return arrange(event.currentTarget, moduleId, false)
    }
    if (event.type === 'click') {
      if (!dragged.current) arrange(event.currentTarget, moduleId, true)
      dragged.current = false
      return
    }
    dragged.current = false
    const target = event.target as HTMLElement
    // A press on the move button of the module being arranged is a click to come, not a drag that cancels the moves.
    if (event.button !== 0 || target.closest('button:not([data-move]), [data-keyboard-menu]') || (active.current === moduleId && target.closest('[data-move]'))) return
    const frame = event.currentTarget.closest<HTMLElement>('[data-grid-module]')
    const grid = frame?.closest<HTMLElement>('[data-arcrelay-grid-shell]')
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
      dragged.current = dragging || Math.hypot(dx, dy) >= DRAG_AFTER_PX
      const moved = dragged.current && JSON.stringify(modules) !== JSON.stringify(startLayout)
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

  return { preview, start, arranging, arrangeKey }
}
