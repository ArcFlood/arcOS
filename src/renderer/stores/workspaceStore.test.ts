import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { drag, swap } from '../workspace/gridGeometry'
import type { WorkspaceGridModule } from '../workspace/types'

const storage = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => storage.get(key) ?? null,
  setItem: (key: string, value: string) => void storage.set(key, value),
})
vi.stubGlobal('window', { electron: { db: { conversations: { save: async () => {} } } } })

const { useWorkspaceStore } = await import('./workspaceStore')
const { useConversationStore } = await import('./conversationStore')

const store = useWorkspaceStore.getState
const initial = store()
const box = (id: string, panelId: WorkspaceGridModule['panelId'], x: number, y: number, w: number, h: number, more = {}): WorkspaceGridModule =>
  ({ id, panelId, x, y, w, h, ...more })
const page = (...modules: WorkspaceGridModule[]) => useWorkspaceStore.setState({ layout: { modules } })
const places = () => Object.fromEntries(store().layout.modules.map(({ id, x, y, w, h }) => [id, [x, y, w, h]]))

beforeEach(() => {
  storage.clear()
  useConversationStore.setState({ conversations: [] })
  // Pages, the active page and following would otherwise carry over from whichever test ran before.
  useWorkspaceStore.setState(initial, true)
  page()
  store().clearNotices()
})

it('unlinks a deleted chat when a saved layout opens, and keeps the others', () => {
  useConversationStore.setState({ conversations: [{ id: 'kept' }] as never })
  page(box('a', 'chat', 0, 0, 6, 21, { conversationId: 'kept' }), box('b', 'chat', 6, 0, 6, 21, { conversationId: 'deleted' }))
  const id = store().saveCurrentLayout('Saved')!
  store().activateSavedLayout(id)
  expect(store().layout.modules.map((module) => module.conversationId)).toEqual(['kept', null])
})

describe('opening saved pages', () => {
  it('opens an old page in the new grid with the same arrangement, and leaves the old data alone', () => {
    const old = JSON.stringify({
      layout: {
        rows: 2,
        columns: 4,
        modules: [
          { id: 'a', panelId: 'chat', title: 'Terminal 1', conversationId: 'c1', column: 1, row: 1, width: 2, height: 2 },
          { id: 'b', panelId: 'routing', column: 3, row: 1, width: 2, height: 1 },
          { id: 'c', panelId: 'tools', column: 3, row: 2, width: 2, height: 1 },
        ],
      },
    })
    storage.set('arcos-workspace-v2', old)
    store().hydrate()
    expect(places()).toEqual({ a: [0, 0, 12, 32], b: [12, 0, 12, 16], c: [12, 16, 12, 16] })
    expect(store().layout.modules[0]).toMatchObject({ title: 'Terminal 1', conversationId: 'c1' })
    expect(storage.get('arcos-workspace-v2')).toBe(old)
    expect(JSON.parse(storage.get('arcos-workspace-v3')!).pages[0].layout.modules).toHaveLength(3)
  })

  it('opens a page saved in the new grid as it was, without saving it again', () => {
    const saved = { version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules: [box('a', 'tools', 3, 40, 5, 7)] } }] }
    storage.set('arcos-workspace-v3', JSON.stringify(saved))
    const setItem = vi.spyOn(localStorage, 'setItem')
    store().hydrate()
    expect(places()).toEqual({ a: [3, 40, 5, 7] })
    expect(store().pages[0].label).toBe('Lab')
    expect(setItem).not.toHaveBeenCalled()
  })
})

describe('when nothing saved can be read', () => {
  const damaged = '{not json'
  const unreadable = () => {
    storage.set('arcos-workspace-v3', damaged)
    store().hydrate()
  }

  it('says why, and changes or saves nothing until the person picks Try again or Start empty', async () => {
    unreadable()
    expect(store().unreadable).toMatch(/JSON/)
    store().createTerminal()
    store().createPage('Lab')
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', version: 2, layout: { modules: [box('a', 'tools', 0, 0, 6, 11)] } } }) })
    expect(await store().importLayout(() => true)).toBe(false)
    expect(store().pages).toHaveLength(1)
    expect(store().layout.modules).toEqual([])
    expect(storage.get('arcos-workspace-v3')).toBe(damaged)
  })

  it('makes no Terminal chat while it cannot save the Terminal', () => {
    unreadable()
    store().createTerminal()
    store().showPanel('chat')
    expect(useConversationStore.getState().conversations).toEqual([])
  })

  it('leaves the recovery screen on Try again once the saved data is gone', () => {
    unreadable()
    storage.delete('arcos-workspace-v3')
    store().hydrate()
    expect(store().unreadable).toBeNull()
  })

  it('opens the data on Try again once it can be read', () => {
    unreadable()
    storage.set('arcos-workspace-v3', JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules: [box('a', 'tools', 3, 4, 6, 11)] } }] }))
    store().hydrate()
    expect(store().unreadable).toBeNull()
    expect(places()).toEqual({ a: [3, 4, 6, 11] })
  })

  it('keeps asking on Try again while it still cannot be read', () => {
    unreadable()
    store().hydrate()
    expect(store().unreadable).not.toBeNull()
    expect(storage.get('arcos-workspace-v3')).toBe(damaged)
  })

  it('replaces the data with one empty page on Start empty', () => {
    unreadable()
    store().startEmpty()
    expect(store().unreadable).toBeNull()
    const saved = JSON.parse(storage.get('arcos-workspace-v3')!)
    expect(saved.pages).toHaveLength(1)
    expect(saved.pages[0].layout.modules).toEqual([])
    expect(saved.savedLayouts).toEqual([])
  })
})

describe('adding a module', () => {
  it('puts a new module in the first gap that fits, at its starting size', () => {
    page(box('t', 'chat', 0, 0, 6, 21))
    store().showPanel('routing')
    expect(store().layout.modules[1]).toMatchObject({ panelId: 'routing', x: 6, y: 0, w: 6, h: 11 })
  })

  it('always finds a place for a new Terminal, below a full page, and asks for it to be shown', () => {
    page(box('full', 'tools', 0, 0, 24, 32))
    const id = store().createTerminal()
    expect(store().layout.modules.find((module) => module.id === id)).toMatchObject({ x: 0, y: 32, w: 6, h: 21 })
    expect(store().revealModuleId).toBe(id)
  })

  it('does not add a second copy of a module that is already on the page', () => {
    store().showPanel('routing')
    store().showPanel('routing')
    expect(store().layout.modules).toHaveLength(1)
  })

  it('allows several terminals and opens the new one on its own conversation', () => {
    store().createTerminal()
    store().createTerminal()
    const { modules } = store().layout
    expect(modules).toHaveLength(2)
    expect(modules[0].conversationId).not.toBe(modules[1].conversationId)
    expect(useConversationStore.getState().activeConversationId).toBe(modules[1].conversationId)
  })

  it('puts a module added on empty space there, moves a module in the way down, and one undo takes both back', () => {
    page(box('t', 'tools', 16, 4, 6, 11))
    store().showPanel('routing', { x: 22, y: 0 })
    const id = store().layout.modules[1].id
    expect(places()).toEqual({ t: [16, 11, 6, 11], [id]: [18, 0, 6, 11] })
    store().undo()
    expect(places()).toEqual({ t: [16, 4, 6, 11] })
  })

  it('ignores the space of a detached module', () => {
    page(box('away', 'tools', 0, 0, 24, 32, { detached: true }))
    store().showPanel('routing')
    expect(store().layout.modules[1]).toMatchObject({ x: 0, y: 0 })
  })
})

describe('arranging modules', () => {
  it('applies the grid maths: a module dragged onto another pushes it down by just enough', () => {
    page(box('a', 'tools', 0, 0, 6, 10), box('b', 'routing', 6, 0, 6, 10))
    store().arrangeModules(drag(store().layout.modules, 'a', 1, 0, 3, 0))
    expect(places()).toEqual({ a: [0, 0, 9, 10], b: [6, 10, 6, 10] })
  })

  it('swaps two modules, places and sizes', () => {
    page(box('a', 'tools', 0, 0, 6, 10), box('b', 'routing', 6, 0, 12, 20))
    store().arrangeModules(swap(store().layout.modules, 'a', 'b'))
    expect(places()).toEqual({ a: [6, 0, 12, 20], b: [0, 0, 6, 10] })
  })

  it('keeps everything else about a module, and saves the page', () => {
    page(box('a', 'chat', 0, 0, 6, 21, { title: 'Terminal 4', conversationId: 'c' }))
    store().arrangeModules([box('a', 'tools', 2, 3, 6, 21)])
    expect(store().layout.modules[0]).toMatchObject({ panelId: 'chat', title: 'Terminal 4', conversationId: 'c', x: 2, y: 3 })
    expect(JSON.parse(storage.get('arcos-workspace-v3')!).pages[0].layout.modules[0].x).toBe(2)
  })
})

describe('undo', () => {
  const a = box('a', 'tools', 0, 0, 6, 10)
  const b = box('b', 'routing', 6, 0, 6, 10)

  it('takes back a move, then the one before it, and saves the page', () => {
    page(a, b)
    store().arrangeModules(drag(store().layout.modules, 'a', 1, 0, 3, 0))
    store().arrangeModules(swap(store().layout.modules, 'a', 'b'))
    store().undo()
    expect(places()).toEqual({ a: [0, 0, 9, 10], b: [6, 10, 6, 10] })
    store().undo()
    expect(store().layout.modules).toEqual([a, b])
    expect(JSON.parse(storage.get('arcos-workspace-v3')!).pages[0].layout.modules).toEqual([a, b])
    store().undo()
    expect(store().layout.modules).toEqual([a, b])
  })

  it('takes back showing and hiding a module, but never adds or removes a Terminal', () => {
    page(a)
    store().showPanel('memory')
    store().createTerminal()
    store().hidePanel('tools')
    store().undo()
    expect(store().layout.modules.map((m) => m.panelId)).toEqual(['tools', 'memory', 'chat'])
    store().undo()
    expect(store().layout.modules.map((m) => m.panelId)).toEqual(['tools', 'chat'])
    const terminal = store().layout.modules[1].id
    store().removeModule(terminal)
    store().undo()
    expect(store().layout.modules.map((m) => m.panelId)).toEqual(['tools'])
  })

  it('never changes a title or chat', () => {
    page(box('t', 'chat', 0, 0, 6, 21, { title: 'Terminal 1', conversationId: 'c1' }))
    store().arrangeModules([box('t', 'chat', 6, 0, 6, 21)])
    store().renameModule('t', 'Notes')
    store().setModuleConversation('t', 'c2')
    store().undo()
    expect(store().layout.modules[0]).toEqual(box('t', 'chat', 0, 0, 6, 21, { title: 'Notes', conversationId: 'c2' }))
  })

  it('keeps steps per page', () => {
    page(a, b)
    store().arrangeModules(drag(store().layout.modules, 'a', 0, 0, 0, 20))
    const first = store().activePageId!
    store().createPage('Second')
    store().undo()
    expect(store().layout.modules.map((m) => m.id)).not.toContain('a')
    store().activatePage(first)
    store().undo()
    expect(store().layout.modules).toEqual([a, b])
  })

  it.each([
    ['reset', () => store().resetWorkspace()],
    ['opening a saved layout', () => store().activateSavedLayout(store().saveCurrentLayout('Saved')!)],
    ['importing', async () => {
      Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', version: 2, layout: { modules: [box('x', 'tools', 0, 0, 6, 11)] } } }) })
      await store().importLayout(() => true)
    }],
  ])('clears the page\'s undo steps on %s', async (_, replace) => {
    // A hide, not a move: undoing it would bring Routing back onto any page, so only a cleared step leaves it alone.
    page(a, b)
    store().hidePanel('routing')
    await replace()
    const replaced = store().layout
    store().undo()
    expect(store().layout).toEqual(replaced)
  })
})

describe('importing a layout file', () => {
  const importFile = async (version: number, layout: unknown) => {
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', layout, version } }) })
    expect(await store().importLayout(() => true)).toBe(true)
  }

  it('converts a version 1 file from the old grid', async () => {
    await importFile(1, { rows: 1, columns: 2, modules: [{ id: 'a', panelId: 'tools', column: 2, row: 1, width: 1, height: 1 }] })
    expect(Object.values(places())).toEqual([[12, 0, 12, 32]])
  })

  it('opens a version 2 file as it was', async () => {
    await importFile(2, { modules: [box('a', 'tools', 3, 4, 5, 6)] })
    expect(Object.values(places())).toEqual([[3, 4, 5, 6]])
    expect(store().savedLayouts.map((layout) => layout.label)).toContain('Mine')
  })

  it('names what it left out of a file', async () => {
    await importFile(2, { modules: [{ panelId: 'gone' }, box('a', 'tools', 3, 4, 5, 6)] })
    expect(store().notices.map((notice) => notice.text)).toContain('Layout file "Mine": left out a module of unknown type "gone".')
  })

  it('refuses a file that holds nothing, saying it is not a layout file', async () => {
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: null }) })
    expect(await store().importLayout(() => true)).toBe(false)
    expect(store().notices).toEqual([{ level: 'error', text: 'Layout "Imported Layout" could not be read: This is not an arcRelay layout file.' }])
  })

  it('gives imported modules new ids and new chats for Terminals, so nothing is shared with the page it came from', async () => {
    await importFile(2, { modules: [box('a', 'chat', 0, 0, 6, 21, { title: 'Terminal 2', conversationId: 'theirs' })] })
    const [module] = store().layout.modules
    expect(module.id).not.toBe('a')
    expect(module.conversationId).not.toBe('theirs')
    expect(useConversationStore.getState().conversations.map((chat) => chat.id)).toEqual([module.conversationId])
  })

  it('leaves no detached module behind, because every imported module arrives docked', async () => {
    page(box('away', 'tools', 0, 0, 6, 11, { detached: true }))
    await importFile(2, { modules: [box('a', 'routing', 0, 0, 6, 11, { detached: true })] })
    expect(store().layout.modules.some((module) => module.detached)).toBe(false)
  })

  it('asks before replacing the page, naming the layout, and changes nothing when cancelled', async () => {
    page(box('keep', 'tools', 0, 0, 6, 11))
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', layout: { modules: [box('a', 'chat', 0, 0, 6, 21)] }, version: 2 } }) })
    const asked: string[] = []
    const savedLayouts = store().savedLayouts
    expect(await store().importLayout((label) => (asked.push(label), false))).toBe(false)
    expect(asked).toEqual(['Mine'])
    expect(places()).toEqual({ keep: [0, 0, 6, 11] })
    expect(store().savedLayouts).toBe(savedLayouts)
    expect(useConversationStore.getState().conversations).toEqual([])
    expect(storage.size).toBe(0)
  })

  it('does not ask about a file it cannot read', async () => {
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 5, version: 2, layout: { modules: [] } } }) })
    let asked = false
    expect(await store().importLayout(() => (asked = true))).toBe(false)
    expect(asked).toBe(false)
    expect(store().notices).toEqual([{ level: 'error', text: 'Layout "Imported Layout" could not be read: The layout name is not text.' }])
  })

  it('keeps what another window saved between the file pick and the answer to the question', async () => {
    const theirs = { id: 'theirs', label: 'Theirs', createdAt: 1, layout: { modules: [] } }
    const workspace = (savedLayouts: unknown[]) =>
      JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts, pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules: [] } }] })
    storage.set('arcos-workspace-v3', workspace([]))
    store().hydrate()
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', version: 2, layout: { modules: [box('a', 'tools', 0, 0, 6, 11)] } } }) })
    expect(await store().importLayout(() => (storage.set('arcos-workspace-v3', workspace([theirs])), true))).toBe(true)
    expect(JSON.parse(storage.get('arcos-workspace-v3')!).savedLayouts.map((layout: { label: string }) => layout.label)).toEqual(['Theirs', 'Mine'])
  })

  it('refuses a file of any other version, with the reason', async () => {
    page(box('keep', 'tools', 0, 0, 6, 11))
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', layout: { modules: [] }, version: 3 } }) })
    expect(await store().importLayout(() => true)).toBe(false)
    expect(places()).toEqual({ keep: [0, 0, 6, 11] })
    expect(store().notices).toEqual([{ level: 'error', text: 'Layout "Mine" could not be read: Unknown layout file version 3.' }])
  })
})

describe('re-docking', () => {
  it('uses the old place when it is free', () => {
    page(box('a', 'tools', 4, 5, 6, 11, { detached: true }))
    store().redockPanel('a')
    expect(store().layout.modules[0]).toMatchObject({ x: 4, y: 5, detached: false })
  })

  it('uses the first gap when the old place is taken, and never moves another module', () => {
    page(box('a', 'tools', 0, 0, 6, 11, { detached: true }), box('b', 'routing', 0, 0, 24, 32))
    store().redockAllPanels()
    expect(places()).toEqual({ a: [0, 32, 6, 11], b: [0, 0, 24, 32] })
    expect(store().notices).toEqual([])
  })

  it('returns a module to the grid when its window is closed, and says so', () => {
    page(box('a', 'tools', 4, 5, 6, 11, { detached: true }))
    store().handleDetachedWindowClosed('a')
    expect(store().layout.modules[0]).toMatchObject({ x: 4, y: 5, detached: false })
    expect(store().notices).toEqual([{ level: 'info', text: 'Tools window closed and returned to the grid.' }])
  })

  it('re-docks all modules without stacking two on the same old place', () => {
    page(box('a', 'tools', 0, 0, 6, 11, { detached: true }), box('b', 'routing', 0, 0, 6, 11, { detached: true }))
    store().redockAllPanels()
    expect(places()).toEqual({ a: [0, 0, 6, 11], b: [6, 0, 6, 11] })
    expect(store().layout.modules.every((module) => !module.detached)).toBe(true)
  })
})

describe('detached windows', () => {
  afterEach(() => useWorkspaceStore.setState({ following: false }))

  it('reads the newest saved workspace before changing anything, so it never saves an old copy over it', () => {
    const newer = { version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules: [
      box('a', 'chat', 0, 0, 6, 21, { detached: true, conversationId: 'c1' }),
      box('b', 'routing', 6, 0, 6, 11),
    ] } }] }
    storage.set('arcos-workspace-v3', JSON.stringify(newer))
    useWorkspaceStore.setState({ following: true, activePageId: 'p', layout: { modules: [box('a', 'chat', 0, 0, 6, 21, { detached: true, conversationId: 'c1' })] } })
    store().setModuleConversation('a', 'c2')
    const saved = JSON.parse(storage.get('arcos-workspace-v3')!).pages[0].layout.modules
    expect(saved.map((module: WorkspaceGridModule) => [module.id, module.conversationId ?? null])).toEqual([['a', 'c2'], ['b', null]])
  })

  it('leaves the list of detached windows to the main window, which sends it from one place', () => {
    const sync = vi.fn()
    Object.assign(window.electron, { workspaceSyncDetachedPanels: sync })
    page(box('a', 'tools', 0, 0, 6, 11, { detached: true }))
    store().hydrate()
    store().createTerminal()
    store().redockPanel('a')
    store().removeModule('a')
    store().undo()
    store().createPage('Lab')
    store().resetWorkspace()
    expect(sync).not.toHaveBeenCalled()
  })
})

describe('the main window', () => {
  const workspace = (modules: WorkspaceGridModule[]) =>
    JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: 'Lab', createdAt: 1, layout: { modules } }] })
  const t = box('t', 'chat', 0, 0, 6, 21, { detached: true, conversationId: 'c1' })
  const b = box('b', 'routing', 6, 0, 6, 11)
  const saved = () => JSON.parse(storage.get('arcos-workspace-v3')!).pages[0].layout.modules as WorkspaceGridModule[]

  it('keeps notices already shown when another window\'s change is read again', () => {
    storage.set('arcos-workspace-v3', workspace([b]))
    store().hydrate()
    store().recordPanelFailure('tools')
    store().hydrate()
    expect(store().notices).toHaveLength(1)
  })

  it('adds a load notice once when the same damaged data is read again', () => {
    storage.set('arcos-workspace-v3', workspace([b, box('x', 'gone' as WorkspaceGridModule['panelId'], 0, 0, 6, 11)]))
    store().hydrate()
    store().recordPanelFailure('tools')
    store().hydrate()
    expect(store().notices.map((notice) => notice.level)).toEqual(['warning', 'error'])
  })

  it('reads a newer save from another window before changing anything, even before its storage event arrives', () => {
    storage.set('arcos-workspace-v3', workspace([t, b]))
    store().hydrate()
    // A detached Terminal picks another chat and saves; the main window has not heard yet.
    storage.set('arcos-workspace-v3', workspace([{ ...t, conversationId: 'c2' }, b]))
    expect(store().arrangeModules([{ ...b, x: 12 }])).toBe(true)
    expect(saved().map(({ id, x, conversationId }) => [id, x, conversationId ?? null])).toEqual([['t', 0, 'c2'], ['b', 12, null]])
    store().undo()
    expect(saved().map(({ id, x, conversationId }) => [id, x, conversationId ?? null])).toEqual([['t', 0, 'c2'], ['b', 6, null]])
  })

  it('drops a drop computed from places another window has since changed, as a layout change cancels a drag', () => {
    storage.set('arcos-workspace-v3', workspace([b]))
    store().hydrate()
    storage.set('arcos-workspace-v3', workspace([{ ...b, y: 30 }]))
    expect(store().arrangeModules([{ ...b, x: 12 }])).toBe(false)
    expect(saved()).toEqual([{ ...b, y: 30 }])
  })

  it('reads storage only once per change when nothing else wrote', () => {
    storage.set('arcos-workspace-v3', workspace([b]))
    store().hydrate()
    const getItem = vi.spyOn(localStorage, 'getItem')
    store().arrangeModules([{ ...b, x: 12 }])
    store().arrangeModules([{ ...b, x: 18 }])
    expect(getItem).toHaveBeenCalledTimes(2)
    getItem.mockRestore()
  })
})

describe('names typed in the app', () => {
  it('are trimmed and cut to 120 characters, as names read from a file are', () => {
    const long = `  ${'n'.repeat(130)}  `
    const cut = 'n'.repeat(120)
    page(box('a', 'tools', 0, 0, 6, 11))
    store().renameModule('a', long)
    store().renamePage(store().activePageId!, long)
    const saved = store().saveCurrentLayout(long)!
    expect([store().layout.modules[0].title, store().pages.find((p) => p.id === store().activePageId)!.label, store().savedLayouts.find((l) => l.id === saved)!.label])
      .toEqual([cut, cut, cut])
    store().renameSavedLayout(saved, `${long}x`)
    expect(store().savedLayouts.find((l) => l.id === saved)!.label).toBe(cut)
  })
})

describe('notices', () => {
  it('treats a created page as information', () => {
    store().createPage('Lab')
    expect(store().notices).toEqual([{ level: 'info', text: 'Created workspace page "Lab".' }])
  })

  it('treats a refused action as a warning and a crashed panel as an error', () => {
    useWorkspaceStore.setState({ pages: [store().pages[0]] })
    store().deletePage(store().pages[0].id)
    store().recordPanelFailure('routing')
    expect(store().notices.map((notice) => notice.level)).toEqual(['warning', 'error'])
  })

  it('shows a repeated notice once, as the newest', () => {
    store().recordPanelFailure('routing')
    store().recordPanelFailure('tools')
    store().recordPanelFailure('routing')
    expect(store().notices).toHaveLength(2)
    expect(store().notices[1].text).toMatch(/^Routing/)
  })

  it('leaves nothing behind when cleared', () => {
    store().recordPanelFailure('routing')
    store().clearNotices()
    expect(store().notices).toEqual([])
  })

  it('names what was left out or moved as warnings, once each', () => {
    const modules = [{ panelId: 'gone' }, { panelId: 'tools', column: 9, row: 9, width: 1, height: 1 }]
    storage.set('arcos-workspace-v2', JSON.stringify({ pages: [{ id: 'a', label: 'Same', layout: { modules } }, { id: 'b', label: 'Same', layout: { modules } }] }))
    store().hydrate()
    expect(store().notices.map((notice) => notice.text)).toEqual([
      'Page "Same": left out a module of unknown type "gone".',
      'Page "Same": moved a damaged Tools module to a free place.',
    ])
    expect(store().notices.every((notice) => notice.level === 'warning')).toBe(true)
  })

  it('exports the page as a version 2 file', async () => {
    const layoutExport = vi.fn(async () => ({ success: true }))
    Object.assign(window.electron, { layoutExport })
    page(box('a', 'tools', 3, 4, 5, 6))
    expect(await store().exportCurrentLayout('Mine')).toBe(true)
    expect(layoutExport).toHaveBeenCalledWith(expect.objectContaining({ label: 'Mine', version: 2, layout: { modules: [box('a', 'tools', 3, 4, 5, 6)] } }))
  })

  it('treats a failed layout export as an error', async () => {
    Object.assign(window.electron, { layoutExport: async () => ({ success: false, error: 'Disk full' }) })
    expect(await store().exportCurrentLayout('Mine')).toBe(false)
    expect(store().notices).toEqual([{ level: 'error', text: 'Disk full' }])
  })
})
