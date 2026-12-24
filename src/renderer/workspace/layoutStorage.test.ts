import { describe, expect, it } from 'vitest'
import { COLUMNS, MIN_H, MIN_W, fits, type Box } from './gridGeometry'
import { loadWorkspace, readLayoutFile, saveWorkspace, startSize, type DockModule, type LoadResult } from './layoutStorage'

const OLD_KEY = 'arcos-workspace-v2'
const NEW_KEY = 'arcos-workspace-v3'

/** A fake localStorage that records every write and removal. */
function fakeStorage(entries: Record<string, string>) {
  const data = { ...entries }
  const writes: string[] = []
  return {
    data,
    writes,
    getItem: (key: string) => data[key] ?? null,
    setItem: (key: string, value: string) => {
      writes.push(key)
      data[key] = value
    },
    removeItem: (key: string) => {
      writes.push(`remove ${key}`)
      delete data[key]
    },
  }
}

type OldModule = { id: string; panelId: string; column: number; row: number; width: number; height: number; [k: string]: unknown }

const oldModule = (id: string, column: number, row: number, width: number, height: number, panelId = 'chat'): OldModule =>
  ({ id, panelId, column, row, width, height })

const oldState = (pages: unknown[], extra: Record<string, unknown> = {}) =>
  ({ activeLayoutId: null, layout: { rows: 3, columns: 4, modules: [] }, savedLayouts: [], pages, activePageId: null, ...extra })

const oldPage = (id: string, rows: number, columns: number, modules: unknown[], label = id) =>
  ({ id, label, createdAt: 1, layout: { rows, columns, modules } })

function load(state: unknown): LoadResult {
  return loadWorkspace(fakeStorage({ [OLD_KEY]: typeof state === 'string' ? state : JSON.stringify(state) }))
}

function loaded(state: unknown) {
  const result = load(state)
  if (result.status !== 'ok') throw new Error(`expected ok, got ${result.status}`)
  return result
}

const docked = (modules: DockModule[]) => modules.filter((m) => !m.detached)

function expectSound(modules: DockModule[]) {
  for (const m of modules) {
    expect(m.x).toBeGreaterThanOrEqual(0)
    expect(m.y).toBeGreaterThanOrEqual(0)
    expect(m.x + m.w).toBeLessThanOrEqual(COLUMNS)
    expect(m.w).toBeGreaterThanOrEqual(MIN_W)
    expect(m.h).toBeGreaterThanOrEqual(MIN_H)
  }
  const boxes: Box[] = docked(modules)
  for (const b of boxes) expect(fits(boxes, b)).toBe(true)
}

// Small seeded random generator (mulberry32), so failures repeat.
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Random non-overlapping modules on an old columns × rows grid, with gaps. */
function randomOldLayout(next: () => number, columns: number, rows: number): OldModule[] {
  const taken = new Set<string>()
  const modules: OldModule[] = []
  for (let attempt = 0; attempt < 20; attempt++) {
    const column = 1 + Math.floor(next() * columns)
    const row = 1 + Math.floor(next() * rows)
    const width = 1 + Math.floor(next() * (columns - column + 1))
    const height = 1 + Math.floor(next() * (rows - row + 1))
    const cells: string[] = []
    for (let c = column; c < column + width; c++) for (let r = row; r < row + height; r++) cells.push(`${c},${r}`)
    if (cells.some((cell) => taken.has(cell))) continue
    cells.forEach((cell) => taken.add(cell))
    modules.push(oldModule(`m${modules.length}`, column, row, width, height))
  }
  return modules
}

/** Old modules keep their order and touching neighbours still touch, on both axes. */
function expectSameArrangement(old: OldModule[], converted: DockModule[]) {
  const byId = new Map(converted.map((m) => [m.id, m]))
  for (const a of old) {
    for (const b of old) {
      const na = byId.get(a.id)!
      const nb = byId.get(b.id)!
      if (a.column + a.width === b.column) expect(na.x + na.w).toBe(nb.x)
      if (a.column + a.width < b.column) expect(na.x + na.w).toBeLessThan(nb.x)
      if (a.row + a.height === b.row) expect(na.y + na.h).toBe(nb.y)
      if (a.row + a.height < b.row) expect(na.y + na.h).toBeLessThan(nb.y)
    }
  }
}

describe('converting an old layout to the new grid', () => {
  it('converts edges with the spec formula', () => {
    const result = loaded(oldState([oldPage('p', 3, 4, [oldModule('a', 2, 1, 2, 1)])]))
    // 4 columns: left = round(1 × 24 / 4) = 6, right = round(3 × 24 / 4) = 18. 3 rows over 32: bottom = round(32 / 3) = 11.
    expect(result.workspace.pages[0].layout.modules).toEqual([{ id: 'a', panelId: 'chat', x: 6, y: 0, w: 12, h: 11 }])
    expect(result.converted).toBe(true)
    expect(result.skipped).toEqual([])
    expect(result.repaired).toEqual([])
  })

  it('uses 5 rows per old row once the old grid has more than 6 rows', () => {
    const result = loaded(oldState([oldPage('p', 8, 1, [oldModule('a', 1, 8, 1, 1)])]))
    expect(result.workspace.pages[0].layout.modules[0]).toMatchObject({ x: 0, y: 35, w: 24, h: 5 })
  })

  it('fills the whole new grid from every full old grid, 1 × 1 to 8 × 8', () => {
    for (let columns = 1; columns <= 8; columns++) {
      for (let rows = 1; rows <= 8; rows++) {
        const old: OldModule[] = []
        for (let c = 1; c <= columns; c++) for (let r = 1; r <= rows; r++) old.push(oldModule(`${c}-${r}`, c, r, 1, 1))
        const modules = loaded(oldState([oldPage('p', rows, columns, old)])).workspace.pages[0].layout.modules
        expect(modules).toHaveLength(old.length)
        expectSound(modules)
        const area = modules.reduce((sum, m) => sum + m.w * m.h, 0)
        expect(area).toBe(COLUMNS * Math.max(32, 5 * rows))
        expectSameArrangement(old, modules)
      }
    }
  })

  it('keeps every module and its arrangement for random old layouts with gaps on every grid size', () => {
    const next = random(20261220)
    for (let columns = 1; columns <= 8; columns++) {
      for (let rows = 1; rows <= 8; rows++) {
        for (let run = 0; run < 25; run++) {
          const old = randomOldLayout(next, columns, rows)
          const result = loaded(oldState([oldPage('p', rows, columns, old)]))
          const modules = result.workspace.pages[0].layout.modules
          expect(modules.map((m) => m.id)).toEqual(old.map((m) => m.id))
          expectSound(modules)
          expectSameArrangement(old, modules)
          expect(result.repaired).toEqual([])
        }
      }
    }
  })

  it('keeps ids, chats, titles, page names, detached state and the active page', () => {
    const state = oldState(
      [
        oldPage('p1', 3, 4, [{ ...oldModule('t1', 1, 1, 1, 2), title: 'Build', conversationId: 'c1' }], 'Main'),
        oldPage('p2', 3, 4, [{ ...oldModule('mem', 2, 1, 1, 1, 'memory'), detached: true }], 'Second'),
      ],
      { activePageId: 'p2' },
    )
    const { workspace } = loaded(state)
    expect(workspace.version).toBe(3)
    expect(workspace.activePageId).toBe('p2')
    expect(workspace.pages.map((p) => [p.id, p.label, p.createdAt])).toEqual([['p1', 'Main', 1], ['p2', 'Second', 1]])
    expect(workspace.pages[0].layout.modules[0]).toMatchObject({ id: 't1', title: 'Build', conversationId: 'c1' })
    expect(workspace.pages[1].layout.modules[0]).toMatchObject({ id: 'mem', panelId: 'memory', detached: true, x: 6, w: 6 })
  })

  it('converts saved layouts and keeps the active one', () => {
    const state = oldState([oldPage('p', 3, 4, [])], {
      savedLayouts: [oldPage('s1', 2, 2, [oldModule('a', 2, 2, 1, 1)], 'Focus')],
      activeLayoutId: 's1',
    })
    const { workspace } = loaded(state)
    expect(workspace.activeLayoutId).toBe('s1')
    expect(workspace.savedLayouts[0]).toMatchObject({ id: 's1', label: 'Focus' })
    expect(workspace.savedLayouts[0].layout.modules[0]).toMatchObject({ x: 12, y: 16, w: 12, h: 16 })
  })

  it('builds one page from the old single layout when there are no pages', () => {
    const state = { activeLayoutId: null, layout: { rows: 2, columns: 2, modules: [oldModule('a', 1, 1, 2, 2)] }, savedLayouts: [] }
    const { workspace } = loaded(state)
    expect(workspace.pages).toHaveLength(1)
    expect(workspace.pages[0].label).toBe('Page 1')
    expect(workspace.activePageId).toBe(workspace.pages[0].id)
    expect(workspace.pages[0].layout.modules[0]).toMatchObject({ x: 0, y: 0, w: 24, h: 32 })
  })

  it('changes nothing when the converted result is saved and read again', () => {
    const next = random(7)
    for (let run = 0; run < 50; run++) {
      const columns = 1 + Math.floor(next() * 8)
      const rows = 1 + Math.floor(next() * 8)
      const damaged = [oldModule('bad', 0, 0, 0, 0, 'memory'), oldModule('dup', 1, 1, 1, 1, 'nope')]
      const first = loaded(oldState([oldPage('p', rows, columns, [...randomOldLayout(next, columns, rows), ...damaged])]))
      const storage = fakeStorage({})
      saveWorkspace(storage, first.workspace)
      const second = loadWorkspace(storage)
      expect(second).toEqual({ status: 'ok', workspace: first.workspace, converted: false, skipped: [], repaired: [] })
    }
  })
})

describe('the old data', () => {
  it('is never written to or removed by reading, converting or saving', () => {
    const old = JSON.stringify(oldState([oldPage('p', 3, 4, [oldModule('a', 1, 1, 1, 1)])]))
    const storage = fakeStorage({ [OLD_KEY]: old })
    const result = loadWorkspace(storage)
    if (result.status !== 'ok') throw new Error('expected ok')
    saveWorkspace(storage, result.workspace)
    expect(storage.data[OLD_KEY]).toBe(old)
    expect(storage.writes).toEqual([NEW_KEY])
  })

  it('is ignored once new data exists', () => {
    const storage = fakeStorage({ [OLD_KEY]: 'not json' })
    const result = loaded(oldState([oldPage('p', 3, 4, [])]))
    saveWorkspace(storage, result.workspace)
    expect(loadWorkspace(storage)).toMatchObject({ status: 'ok', converted: false })
  })
})

describe('nothing saved or nothing readable', () => {
  it('reports empty when neither key exists', () => {
    expect(loadWorkspace(fakeStorage({}))).toEqual({ status: 'empty' })
  })

  it('reports unreadable for bad JSON or data that is not an object', () => {
    for (const raw of ['{oops', 'null', '42', '"text"', '[]']) {
      expect(load(raw).status).toBe('unreadable')
      expect(loadWorkspace(fakeStorage({ [NEW_KEY]: raw })).status).toBe('unreadable')
    }
  })

  it('reports unreadable new data with an unknown version', () => {
    expect(loadWorkspace(fakeStorage({ [NEW_KEY]: JSON.stringify({ version: 4, pages: [] }) })).status).toBe('unreadable')
  })

  it('reports unreadable when reading storage throws', () => {
    const storage = { getItem: () => { throw new Error('denied') } }
    expect(loadWorkspace(storage).status).toBe('unreadable')
  })
})

describe('damaged entries never affect the rest', () => {
  const good = oldModule('good', 1, 1, 1, 1)

  it('gives a module with missing, wrong-typed or out-of-range numbers its starting size in the first gap', () => {
    const damaged = [
      { id: 'missing', panelId: 'memory' },
      { ...oldModule('text', 1, 1, 1, 1, 'cost'), column: '2' },
      oldModule('fraction', 1.5, 1, 1, 1, 'tools'),
      oldModule('outside', 4, 1, 2, 1, 'history'),
      oldModule('zero', 2, 1, 0, 1, 'hooks'),
      { ...oldModule('nan', 2, 1, 1, 1, 'routing'), row: null },
    ]
    const result = loaded(oldState([oldPage('p', 3, 4, [good, ...damaged], 'Main')]))
    const modules = result.workspace.pages[0].layout.modules
    expect(modules.map((m) => m.id)).toEqual(['good', 'missing', 'text', 'fraction', 'outside', 'zero', 'nan'])
    expect(modules[0]).toMatchObject({ x: 0, y: 0, w: 6, h: 11 })
    for (const m of modules.slice(1)) expect([m.w, m.h]).toEqual([6, 11])
    expectSound(modules)
    expect(result.repaired).toHaveLength(6)
    expect(result.repaired[0]).toBe('Page "Main": moved a damaged Memory Search module to a free place.')
    expect(result.skipped).toEqual([])
  })

  it('moves the second of two overlapping modules and leaves the first where it was', () => {
    const result = loaded(oldState([oldPage('p', 3, 4, [good, oldModule('over', 1, 1, 2, 2, 'memory')])]))
    const [first, second] = result.workspace.pages[0].layout.modules
    expect(first).toMatchObject({ id: 'good', x: 0, y: 0, w: 6, h: 11 })
    expect(second).toMatchObject({ id: 'over', w: 6, h: 11 })
    expectSound(result.workspace.pages[0].layout.modules)
    expect(result.repaired).toHaveLength(1)
  })

  it('places a damaged module only after every sound module has its place', () => {
    const result = loaded(oldState([oldPage('p', 1, 4, [{ id: 'bad', panelId: 'memory' }, oldModule('a', 1, 1, 1, 1)])]))
    const modules = result.workspace.pages[0].layout.modules
    expect(modules.map((m) => m.id)).toEqual(['bad', 'a'])
    expect(modules[1]).toMatchObject({ x: 0, y: 0 })
    expect(modules[0]).toMatchObject({ x: 6, y: 0 })
  })

  it('leaves out unknown types and second copies of once-only modules, and names them', () => {
    const modules = [good, oldModule('x', 2, 1, 1, 1, 'weather'), oldModule('m1', 3, 1, 1, 1, 'memory'), oldModule('m2', 4, 1, 1, 1, 'memory'), null, 'text']
    const result = loaded(oldState([oldPage('p', 3, 4, modules, 'Main')]))
    expect(result.workspace.pages[0].layout.modules.map((m) => m.id)).toEqual(['good', 'm1'])
    expect(result.skipped).toEqual([
      'Page "Main": left out a module of unknown type "weather".',
      'Page "Main": left out a second Memory Search module.',
      'Page "Main": left out an unreadable module.',
      'Page "Main": left out an unreadable module.',
    ])
  })

  it('keeps every Terminal, giving a repeated or missing id a new one', () => {
    const modules = [good, oldModule('good', 2, 1, 1, 1), { ...oldModule('', 3, 1, 1, 1), id: 7 }]
    const result = loaded(oldState([oldPage('p', 3, 4, modules)]))
    const ids = result.workspace.pages[0].layout.modules.map((m) => m.id)
    expect(ids).toHaveLength(3)
    expect(new Set(ids).size).toBe(3)
    expect(ids[0]).toBe('good')
  })

  it('drops wrong-typed optional fields and keeps the module', () => {
    const module = { ...good, title: 5, conversationId: {}, detached: 'yes' }
    const result = loaded(oldState([oldPage('p', 3, 4, [module])]))
    expect(result.workspace.pages[0].layout.modules).toEqual([{ id: 'good', panelId: 'chat', x: 0, y: 0, w: 6, h: 11 }])
  })

  it('keeps a page whose layout cannot be read, empty, and names it; other pages are untouched', () => {
    const pages = [
      { id: 'broken', label: 'Broken', createdAt: 1, layout: { rows: 3, columns: 4, modules: 'nope' } },
      oldPage('ok', 3, 4, [good], 'Fine'),
    ]
    const result = loaded(oldState(pages))
    expect(result.workspace.pages.map((p) => [p.id, p.layout.modules.length])).toEqual([['broken', 0], ['ok', 1]])
    expect(result.skipped).toEqual(['Page "Broken": its modules could not be read.'])
  })

  it('leaves out a page or saved layout that is not an object, and names it', () => {
    const result = loaded(oldState([42, oldPage('ok', 3, 4, [good])], { savedLayouts: [null, oldPage('s', 3, 4, [])] }))
    expect(result.workspace.pages.map((p) => p.id)).toEqual(['ok'])
    expect(result.workspace.savedLayouts.map((p) => p.id)).toEqual(['s'])
    expect(result.skipped).toEqual(['Page 1 could not be read.', 'Saved layout 1 could not be read.'])
  })

  it('repairs missing page fields, repeated page ids and a bad grid size', () => {
    const pages = [
      { layout: { modules: [good] } },
      { id: 'same', label: '  ', layout: { rows: 'x', columns: 99, modules: [] } },
      { id: 'same', label: 'B', createdAt: 'then', layout: { rows: 3, columns: 4, modules: [] } },
    ]
    const result = loaded(oldState(pages, { activePageId: 'gone', activeLayoutId: 'gone' }))
    const ws = result.workspace
    expect(ws.pages.map((p) => p.label)).toEqual(['Page 1', 'Page 2', 'B'])
    expect(new Set(ws.pages.map((p) => p.id)).size).toBe(3)
    expect(ws.pages.every((p) => typeof p.id === 'string' && p.id.length > 0)).toBe(true)
    expect(ws.pages[2].createdAt).toBe(0)
    expect(ws.activePageId).toBe(ws.pages[0].id)
    expect(ws.activeLayoutId).toBeNull()
    // A missing grid size falls back to the old default of 4 columns × 3 rows.
    expect(ws.pages[0].layout.modules[0]).toMatchObject({ x: 0, y: 0, w: 6, h: 11 })
  })
})

describe('review fixes for the old data', () => {
  const good = oldModule('good', 1, 1, 1, 1)

  it('repairs a module that reaches below the old grid', () => {
    const result = loaded(oldState([oldPage('p', 3, 4, [good, oldModule('low', 2, 3, 1, 2, 'memory')])]))
    expect(result.workspace.pages[0].layout.modules[1]).toMatchObject({ id: 'low', x: 6, y: 0, w: 6, h: 11 })
    expect(result.repaired).toHaveLength(1)
  })

  it('clamps a grid of 99 columns to 8, so a one-column module keeps a real width', () => {
    const result = loaded(oldState([oldPage('p', 3, 99, [oldModule('a', 1, 1, 1, 1)])]))
    expect(result.workspace.pages[0].layout.modules[0]).toMatchObject({ x: 0, w: 3 })
    expect(result.repaired).toEqual([])
  })

  it('lets a detached module take no space, so a docked one in the same place keeps it', () => {
    const mem = { ...oldModule('mem', 1, 1, 1, 1, 'memory'), detached: true }
    const t = oldModule('t', 1, 1, 1, 1)
    for (const modules of [[mem, t], [t, mem]]) {
      const result = loaded(oldState([oldPage('p', 3, 4, modules)]))
      expect(result.workspace.pages[0].layout.modules.map((m) => [m.x, m.y])).toEqual([[0, 0], [0, 0]])
      expect(result.repaired).toEqual([])
    }
  })

  it('lets a repaired detached module take no space either', () => {
    const modules = [{ id: 'mem', panelId: 'memory', detached: true }, { id: 'cost', panelId: 'cost' }]
    const result = loaded(oldState([oldPage('p', 3, 4, modules)]))
    expect(result.workspace.pages[0].layout.modules.map((m) => [m.id, m.x, m.y])).toEqual([['mem', 0, 0], ['cost', 0, 0]])
  })

  it('repairs a detached module with numbers outside the old grid or below one', () => {
    for (const bad of [oldModule('d', 4, 1, 2, 1, 'memory'), oldModule('d', 0, 1, 1, 1, 'memory'), oldModule('d', 1, 3, 1, 2, 'memory')]) {
      const result = loaded(oldState([oldPage('p', 3, 4, [{ ...bad, detached: true }])]))
      expect(result.workspace.pages[0].layout.modules[0]).toMatchObject({ x: 0, y: 0, w: 6, h: 11, detached: true })
      expect(result.repaired).toHaveLength(1)
    }
  })

  it('keeps the copy of a once-only module that has a real place over an earlier damaged copy', () => {
    const result = loaded(oldState([oldPage('p', 3, 4, [oldModule('m1', 9, 1, 1, 1, 'memory'), oldModule('m2', 1, 1, 1, 1, 'memory')], 'Main')]))
    expect(result.workspace.pages[0].layout.modules).toEqual([{ id: 'm2', panelId: 'memory', x: 0, y: 0, w: 6, h: 11 }])
    expect(result.skipped).toEqual(['Page "Main": left out a second Memory Search module.'])
    expect(result.repaired).toEqual([])
  })

  it('names a list of pages or saved layouts that is not a list', () => {
    const result = loaded(oldState([oldPage('p', 3, 4, [good])], { savedLayouts: 'x' }))
    expect(result.workspace.savedLayouts).toEqual([])
    expect(result.skipped).toEqual(['The saved layouts could not be read.'])
  })

  it('reports unreadable when no page or saved layout can be read', () => {
    for (const state of [{ pages: [1, 2] }, {}, { pages: 'x', savedLayouts: 'x' }]) expect(load(state).status).toBe('unreadable')
  })
})

describe('checking new data', () => {
  const page = (modules: unknown[]) => ({ id: 'p', label: 'Main', createdAt: 1, layout: { modules } })
  const newState = (modules: unknown[]) =>
    JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, pages: [page(modules)], savedLayouts: [] })

  it('reads sound new data unchanged', () => {
    const modules = [{ id: 'a', panelId: 'chat', x: 0, y: 0, w: 3, h: 5 }, { id: 'b', panelId: 'hestia', x: 3, y: 40, w: 21, h: 9 }]
    const result = loadWorkspace(fakeStorage({ [NEW_KEY]: newState(modules) }))
    expect(result).toMatchObject({ status: 'ok', converted: false, skipped: [], repaired: [] })
    if (result.status === 'ok') expect(result.workspace.pages[0].layout.modules).toEqual(modules)
  })

  it('repairs a module below minimum size, past the side or overlapping, and keeps the rest', () => {
    const modules = [
      { id: 'a', panelId: 'chat', x: 0, y: 0, w: 6, h: 21 },
      { id: 'small', panelId: 'memory', x: 6, y: 0, w: 2, h: 5 },
      { id: 'wide', panelId: 'cost', x: 20, y: 0, w: 6, h: 11 },
      { id: 'over', panelId: 'tools', x: 3, y: 3, w: 6, h: 11 },
    ]
    const result = loadWorkspace(fakeStorage({ [NEW_KEY]: newState(modules) }))
    if (result.status !== 'ok') throw new Error('expected ok')
    const got = result.workspace.pages[0].layout.modules
    expect(got[0]).toEqual(modules[0])
    expectSound(got)
    expect(result.repaired).toHaveLength(3)
  })
})

describe('review fixes for new data', () => {
  const store = (root: unknown) => fakeStorage({ [NEW_KEY]: JSON.stringify(root) })
  const v3 = (modules: unknown[]) => ({ version: 3, pages: [{ id: 'p', layout: { modules } }] })

  it('repairs a module with huge numbers quickly instead of freezing', () => {
    const modules = [{ id: 'a', panelId: 'chat', x: 0, y: 0, w: 24, h: 1e300 }, { id: 'c', panelId: 'cost', x: 0, y: 1e300, w: 6, h: 11 }, { id: 'b', panelId: 'memory' }]
    // Without the row limit the huge modules count as sound and the gap search for 'b' never ends, which no timeout
    // can stop. So check the huge ones first, without 'b', where a missing limit fails at once instead of hanging.
    const huge = loadWorkspace(store(v3(modules.slice(0, 2))))
    if (huge.status !== 'ok') throw new Error('expected ok')
    for (const m of huge.workspace.pages[0].layout.modules) expect(m.y + m.h).toBeLessThanOrEqual(10_000)
    const started = Date.now()
    const result = loadWorkspace(store(v3(modules)))
    expect(Date.now() - started).toBeLessThan(500)
    if (result.status !== 'ok') throw new Error('expected ok')
    const got = result.workspace.pages[0].layout.modules
    expectSound(got)
    for (const m of got) expect(m.y + m.h).toBeLessThanOrEqual(10_000)
    expect(result.repaired).toHaveLength(3)
  })

  it('keeps a module that ends exactly on the last allowed row', () => {
    const modules = [{ id: 'a', panelId: 'chat', x: 0, y: 9_995, w: 6, h: 5 }]
    const result = loadWorkspace(store(v3(modules)))
    expect(result).toMatchObject({ status: 'ok', repaired: [] })
  })

  it('repairs a detached module that is past the side or above the top', () => {
    for (const place of [{ x: 20, y: 0, w: 6, h: 11 }, { x: 0, y: -1, w: 6, h: 11 }]) {
      const result = loadWorkspace(store(v3([{ id: 'd', panelId: 'memory', detached: true, ...place }])))
      if (result.status !== 'ok') throw new Error('expected ok')
      expect(result.workspace.pages[0].layout.modules[0]).toMatchObject({ x: 0, y: 0, w: 6, h: 11, detached: true })
    }
  })

  it('names unreadable lists and reports unreadable when nothing can be read', () => {
    const named = loadWorkspace(store({ version: 3, pages: 'x', savedLayouts: [{ id: 's', layout: { modules: [] } }] }))
    expect(named).toMatchObject({ status: 'ok', skipped: ['The pages could not be read.'] })
    expect(loadWorkspace(store({ version: 3, pages: 'x', savedLayouts: {} })).status).toBe('unreadable')
  })
})

describe('starting sizes', () => {
  it('match the spec: Terminal 6 × 21, Hestia 12 × 21, others 6 × 11', () => {
    expect(startSize('chat')).toEqual({ w: 6, h: 21 })
    expect(startSize('hestia')).toEqual({ w: 12, h: 21 })
    expect(startSize('memory')).toEqual({ w: 6, h: 11 })
  })
})

describe('layout files', () => {
  it('refuses a file of an unknown version or without a list of modules, with the reason', () => {
    expect(readLayoutFile({ label: 'Mine', version: 3, layout: { modules: [] } })).toEqual({ status: 'unreadable', label: 'Mine', reason: 'Unknown layout file version 3.' })
    expect(readLayoutFile({ label: 'Mine', version: undefined, layout: undefined })).toEqual({ status: 'unreadable', label: 'Imported Layout', reason: 'This is not an arcRelay layout file.' })
    expect(readLayoutFile({ label: 'Mine', version: 2, layout: 'x' })).toEqual({ status: 'unreadable', label: 'Mine', reason: 'The file holds no list of modules.' })
  })
})

describe('checking a layout file field by field', () => {
  const file = (more: Record<string, unknown>) => ({ label: 'Mine', version: 2, product: 'arcRelay', layout: { modules: [] }, ...more })

  it('refuses anything that is not an arcRelay layout file, with the reason', () => {
    for (const bad of [null, 'x', 7, [], file({ product: 'Other' })]) {
      expect(readLayoutFile(bad)).toEqual({ status: 'unreadable', label: 'Imported Layout', reason: 'This is not an arcRelay layout file.' })
    }
  })

  it.each(['arcRelay', 'ARCOS'])('opens a file saved by %s, the name now or before the rename', (product) => {
    expect(readLayoutFile(file({ product })).status).toBe('ok')
  })

  it('refuses a layout name that is not text, with the reason', () => {
    expect(readLayoutFile(file({ label: 5 }))).toEqual({ status: 'unreadable', label: 'Imported Layout', reason: 'The layout name is not text.' })
  })

  it('names the layout by its trimmed name, or Imported Layout when it has none', () => {
    expect(readLayoutFile(file({ label: '  Lab  ' }))).toMatchObject({ status: 'ok', label: 'Lab' })
    expect(readLayoutFile(file({ label: '   ' }))).toMatchObject({ status: 'ok', label: 'Imported Layout' })
    expect(readLayoutFile(file({ label: undefined }))).toMatchObject({ status: 'ok', label: 'Imported Layout' })
  })

  it('docks every module and takes no chat from the file, so a detached one finds a free place', () => {
    const modules = [
      { id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 },
      { id: 'b', panelId: 'chat', x: 0, y: 0, w: 6, h: 21, detached: true, conversationId: 'theirs', title: 'Terminal 2' },
    ]
    const result = readLayoutFile(file({ layout: { modules } }))
    if (result.status !== 'ok') throw new Error('expected ok')
    expectSound(result.layout.modules)
    expect(result.layout.modules[1]).toEqual({ id: 'b', panelId: 'chat', title: 'Terminal 2', x: 6, y: 0, w: 6, h: 21 })
  })

  it('names a module title that is not text, and keeps the module', () => {
    const result = readLayoutFile(file({ layout: { modules: [{ id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11, title: 3 }] } }))
    expect(result).toMatchObject({ status: 'ok', repaired: ['Layout file "Mine": left out the unreadable title of a Tools module.'] })
  })

  it('refuses a version 1 file whose old grid size is not a whole number from 1 to 8, with the reason', () => {
    const modules = [{ id: 'a', panelId: 'tools', column: 2, row: 1, width: 1, height: 1 }]
    for (const grid of [{ columns: 'x' }, { columns: 0 }, { rows: 2.5 }, { rows: 9 }]) {
      expect(readLayoutFile(file({ version: 1, layout: { rows: 3, columns: 4, modules, ...grid } }))).toEqual({
        status: 'unreadable',
        label: 'Mine',
        reason: 'The old grid size is not a whole number from 1 to 8.',
      })
    }
    expect(readLayoutFile(file({ version: 1, layout: { modules } }))).toMatchObject({ status: 'ok' })
  })

  it('says nothing about the title of a second copy that is left out anyway', () => {
    const modules = [
      { id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11 },
      { id: 'b', panelId: 'tools', x: 6, y: 0, w: 6, h: 11, title: 3 },
    ]
    expect(readLayoutFile(file({ layout: { modules } }))).toMatchObject({ status: 'ok', skipped: ['Layout file "Mine": left out a second Tools module.'], repaired: [] })
  })
})

describe('review fixes for layout files', () => {
  const file = (modules: unknown[]) => ({ label: 'Mine', version: 2, layout: { modules } })

  it('places a formerly detached module after the docked ones, so its stale place never moves a docked module', () => {
    const result = readLayoutFile(file([
      { id: 'c', panelId: 'cost', x: 0, y: 0, w: 6, h: 11, detached: true },
      { id: 'm', panelId: 'memory', x: 0, y: 0, w: 10, h: 15 },
    ]))
    if (result.status !== 'ok') throw new Error('expected ok')
    expectSound(result.layout.modules)
    expect(result.layout.modules[1]).toEqual({ id: 'm', panelId: 'memory', x: 0, y: 0, w: 10, h: 15 })
    // Same rule as docking: its own size, in the first gap.
    expect(result.layout.modules[0]).toEqual({ id: 'c', panelId: 'cost', x: 10, y: 0, w: 6, h: 11 })
    expect(result.repaired).toEqual([])
  })

  it('moves a damaged formerly detached module to a free place without covering another detached one', () => {
    const result = readLayoutFile(file([
      { id: 'c', panelId: 'cost', x: 'bad', y: 0, w: 6, h: 11, detached: true },
      { id: 'm', panelId: 'memory', x: 0, y: 0, w: 10, h: 15, detached: true },
    ]))
    if (result.status !== 'ok') throw new Error('expected ok')
    expectSound(result.layout.modules)
  })

  it('keeps a formerly detached module in its place when that place is free', () => {
    const result = readLayoutFile(file([
      { id: 'c', panelId: 'cost', x: 12, y: 3, w: 7, h: 12, detached: true },
      { id: 'm', panelId: 'memory', x: 0, y: 0, w: 10, h: 15 },
    ]))
    if (result.status !== 'ok') throw new Error('expected ok')
    expect(result.layout.modules[0]).toEqual({ id: 'c', panelId: 'cost', x: 12, y: 3, w: 7, h: 12 })
  })

  it('keeps at most 64 Terminals per page and says how many it left out, quickly', () => {
    const started = performance.now()
    const result = readLayoutFile(file(Array.from({ length: 1000 }, () => ({ panelId: 'chat' }))))
    if (result.status !== 'ok') throw new Error('expected ok')
    expect(result.layout.modules).toHaveLength(64)
    expect(result.skipped).toEqual(['Layout file "Mine": left out 936 Terminal modules over the limit of 64.'])
    expect(performance.now() - started).toBeLessThan(1000)
  })

  it('of two damaged copies of one module, keeps the first', () => {
    const result = readLayoutFile(file([
      { id: 'a', panelId: 'hestia', title: 'First', x: -1, y: 0, w: 12, h: 21 },
      { id: 'b', panelId: 'hestia', title: 'Second', x: 'bad', y: 0, w: 12, h: 21 },
    ]))
    if (result.status !== 'ok') throw new Error('expected ok')
    expect(result.layout.modules.map((module) => module.title)).toEqual(['First'])
    expect(result.skipped).toContain('Layout file "Mine": left out a second Hestia module.')
  })
  it('cuts the layout name, page names and module titles to 120 characters, trimmed', () => {
    const long = `  ${'x'.repeat(500)}  `
    const result = readLayoutFile({ ...file([{ id: 'a', panelId: 'tools', x: 0, y: 0, w: 6, h: 11, title: long }]), label: long })
    if (result.status !== 'ok') throw new Error('expected ok')
    expect(result.label).toBe('x'.repeat(120))
    expect(result.layout.modules[0].title).toBe('x'.repeat(120))
    const saved = JSON.stringify({ version: 3, activePageId: 'p', activeLayoutId: null, savedLayouts: [], pages: [{ id: 'p', label: long, createdAt: 1, layout: { modules: [] } }] })
    const loaded = loadWorkspace(fakeStorage({ [NEW_KEY]: saved }))
    if (loaded.status !== 'ok') throw new Error('expected ok')
    expect(loaded.workspace.pages[0].label).toBe('x'.repeat(120))
  })

  it('names at most 200 left-out modules, then one note for the rest', () => {
    const result = readLayoutFile(file(Array.from({ length: 1000 }, (_, index) => ({ panelId: `unknown-${index}` }))))
    if (result.status !== 'ok') throw new Error('expected ok')
    expect(result.skipped).toHaveLength(201)
    expect(result.skipped[199]).toBe('Layout file "Mine": left out a module of unknown type "unknown-199".')
    expect(result.skipped[200]).toBe('Layout file "Mine": left out 800 more modules.')
  })
})
