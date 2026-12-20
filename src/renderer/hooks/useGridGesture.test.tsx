import { useEffect } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drag, swap } from '../workspace/gridGeometry'
import type { WorkspaceGridModule } from '../workspace/types'

// Counts how often module contents are built, so a rebuilt Terminal (lost draft, scroll or reply) shows up.
const contents = vi.hoisted(() => ({ mounts: 0 }))
vi.mock('../components/workspace/WorkspacePanelContent', () => ({
  default: function Content() {
    useEffect(() => { contents.mounts += 1 }, [])
    return <textarea aria-label="Draft" />
  },
}))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
// New Terminals save a chat, and layout changes tell detached windows; neither matters here.
Object.assign(window, { electron: { db: { conversations: { save: async () => {} } } } })
const { default: WorkspaceShell } = await import('../components/workspace/WorkspaceShell')
const { useWorkspaceStore } = await import('../stores/workspaceStore')
const { useConversationStore } = await import('../stores/conversationStore')

// A fake layout: cells are 10px square, title bars 20px high, and the visible page runs from -100px to 400px,
// so only a pointer near those edges scrolls it.
const CELL = 10
const frames = new Map<number, FrameRequestCallback>()
let frameId = 0
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON() {} }) as DOMRect
const scroller = () => screen.getByLabelText('Workspace grid')
const cells = (element: Element) => {
  const { gridColumn, gridRow } = (element as HTMLElement).style
  const [x, w] = gridColumn.match(/\d+/g)!.map(Number)
  const [y, h] = gridRow.match(/\d+/g)!.map(Number)
  return [x - 1, y - 1, w, h]
}
const section = (id: string) => document.querySelector(`[data-grid-module="${id}"]`) as HTMLElement
const outline = () => document.querySelector('[data-grid-outline]')
const modules = () => useWorkspaceStore.getState().layout.modules

beforeEach(() => {
  contents.mounts = 0
  frames.clear()
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (frames.set(++frameId, run), frameId))
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const element = this as HTMLElement
    // Read without throwing, so a drag that outlives the workspace still runs to the end.
    const page = document.querySelector<HTMLElement>('[aria-label="Workspace grid"]')
    const scrolled = page?.scrollTop ?? 0
    if (element === page) return rect(0, -100, 240, 500)
    if (element.dataset.arcosGridShell) return rect(0, -scrolled, 240, 1000)
    if (element.tagName === 'HEADER') return rect(0, 0, 0, 20)
    if (!element.dataset.gridModule && !element.dataset.gridOutline) return rect(0, 0, 0, 0)
    const [x, y, w, h] = cells(element)
    return rect(x * CELL, y * CELL - scrolled, w * CELL, h * CELL)
  })
})

function show(...boxes: WorkspaceGridModule[]) {
  useWorkspaceStore.setState({ layout: { modules: boxes } })
  const open = () => {}
  return render(<WorkspaceShell onOpenHistory={open} onOpenMemory={open} onOpenLog={open} onOpenSettings={open} />)
}
const press = (element: Element, x: number, y: number) => fireEvent.mouseDown(element, { clientX: x, clientY: y, button: 0 })
const moveTo = (x: number, y: number) => {
  // The left button stays down: a move without it means the release was lost.
  fireEvent.mouseMove(window, { clientX: x, clientY: y, buttons: 1 })
  nextFrame()
}
const nextFrame = () => act(() => {
  const due = [...frames.values()]
  frames.clear()
  due.forEach((run) => run(0))
})
const drop = (x: number, y: number) => act(() => { fireEvent.mouseUp(window, { clientX: x, clientY: y }) })

const a: WorkspaceGridModule = { id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 }
const b: WorkspaceGridModule = { id: 'b', panelId: 'routing', x: 6, y: 0, w: 6, h: 11 }

it('moves a module by its whole title bar: it follows the pointer, an outline shows where it lands, and it lands there', () => {
  show(a, b)
  press(section('a').querySelector('header h2')!, 5, 5)
  // Into B's body, below its title bar, so this is a move and not a swap.
  moveTo(68, 35)

  expect(modules()).toEqual([a, b])
  // Drawn over its start cells, not its landing cells, so the pixel offset is not added twice.
  expect(cells(section('a'))).toEqual([0, 0, 6, 11])
  expect([section('a').style.left, section('a').style.top]).toEqual(['63px', '30px'])
  expect(cells(outline()!)).toEqual([6, 3, 6, 11])
  expect(cells(section('b'))).toEqual([6, 14, 6, 11])

  drop(68, 35)
  expect(modules()).toEqual(drag([a, b], 'a', 0, 0, 6.3, 3))
  expect(modules()[0]).toMatchObject({ x: 6, y: 3 })
  expect(outline()).toBeNull()
  expect(section('a').style.left).toBe('')
})

it('swaps two modules when one is dropped on the other\'s title bar', () => {
  show(a, b)
  press(section('a').querySelector('header')!, 5, 5)
  moveTo(65, 5)
  expect(cells(outline()!)).toEqual([6, 0, 6, 11])
  drop(65, 5)
  expect(modules()).toEqual(swap([a, b], 'a', 'b'))
})

it.each([
  ['left', -1, 0], ['right', 1, 0], ['top', 0, -1], ['bottom', 0, 1],
  ['top_left', -1, -1], ['top_right', 1, -1], ['bottom_left', -1, 1], ['bottom_right', 1, 1],
] as const)('resizes a module by its %s handle', (handle, sideX, sideY) => {
  const m: WorkspaceGridModule = { id: 'm', panelId: 'tools', x: 9, y: 10, w: 6, h: 11 }
  show(m)
  press(section('m').querySelector(`[data-resize="${handle}"]`)!, 100, 100)
  moveTo(130, 130)
  drop(130, 130)
  const expected = drag([m], 'm', sideX, sideY, 3, 3)
  expect(expected).not.toEqual([m])
  expect(modules()).toEqual(expected)
})

it('drags the right corner across the module and past its left edge, ending as a left-edge drag would', () => {
  const m: WorkspaceGridModule = { id: 'm', panelId: 'tools', x: 6, y: 0, w: 6, h: 11 }
  show(m)
  press(section('m').querySelector('[data-resize="bottom_right"]')!, 120, 110)
  moveTo(0, 110)
  // Left side follows the pointer to the page's edge, right side back where it started.
  expect(section('m').style.left).toBe('-60px')
  expect(section('m').style.width).toBe('120px')
  drop(0, 110)
  expect(modules()).toEqual(drag([m], 'm', -1, 0, -6, 0))
  expect(modules()).toEqual([{ ...m, x: 0, w: 12 }])
})

it('keeps a Terminal\'s draft, scroll and running reply through a move, push and resize', () => {
  show({ ...a, panelId: 'chat' }, b)
  const draft = screen.getAllByLabelText('Draft')[0] as HTMLTextAreaElement
  fireEvent.change(draft, { target: { value: 'half a thought' } })
  draft.scrollTop = 40

  press(section('a').querySelector('header')!, 5, 5)
  moveTo(68, 35)
  drop(68, 35)
  press(section('a').querySelector('[data-resize="right"]')!, 120, 50)
  moveTo(60, 50)
  drop(60, 50)

  expect(modules()).toEqual([{ ...a, panelId: 'chat', x: 6, y: 3, w: 3 }, { ...b, y: 14 }])
  expect(screen.getAllByLabelText('Draft')[0]).toBe(draft)
  expect(draft.value).toBe('half a thought')
  expect(draft.scrollTop).toBe(40)
  expect(contents.mounts).toBe(2)
})

it('scrolls the page while the pointer is near its bottom or top edge, and the module goes with it', () => {
  show(a)
  press(section('a').querySelector('header')!, 5, 5)
  moveTo(5, 395)
  nextFrame()
  nextFrame()
  const scrolled = scroller().scrollTop
  expect(scrolled).toBeGreaterThan(0)

  moveTo(5, 150)
  nextFrame()
  expect(scroller().scrollTop).toBe(scrolled)
  expect(frames.size).toBe(0)
  expect(section('a').style.top).toBe(`${145 + scrolled}px`)

  moveTo(5, -95)
  nextFrame()
  expect(scroller().scrollTop).toBeLessThan(scrolled)
  drop(5, -95)
  expect(frames.size).toBe(0)
})

it('leaves the title bar buttons alone: pressing one starts no drag', () => {
  show(a, b)
  press(screen.getAllByRole('button', { name: 'Remove module' })[0], 5, 5)
  moveTo(68, 5)
  expect(outline()).toBeNull()
  expect(section('a').style.left).toBe('')
})

it('makes a Terminal active when its title bar is pressed', () => {
  useConversationStore.setState({ activeConversationId: null })
  show({ ...a, panelId: 'chat', conversationId: 'chat-1' }, b)
  press(section('a').querySelector('header')!, 5, 5)
  drop(5, 5)
  expect(useConversationStore.getState().activeConversationId).toBe('chat-1')
  expect(modules()[0]).toEqual({ ...a, panelId: 'chat', conversationId: 'chat-1' })
})

it('drops where the pointer is even when it is released before the next frame is drawn', () => {
  show(a, b)
  press(section('a').querySelector('header')!, 5, 5)
  fireEvent.mouseMove(window, { clientX: 68, clientY: 35, buttons: 1 })
  drop(68, 35)
  expect(modules()).toEqual(drag([a, b], 'a', 0, 0, 6.3, 3))
})

it('shows the landing outline as soon as a drag starts, before the module has moved a whole cell', () => {
  show(a, b)
  press(section('a').querySelector('header')!, 5, 5)
  moveTo(9, 5)
  expect(cells(outline()!)).toEqual([0, 0, 6, 11])
})

it('does not scroll when a drag starts inside an edge zone, such as a bottom handle in a full window, until the pointer leaves it and comes back', () => {
  const m: WorkspaceGridModule = { id: 'm', panelId: 'tools', x: 9, y: 21, w: 6, h: 11 }
  show(m)
  press(section('m').querySelector('[data-resize="bottom"]')!, 100, 390)
  moveTo(100, 380)
  nextFrame()
  expect(scroller().scrollTop).toBe(0)
  drop(100, 380)
  expect(modules()).toEqual([{ ...m, h: 10 }])

  press(section('m').querySelector('[data-resize="bottom"]')!, 100, 390)
  moveTo(100, 200)
  moveTo(100, 395)
  nextFrame()
  expect(scroller().scrollTop).toBeGreaterThan(0)
  drop(100, 395)
})

it('adds room below the last module during a drag, so a full page can scroll on down', () => {
  const m: WorkspaceGridModule = { id: 'm', panelId: 'tools', x: 9, y: 21, w: 6, h: 11 }
  show(m)
  // The page cannot scroll past its last row: the grid starts at 0 and the visible page ends at 400px.
  let top = 0
  Object.defineProperty(scroller(), 'scrollTop', {
    configurable: true,
    get: () => top,
    set: (value: number) => {
      const rows = Number(document.querySelector<HTMLElement>('[data-arcos-grid-shell]')!.style.gridTemplateRows.match(/repeat\((\d+)/)![1])
      top = Math.max(0, Math.min(value, rows * CELL - 400))
    },
  })
  press(section('m').querySelector('[data-resize="bottom"]')!, 100, 320)
  moveTo(100, 395)
  nextFrame()
  nextFrame()
  expect(scroller().scrollTop).toBeGreaterThan(0)
  drop(100, 395)
})

it('moves nothing and writes nothing on a click, a press that moves less than 4px or a right-button press', () => {
  show(a, b)
  const layout = useWorkspaceStore.getState().layout
  press(section('a').querySelector('header')!, 5, 5)
  moveTo(7, 7)
  expect(outline()).toBeNull()
  drop(7, 7)
  fireEvent.mouseDown(section('a').querySelector('header')!, { clientX: 5, clientY: 5, button: 2 })
  moveTo(68, 35)
  drop(68, 35)
  expect(outline()).toBeNull()
  expect(useWorkspaceStore.getState().layout).toBe(layout)
})

it('starts no drag from inside the open close menu', () => {
  useConversationStore.setState({ conversations: [{ id: 'chat-1', title: 'Chat', messages: [{ id: 'm1', role: 'user', content: 'hi' }], status: 'idle' }] as never })
  show({ ...a, panelId: 'chat', conversationId: 'chat-1' }, b)
  fireEvent.click(screen.getByRole('button', { name: 'Close terminal' }))
  press(document.querySelector('[data-keyboard-menu]')!, 50, 30)
  moveTo(100, 80)
  expect(outline()).toBeNull()
  useConversationStore.setState({ conversations: [] })
})

it('ends a drag when the workspace goes away, and writes nothing on a later release', () => {
  const { unmount } = show(a, b)
  press(section('a').querySelector('header')!, 5, 5)
  moveTo(68, 35)
  unmount()
  drop(68, 35)
  expect(modules()).toEqual([a, b])
  expect(frames.size).toBe(0)
})

describe('cancelling a drag', () => {
  // A drag of A into B's body, which would push B down.
  const startDrag = () => {
    show(a, b)
    press(section('a').querySelector('header')!, 5, 5)
    moveTo(68, 35)
    expect(outline()).not.toBeNull()
  }
  const expectCancelled = () => {
    expect(outline()).toBeNull()
    expect(section('a').style.left).toBe('')
    expect(frames.size).toBe(0)
  }

  it.each([
    ['Escape', () => fireEvent.keyDown(window, { key: 'Escape' })],
    ['losing the window', () => fireEvent.blur(window)],
    ['losing the pointer: a move with the button no longer down', () => fireEvent.mouseMove(window, { clientX: 70, clientY: 40, buttons: 0 })],
  ])('restores the start on %s, and a later release writes nothing', (_, cancel) => {
    startDrag()
    const layout = useWorkspaceStore.getState().layout
    act(() => { cancel() })
    expectCancelled()
    drop(68, 35)
    expect(useWorkspaceStore.getState().layout).toBe(layout)
  })

  it('lets Escape cancel only the drag, not what is behind it', () => {
    startDrag()
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    fireEvent.keyDown(window, { key: 'Escape' })
    window.removeEventListener('keydown', behind)
    expect(behind).not.toHaveBeenCalled()
  })

  it('keeps a New Terminal made during a drag, and cancels the drag', () => {
    startDrag()
    let id = ''
    act(() => { id = useWorkspaceStore.getState().createTerminal() })
    expectCancelled()
    drop(68, 35)
    expect(modules().map((m) => m.id)).toEqual(['a', 'b', id])
    expect(modules().slice(0, 2)).toEqual([a, b])
  })

  it('keeps a module opened or closed by its shortcut during a drag, and cancels the drag', () => {
    startDrag()
    act(() => useWorkspaceStore.getState().showPanel('memory'))
    expectCancelled()
    drop(68, 35)
    expect(modules().map((m) => m.panelId)).toEqual(['tools', 'routing', 'memory'])
    expect(modules().slice(0, 2)).toEqual([a, b])

    press(section('a').querySelector('header')!, 5, 5)
    moveTo(68, 35)
    act(() => useWorkspaceStore.getState().hidePanel('routing'))
    expectCancelled()
    drop(68, 35)
    expect(modules().map((m) => m.panelId)).toEqual(['tools', 'memory'])
    expect(modules()[0]).toEqual(a)
  })

  it('cancels the drag when a detached window closes and its module docks again', () => {
    const m: WorkspaceGridModule = { id: 'm', panelId: 'memory', x: 12, y: 0, w: 6, h: 11, detached: true }
    show(a, b, m)
    press(section('a').querySelector('header')!, 5, 5)
    moveTo(68, 35)
    act(() => useWorkspaceStore.getState().handleDetachedWindowClosed('m'))
    expectCancelled()
    drop(68, 35)
    expect(modules()).toEqual([a, b, { ...m, detached: false }])
  })

  it('leaves the next page alone when the page changes during a drag, and the first page as it was', () => {
    startDrag()
    const first = useWorkspaceStore.getState().activePageId!
    act(() => { useWorkspaceStore.getState().createPage('Second') })
    expect(outline()).toBeNull()
    expect(frames.size).toBe(0)
    const second = useWorkspaceStore.getState().layout
    drop(68, 35)
    expect(useWorkspaceStore.getState().layout).toBe(second)
    act(() => useWorkspaceStore.getState().activatePage(first))
    expect(modules()).toEqual([a, b])
  })

  it('keeps dragging when a title or chat changes, because places and sizes did not', () => {
    startDrag()
    act(() => useWorkspaceStore.getState().renameModule('b', 'Renamed'))
    expect(outline()).not.toBeNull()
    drop(68, 35)
    expect(modules()[0]).toMatchObject({ x: 6, y: 3 })
    expect(modules()[1]).toMatchObject({ title: 'Renamed' })
  })
})
