import { describe, expect, it } from 'vitest'
import { COLUMNS, MIN_H, MIN_W, drag, firstGap, swap, tidy } from './gridGeometry'
import type { WorkspaceGridModule, WorkspaceLayout, WorkspacePanelId } from './types'
import { UNDO_LIMIT, addStep, undoLayout, undoStep } from './undo'

const mod = (id: string, panelId: WorkspacePanelId, x: number, y: number, w: number, h: number, more = {}): WorkspaceGridModule =>
  ({ id, panelId, x, y, w, h, ...more })
const page = (...modules: WorkspaceGridModule[]): WorkspaceLayout => ({ modules })
const overlap = (a: WorkspaceGridModule, b: WorkspaceGridModule) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

const terminal = mod('t', 'chat', 0, 0, 6, 21, { title: 'Terminal 1', conversationId: 'c1' })
const tools = mod('a', 'tools', 6, 0, 6, 11)
const routing = mod('b', 'routing', 12, 0, 6, 11)

describe('undo steps', () => {
  it('takes back a move, resize or swap exactly', () => {
    const before = page(terminal, tools, routing)
    for (const modules of [drag(before.modules, 'a', 0, 0, 2, 5), drag(before.modules, 'a', 1, 1, 9, 3), swap(before.modules, 't', 'b')]) {
      const after = page(...modules)
      expect(undoLayout(after, undoStep(before, after)!)).toEqual(before)
    }
  })

  it('takes back adding or removing a module other than a Terminal, back in its old place in the list', () => {
    const before = page(terminal, tools, routing)
    const added = page(terminal, tools, routing, mod('h', 'history', 18, 0, 6, 11))
    expect(undoLayout(added, undoStep(before, added)!)).toEqual(before)
    const removed = page(terminal, routing)
    expect(undoLayout(removed, undoStep(before, removed)!)).toEqual(before)
  })

  it('records nothing for adding or removing a Terminal, or for a change that moves nothing', () => {
    const before = page(tools, routing)
    expect(undoStep(before, page(tools, routing, terminal))).toBeNull()
    expect(undoStep(page(tools, routing, terminal), before)).toBeNull()
    expect(undoStep(before, page(tools, { ...routing, title: 'Renamed' }))).toBeNull()
  })

  it('never adds or removes a Terminal, or changes a chat, title or detached state', () => {
    const before = page(tools, routing)
    const after = page({ ...tools, y: 20 }, routing)
    const step = undoStep(before, after)!
    // Later: a Terminal arrives in the gap, a module is renamed and detached, and another changes chat.
    const later = page({ ...tools, y: 20, title: 'Renamed', detached: true }, { ...routing, conversationId: 'c9' }, terminal)
    const undone = undoLayout(later, step)
    expect(undone.modules.map((m) => m.id)).toEqual(['a', 'b', 't'])
    expect(undone.modules[0]).toEqual({ ...tools, title: 'Renamed', detached: true })
    expect(undone.modules[1]).toEqual({ ...routing, conversationId: 'c9' })
    expect(undone.modules[2]).toMatchObject({ title: 'Terminal 1', conversationId: 'c1' })
  })

  it('keeps a Terminal that removing a module made room for, and moves it down just enough', () => {
    const before = page(tools, routing)
    const after = page(routing)
    const step = undoStep(before, after)!
    const later = page(routing, { ...terminal, x: 6, y: 3 })
    const undone = undoLayout(later, step)
    expect(undone.modules).toEqual([tools, routing, { ...terminal, x: 6, y: 11 }])
  })

  it('does not bring back a module whose kind is on the page again', () => {
    const before = page(tools, routing)
    const step = undoStep(before, page(routing))!
    const again = mod('a2', 'tools', 0, 30, 6, 11)
    expect(undoLayout(page(routing, again), step).modules.map((m) => m.id)).toEqual(['b', 'a2'])
  })

  it('brings a removed detached module back docked, because its window is gone, without overlapping anything', () => {
    const before = page(terminal, tools, mod('m', 'memory', 0, 0, 6, 11, { detached: true }))
    const back = undoLayout(page(terminal, tools), undoStep(before, page(terminal, tools))!).modules
    expect(back.map((m) => [m.id, !!m.detached])).toEqual([['t', false], ['a', false], ['m', false]])
    expect(overlap(back[0], back[2]) || overlap(back[1], back[2])).toBe(false)
  })

  it(`keeps the last ${UNDO_LIMIT} steps`, () => {
    let steps = [] as ReturnType<typeof addStep>
    for (let i = 0; i < UNDO_LIMIT + 5; i++) steps = addStep(steps, undoStep(page(tools), page({ ...tools, y: i + 1 }))!)
    expect(steps).toHaveLength(UNDO_LIMIT)
    expect(steps[0].boxes[0].y).toBe(0)
    expect(undoLayout(page({ ...tools, y: 99 }), steps[UNDO_LIMIT - 1]).modules[0].y).toBe(0)
  })
})

// Seeded so a failure can be replayed.
function random(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('random layouts', () => {
  const next = random(20261221)
  const kinds: WorkspacePanelId[] = ['chat', 'tools', 'routing', 'memory', 'history', 'cost', 'hooks']
  const randomPage = () => {
    const modules: WorkspaceGridModule[] = []
    kinds.forEach((panelId, i) => {
      if (next() < 0.3) return
      const w = MIN_W + Math.floor(next() * (COLUMNS - MIN_W + 1))
      const h = MIN_H + Math.floor(next() * 20)
      modules.push({ id: `m${i}`, panelId, ...firstGap(modules, w, h), w, h })
    })
    return page(...modules)
  }
  const change = (before: WorkspaceLayout): WorkspaceLayout => {
    const ids = before.modules.map((m) => m.id)
    const pick = () => ids[Math.floor(next() * ids.length)]
    const side = () => (Math.floor(next() * 3) - 1) as -1 | 0 | 1
    switch (Math.floor(next() * 4)) {
      case 0: return page(...drag(before.modules, pick(), side(), side(), (next() - 0.5) * 40, (next() - 0.5) * 40))
      case 1: return page(...swap(before.modules, pick(), pick()))
      case 2: return page(...tidy(before.modules))
      default: {
        const id = pick()
        return page(...before.modules.filter((m) => m.id !== id || m.panelId === 'chat'))
      }
    }
  }

  it('undo returns the exact layout when nothing else changed in between', () => {
    for (let run = 0; run < 2000; run++) {
      const before = randomPage()
      if (!before.modules.length) continue
      const after = change(before)
      const step = undoStep(before, after)
      if (step) expect(undoLayout(after, step)).toEqual(before)
      else expect(after).toEqual(before)
    }
  })

  it('undo after a Terminal arrives leaves no overlap and keeps every module', () => {
    for (let run = 0; run < 2000; run++) {
      const before = randomPage()
      if (!before.modules.length) continue
      const after = change(before)
      const step = undoStep(before, after)
      if (!step) continue
      const later = page(...after.modules, { id: 'new', panelId: 'chat', ...firstGap(after.modules, 6, 21), w: 6, h: 21 })
      const undone = undoLayout(later, step).modules
      expect(undone.map((m) => m.id).sort()).toEqual([...before.modules.map((m) => m.id), 'new'].sort())
      for (let i = 0; i < undone.length; i++)
        for (let j = i + 1; j < undone.length; j++) expect(overlap(undone[i], undone[j])).toBe(false)
    }
  })
})
