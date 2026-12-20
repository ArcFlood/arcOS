import { beforeEach, describe, expect, it, vi } from 'vitest'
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
const box = (id: string, panelId: WorkspaceGridModule['panelId'], x: number, y: number, w: number, h: number, more = {}): WorkspaceGridModule =>
  ({ id, panelId, x, y, w, h, ...more })
const page = (...modules: WorkspaceGridModule[]) => useWorkspaceStore.setState({ layout: { modules } })
const places = () => Object.fromEntries(store().layout.modules.map(({ id, x, y, w, h }) => [id, [x, y, w, h]]))

beforeEach(() => {
  storage.clear()
  useConversationStore.setState({ conversations: [] })
  page()
  store().clearNotices()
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

describe('importing a layout file', () => {
  const importFile = async (version: number, layout: unknown) => {
    Object.assign(window.electron, { layoutImport: async () => ({ success: true, payload: { label: 'Mine', layout, version } }) })
    expect(await store().importLayout()).toBe(true)
  }

  it('converts a version 1 file from the old grid', async () => {
    await importFile(1, { rows: 1, columns: 2, modules: [{ id: 'a', panelId: 'tools', column: 2, row: 1, width: 1, height: 1 }] })
    expect(places()).toEqual({ a: [12, 0, 12, 32] })
  })

  it('opens a version 2 file as it was', async () => {
    await importFile(2, { modules: [box('a', 'tools', 3, 4, 5, 6)] })
    expect(places()).toEqual({ a: [3, 4, 5, 6] })
    expect(store().savedLayouts.map((layout) => layout.label)).toContain('Mine')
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

  it('treats an unreadable saved workspace as an error, and saves nothing', () => {
    storage.set('arcos-workspace-v3', '{not json')
    store().hydrate()
    expect(store().notices.map((notice) => notice.level)).toEqual(['error'])
    expect(storage.get('arcos-workspace-v3')).toBe('{not json')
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
