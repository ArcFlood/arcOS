import { useEffect } from 'react'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { drag, swap } from '../workspace/gridGeometry'
import type { WorkspaceGridModule } from '../workspace/types'

// Counts how often module contents are built, so a rebuilt Terminal (lost draft, scroll or reply) shows up.
const contents = vi.hoisted(() => ({ mounts: 0 }))
vi.mock('../components/workspace/WorkspacePanelContent', () => ({
  // Cost's content takes focus as it appears, as a new Terminal's draft does.
  default: function Content({ panelId }: { panelId: string }) {
    useEffect(() => { contents.mounts += 1 }, [])
    return <textarea aria-label="Draft" autoFocus={panelId === 'cost'} />
  },
}))
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
// New Terminals save a chat, and layout changes tell detached windows; neither matters here.
Object.assign(window, { electron: { db: { conversations: { save: async () => {} } } } })
const { default: WorkspaceShell } = await import('../components/workspace/WorkspaceShell')
const { useWorkspaceStore } = await import('../stores/workspaceStore')
const { useConversationStore } = await import('../stores/conversationStore')
const { WORKSPACE_KEY } = await import('../workspace/layoutStorage')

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
    if (element.dataset.arcrelayGridShell) return rect(0, -scrolled, 240, 1000)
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
      const rows = Number(document.querySelector<HTMLElement>('[data-arcrelay-grid-shell]')!.style.gridTemplateRows.match(/repeat\((\d+)/)![1])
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

  it('cancels the drag when another window saves a new layout, keeps that layout, and the release writes nothing', () => {
    const saved = new Map<string, string>()
    const setItem = vi.fn((key: string, value: string) => { saved.set(key, value) })
    const before = localStorage
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem })
    try {
      startDrag()
      // Another window moves B to the left; its save reaches this one as a storage event, which Layout answers with hydrate.
      const { activePageId, pages } = useWorkspaceStore.getState()
      const other = [{ ...b, x: 0 }, { ...a, x: 6 }]
      saved.set(WORKSPACE_KEY, JSON.stringify({
        version: 3, activePageId, activeLayoutId: null, savedLayouts: [],
        pages: pages.map((page) => (page.id === activePageId ? { ...page, layout: { modules: other } } : page)),
      }))
      act(() => useWorkspaceStore.getState().hydrate())
      expectCancelled()
      drop(68, 35)
      expect(setItem).not.toHaveBeenCalled()
      expect(modules()).toEqual(other)
    } finally {
      vi.stubGlobal('localStorage', before)
    }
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

describe('arranging by keyboard', () => {
  const moveButton = (name = 'Tools') => screen.getByRole('button', { name })
  const key = (name: string, shiftKey = false) => fireEvent.keyDown(document.activeElement!, { key: name, shiftKey })
  const status = (id = 'a') => section(id).querySelector('[role="status"]')!.textContent
  const begin = () => {
    act(() => moveButton().focus())
    key('Enter')
  }

  it('moves with arrows, resizes with Shift+arrows and keeps it with Enter', () => {
    show(a, b)
    begin()
    expect(status()).toBe('Arranging Tools. Arrows move, Shift+arrows resize, Enter keeps, Escape cancels.')
    expect(cells(outline()!)).toEqual([0, 0, 6, 11])
    key('ArrowDown')
    key('ArrowDown')
    key('ArrowRight', true)
    expect(cells(outline()!)).toEqual([0, 2, 7, 11])
    expect(status()).toBe('Tools: column 1, row 3, 7 by 11')
    expect(modules()).toEqual([a, b])

    key('Enter')
    expect(modules()).toEqual([{ ...a, y: 2, w: 7 }, { ...b, y: 13 }])
    expect(outline()).toBeNull()
    expect(status()).toBe('Tools placed')
    expect(document.activeElement).toBe(moveButton())
  })

  it('says the move was cancelled, not placed, when another window moved this page\'s modules first', () => {
    const saved = new Map<string, string>()
    const before = localStorage
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) })
    try {
      show(a, b)
      begin()
      key('ArrowDown')
      // Another window moves B; this one has not heard yet.
      const { activePageId, pages } = useWorkspaceStore.getState()
      const other = [a, { ...b, x: 12 }]
      saved.set(WORKSPACE_KEY, JSON.stringify({
        version: 3, activePageId, activeLayoutId: null, savedLayouts: [],
        pages: pages.map((page) => (page.id === activePageId ? { ...page, layout: { modules: other } } : page)),
      }))
      key('Enter')
      expect(modules()).toEqual(other)
      expect(status()).toBe('Tools move cancelled: the layout changed in another window')
    } finally {
      vi.stubGlobal('localStorage', before)
    }
  })

  it('puts back a module it pushed once it moves off it, and writes nothing when it ends where it started', () => {
    show(a, b)
    const layout = useWorkspaceStore.getState().layout
    begin()
    for (let i = 0; i < 6; i++) key('ArrowRight')
    expect(cells(section('b'))).toEqual([6, 11, 6, 11])
    for (let i = 0; i < 6; i++) key('ArrowLeft')
    expect(cells(section('b'))).toEqual([6, 0, 6, 11])
    key('Enter')
    expect(useWorkspaceStore.getState().layout).toBe(layout)
  })

  it('stops at the sides, the top and the minimum size', () => {
    show(a)
    begin()
    key('ArrowLeft')
    key('ArrowUp')
    for (let i = 0; i < 5; i++) key('ArrowLeft', true)
    for (let i = 0; i < 10; i++) key('ArrowUp', true)
    expect(cells(outline()!)).toEqual([0, 0, 3, 5])
    expect(status()).toMatch(/^Tools cannot go further/)
  })

  it('says "cannot go further" again on each key that changes nothing, so a screen reader reads it again', () => {
    show(a)
    begin()
    key('ArrowLeft')
    const first = status()
    key('ArrowLeft')
    expect(status()).not.toBe(first)
    expect([first, status()].every((text) => text.startsWith('Tools cannot go further'))).toBe(true)
  })

  it('names the move button by its module, so headings read the title, and describes how to move it', () => {
    show(a)
    expect(screen.getByRole('heading', { name: 'Tools' })).toBeTruthy()
    expect(moveButton().getAttribute('aria-description')).toMatch(/move/i)
  })

  it('keeps the move button\'s focus ring visible: its heading does not clip it', () => {
    show(a)
    expect(moveButton().closest('h2')!.className).not.toMatch(/truncate|overflow/)
  })

  it('gives the move and remove buttons targets of at least 24px, clear of the resize handles', () => {
    show(a)
    for (const button of [moveButton(), screen.getByRole('button', { name: 'Remove module' })]) {
      expect(button.className).toMatch(/\bmin-h-6\b/)
      expect(button.className).toMatch(/\bmin-w-6\b/)
    }
  })

  // jsdom draws nothing, so this checks the layers: the title bar has none, its handles have one, its buttons a higher one.
  it('draws the top handles over the title bar and under its buttons', () => {
    show(a)
    const layer = (element: Element) => Number(/(?:^|\s)z-(\d+)/.exec(element.className)?.[1] ?? 0)
    const head = section('a').querySelector('header')!
    expect(layer(head)).toBe(0)
    for (const handle of ['top', 'top_left', 'top_right']) {
      expect(layer(section('a').querySelector(`[data-resize="${handle}"]`)!), handle).toBeGreaterThan(0)
    }
    for (const button of head.querySelectorAll('button')) {
      const raised = button.closest('[class*="z-"]')!
      expect(head.contains(raised) && raised !== head).toBe(true)
      expect(layer(raised)).toBeGreaterThan(layer(section('a').querySelector('[data-resize="top_left"]')!))
    }
  })

  it('draws the bottom-right grip solid, at 3:1 or more against the module', () => {
    show(a)
    const grip = section('a').querySelector('[data-resize="bottom_right"]')!.className
    expect(grip).toContain('border-[#8fa1b3]')
    expect(grip).not.toMatch(/border-\[#[0-9a-f]+\]\//)
  })

  it('cancels on Escape, and nothing behind it hears the keys it uses', () => {
    show(a, b)
    const layout = useWorkspaceStore.getState().layout
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    begin()
    key('ArrowDown')
    key('ArrowDown', true)
    key('Escape')
    window.removeEventListener('keydown', behind)
    expect(behind).not.toHaveBeenCalled()
    expect(outline()).toBeNull()
    expect(useWorkspaceStore.getState().layout).toBe(layout)
    expect(status()).toBe('Tools move cancelled')
  })

  it('leaves arrows to the app until Enter starts arranging', () => {
    show(a, b)
    const behind = vi.fn()
    window.addEventListener('keydown', behind)
    act(() => moveButton().focus())
    key('ArrowDown')
    window.removeEventListener('keydown', behind)
    expect(behind).toHaveBeenCalledOnce()
    expect(outline()).toBeNull()
  })

  it('cancels when focus leaves the move button', () => {
    show(a, b)
    begin()
    key('ArrowDown')
    act(() => moveButton('Routing').focus())
    expect(outline()).toBeNull()
    expect(status()).toBe('Tools move cancelled')
    key('ArrowDown')
    expect(outline()).toBeNull()
    expect(modules()).toEqual([a, b])
  })

  it('cancels when the layout changes some other way, such as a module shortcut, and keeps that change', () => {
    show(a, b)
    begin()
    key('ArrowDown')
    act(() => useWorkspaceStore.getState().showPanel('memory'))
    expect(outline()).toBeNull()
    expect(modules().map((m) => m.panelId)).toEqual(['tools', 'routing', 'memory'])
    expect(modules().slice(0, 2)).toEqual([a, b])
  })

  it('cancels when the layout changes while focus stays put, such as Undo from the menu, and keeps that change', () => {
    show(a, b)
    begin()
    key('ArrowDown')
    act(() => useWorkspaceStore.getState().arrangeModules([a, { ...b, x: 12 }]))
    expect(document.activeElement).toBe(moveButton())
    expect(outline()).toBeNull()
    expect(status()).toBe('Tools move cancelled')
    key('Enter')
    expect(modules()).toEqual([a, { ...b, x: 12 }])
  })

  it('cancels when the window loses focus', () => {
    show(a, b)
    begin()
    key('ArrowDown')
    fireEvent.blur(window)
    expect(outline()).toBeNull()
    expect(status()).toBe('Tools move cancelled')
  })

  it('says it cancelled when a mouse press ends arranging', () => {
    show(a, b)
    begin()
    key('ArrowDown')
    press(section('b').querySelector('header')!, 70, 5)
    expect(status()).toBe('Tools move cancelled')
  })

  it('ignores Enter with Command while arranging, so the moves so far are kept', () => {
    show(a, b)
    begin()
    key('ArrowDown')
    fireEvent.keyDown(document.activeElement!, { key: 'Enter', metaKey: true })
    expect(cells(outline()!)).toEqual([0, 1, 6, 11])
    expect(status()).toBe('Tools: column 1, row 2, 6 by 11')
  })

  it('cancels on the first Escape after its tooltip has opened', () => {
    vi.useFakeTimers()
    try {
      show(a, b)
      act(() => moveButton().focus())
      act(() => { vi.advanceTimersByTime(500) })
      expect(screen.getByRole('tooltip')).toBeTruthy()
      key('Enter')
      expect(screen.queryByRole('tooltip')).toBeNull()
      key('ArrowDown')
      key('Escape')
      expect(outline()).toBeNull()
      expect(status()).toBe('Tools move cancelled')
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts a mouse drag from the move button too, because it is part of the title bar', () => {
    show(a, b)
    press(moveButton(), 5, 5)
    moveTo(68, 35)
    drop(68, 35)
    expect(modules()[0]).toMatchObject({ x: 6, y: 3 })
  })
})

describe('arranging by click', () => {
  const moveButton = (name = 'Tools') => screen.getByRole('button', { name })
  const tool = (name: string) => within(screen.getByRole('group', { name: 'Arrange Tools' })).getByRole('button', { name })
  const status = (id = 'a') => section(id).querySelector('[role="status"]')!.textContent
  const begin = () => {
    act(() => moveButton().focus())
    fireEvent.click(moveButton())
  }

  it('starts arranging on a click and offers buttons that move, resize and keep, as the keys do', () => {
    show(a, b)
    begin()
    expect(status()).toMatch(/^Arranging Tools/)
    const names = within(screen.getByRole('group', { name: 'Arrange Tools' })).getAllByRole('button').map((button) => button.getAttribute('aria-label'))
    expect(names).toEqual(['Move left', 'Move up', 'Move right', 'Move down', 'Wider', 'Narrower', 'Taller', 'Shorter', 'Done', 'Cancel'])
    fireEvent.click(tool('Move down'))
    fireEvent.click(tool('Move down'))
    fireEvent.click(tool('Wider'))
    expect(cells(outline()!)).toEqual([0, 2, 7, 11])
    expect(status()).toBe('Tools: column 1, row 3, 7 by 11')
    expect(modules()).toEqual([a, b])
    fireEvent.click(tool('Done'))
    expect(modules()).toEqual([{ ...a, y: 2, w: 7 }, { ...b, y: 13 }])
    expect(screen.queryByRole('group')).toBeNull()
    expect(status()).toBe('Tools placed')
    expect(document.activeElement).toBe(moveButton())
  })

  it('focuses the move button when a click from elsewhere starts arranging', () => {
    show(a, b)
    act(() => (document.activeElement as HTMLElement | null)?.blur())
    fireEvent.click(moveButton())
    expect(document.activeElement).toBe(moveButton())
  })

  it('lets Enter on one of its buttons click that button, not place the module', () => {
    show(a, b)
    begin()
    act(() => tool('Move down').focus())
    fireEvent.keyDown(tool('Move down'), { key: 'Enter' })
    expect(screen.getByRole('group', { name: 'Arrange Tools' })).toBeTruthy()
    expect(modules()).toEqual([a, b])
  })

  it('cancels from its Cancel button, puts focus back on the move button, and one undo step covers a kept arrangement', () => {
    show(a, b)
    const layout = useWorkspaceStore.getState().layout
    begin()
    fireEvent.click(tool('Narrower'))
    act(() => tool('Cancel').focus())
    fireEvent.click(tool('Cancel'))
    expect(useWorkspaceStore.getState().layout).toBe(layout)
    expect(status()).toBe('Tools move cancelled')
    expect(document.activeElement).toBe(moveButton())
    begin()
    fireEvent.click(tool('Move right'))
    fireEvent.click(tool('Taller'))
    fireEvent.click(tool('Done'))
    act(() => useWorkspaceStore.getState().undo())
    expect(modules()).toEqual([a, b])
  })

  it('arranges the same module again after Done and after Cancel', () => {
    show(a, b)
    begin()
    fireEvent.click(tool('Move down'))
    fireEvent.click(tool('Done'))
    begin()
    fireEvent.click(tool('Move down'))
    fireEvent.click(tool('Done'))
    expect(modules()[0]).toMatchObject({ y: 2 })
    begin()
    act(() => tool('Cancel').focus())
    fireEvent.click(tool('Cancel'))
    begin()
    fireEvent.click(tool('Move down'))
    fireEvent.click(tool('Done'))
    expect(modules()[0]).toMatchObject({ y: 3 })
    expect(status()).toBe('Tools placed')
  })

  it('keeps arranging while focus is on its buttons, and cancels once focus leaves them', () => {
    show(a, b)
    begin()
    fireEvent.click(tool('Move down'))
    act(() => tool('Wider').focus())
    expect(outline()).not.toBeNull()
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    expect(status()).toBe('Tools: column 1, row 3, 6 by 11')
    act(() => moveButton('Routing').focus())
    expect(outline()).toBeNull()
    expect(screen.queryByRole('group')).toBeNull()
    expect(status()).toBe('Tools move cancelled')
  })

  it('says "cannot go further" from a button that changes nothing', () => {
    show(a)
    begin()
    fireEvent.click(tool('Move left'))
    expect(status()).toMatch(/^Tools cannot go further/)
  })

  it('shows no buttons when Enter starts arranging', () => {
    show(a)
    act(() => moveButton().focus())
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    expect(outline()).not.toBeNull()
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('shows no buttons after a drag from the move button, only after a click', () => {
    show(a, b)
    press(moveButton(), 5, 5)
    moveTo(68, 35)
    drop(68, 35)
    fireEvent.click(moveButton())
    expect(screen.queryByRole('group')).toBeNull()
    expect(modules()[0]).toMatchObject({ x: 6, y: 3 })
    press(moveButton(), 70, 40)
    drop(71, 40)
    fireEvent.click(moveButton())
    expect(screen.getByRole('group', { name: 'Arrange Tools' })).toBeTruthy()
  })

  it.each([
    ['a click', () => fireEvent.click(moveButton())],
    ['a mouse press and release', () => {
      press(moveButton(), 5, 5)
      drop(5, 5)
      fireEvent.click(moveButton())
    }],
  ])('keeps the moves so far when %s on the move button comes mid-arrange, and only shows the buttons', (_, activate) => {
    show(a, b)
    act(() => moveButton().focus())
    fireEvent.keyDown(moveButton(), { key: 'Enter' })
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' })
    activate()
    expect(screen.getByRole('group', { name: 'Arrange Tools' })).toBeTruthy()
    expect(status()).toBe('Tools: column 1, row 2, 6 by 11')
    fireEvent.click(tool('Done'))
    expect(modules()).toEqual([{ ...a, y: 1 }, { ...b }])
    expect(status()).toBe('Tools placed')
  })

  it('starts no drag when one of its buttons is pressed', () => {
    show(a, b)
    begin()
    press(tool('Move down'), 5, 5)
    moveTo(68, 35)
    expect(section('a').style.left).toBe('')
  })
})

describe('closing a Terminal', () => {
  it('closes its Save, Archive and Don\'t Save choices on Escape and puts focus back on its close button', () => {
    useConversationStore.setState({
      conversations: [{ id: 'c1', title: 'Chat', status: 'idle', messages: [{ id: 'm1', role: 'user', content: 'hi', timestamp: 0 }] }] as never,
    })
    show({ ...a, panelId: 'chat', conversationId: 'c1' })
    const close = screen.getByRole('button', { name: 'Close terminal' })
    fireEvent.click(close)
    expect(screen.getByRole('button', { name: /^Save/ })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull()
    expect(document.activeElement).toBe(close)
  })
})

describe('keeping focus', () => {
  it('focuses a module when it is added', () => {
    show(a, b)
    act(() => useWorkspaceStore.getState().showPanel('memory'))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Memory Search' }))
  })

  it('leaves focus in a new module\'s content when that content takes it, as a Terminal\'s draft does', () => {
    show(a, b)
    act(() => useWorkspaceStore.getState().showPanel('cost'))
    expect(document.activeElement).toBe(section(modules()[2].id).querySelector('textarea'))
  })

  it('focuses the nearest module left when the focused one goes', () => {
    const far: WorkspaceGridModule = { id: 'c', panelId: 'memory', x: 18, y: 0, w: 6, h: 11 }
    show(a, b, far)
    const remove = section('b').querySelector<HTMLButtonElement>('[aria-label="Remove module"]')!
    act(() => remove.focus())
    fireEvent.click(remove)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Tools' }))
  })

  it('focuses the nearest module left when the focused one is detached', () => {
    const far: WorkspaceGridModule = { id: 'c', panelId: 'memory', x: 18, y: 0, w: 6, h: 11 }
    show(a, b, far)
    const detach = section('c').querySelector<HTMLButtonElement>('[aria-label="Detach module"]')!
    act(() => detach.focus())
    fireEvent.click(detach)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Routing' }))
  })
})
