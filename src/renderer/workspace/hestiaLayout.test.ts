import { describe, expect, it } from 'vitest'
import { drag, type Box } from './gridGeometry'
import { HESTIA_COLUMNS, HESTIA_GRID, WIDGET_IDS, loadHestiaSettings, saveHestiaSettings, visibleBoxes, type HestiaSettings } from './hestiaLayout'

const OLD_KEY = 'arcos-hestia-widget-settings-v5'
const NEW_KEY = 'arcos-hestia-widgets-v6'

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
  }
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

function expectNoOverlap(boxes: Box[]) {
  for (const a of boxes) {
    expect(a.x).toBeGreaterThanOrEqual(0)
    expect(a.y).toBeGreaterThanOrEqual(0)
    expect(a.x + a.w).toBeLessThanOrEqual(HESTIA_COLUMNS)
    expect(a.w).toBeGreaterThanOrEqual(3)
    expect(a.h).toBeGreaterThanOrEqual(4)
    for (const b of boxes) if (a !== b) expect(overlaps(a, b), `${a.id} overlaps ${b.id}`).toBe(false)
  }
}

describe('Hestia widget conversion', () => {
  it('converts nine overlapping widgets: none dropped, none overlapping, each keeps its size', () => {
    const layout = Object.fromEntries(WIDGET_IDS.map((id, i) => [id, { x: i % 2, y: 0, w: 2, h: 1 + (i % 3) }]))
    const storage = fakeStorage({ [OLD_KEY]: JSON.stringify({ order: [...WIDGET_IDS], hidden: [], visibleSensorIds: [], layout }) })
    const settings = loadHestiaSettings(storage)
    const boxes = visibleBoxes(settings)
    expect(boxes.map((b) => b.id).sort()).toEqual([...WIDGET_IDS].sort())
    expectNoOverlap(boxes)
    WIDGET_IDS.forEach((id, i) => {
      expect(settings.layout[id].w).toBe(6)
      expect(settings.layout[id].h).toBe(4 * (1 + (i % 3)))
      expect(settings.layout[id].x).toBe(3 * (i % 2))
    })
  })

  it('places widgets that do not overlap at three times the columns and four times the rows', () => {
    const layout = { cpu: { x: 1, y: 2, w: 1, h: 2 }, sensors: { x: 2, y: 5, w: 2, h: 4 } }
    const storage = fakeStorage({ [OLD_KEY]: JSON.stringify({ hidden: WIDGET_IDS.filter((id) => !(id in layout)), layout }) })
    const settings = loadHestiaSettings(storage)
    expect(settings.layout.cpu).toEqual({ x: 3, y: 8, w: 3, h: 8 })
    expect(settings.layout.sensors).toEqual({ x: 6, y: 20, w: 6, h: 16 })
  })

  it('keeps order, hidden widgets and chosen sensors', () => {
    const order = [...WIDGET_IDS].reverse()
    const storage = fakeStorage({
      [OLD_KEY]: JSON.stringify({ order, hidden: ['uptime', 'nope'], visibleSensorIds: ['temperature:CPU', 3], layout: {} }),
    })
    const settings = loadHestiaSettings(storage)
    expect(settings.order).toEqual(order)
    expect(settings.hidden).toEqual(['uptime'])
    expect(settings.visibleSensorIds).toEqual(['temperature:CPU'])
    expect(visibleBoxes(settings).map((b) => b.id)).not.toContain('uptime')
  })

  it('never writes the old key, and saves under the new one', () => {
    const storage = fakeStorage({ [OLD_KEY]: JSON.stringify({ layout: {} }) })
    const settings = loadHestiaSettings(storage)
    expect(storage.writes).toEqual([])
    saveHestiaSettings(storage, settings)
    expect(storage.writes).toEqual([NEW_KEY])
    expect(loadHestiaSettings(storage)).toEqual(settings)
  })

  it('reads the new key before the old one, without converting it again', () => {
    const saved: HestiaSettings = { ...loadHestiaSettings(fakeStorage({})), hidden: ['cpu'] }
    saved.layout = { ...saved.layout, memory: { x: 9, y: 40, w: 3, h: 4 } }
    const storage = fakeStorage({ [NEW_KEY]: JSON.stringify(saved), [OLD_KEY]: JSON.stringify({ hidden: ['disk'] }) })
    const settings = loadHestiaSettings(storage)
    expect(settings.hidden).toEqual(['cpu'])
    expect(settings.layout.memory).toEqual({ x: 9, y: 40, w: 3, h: 4 })
  })

  it('gives damaged widgets their starting place and still keeps every widget', () => {
    const storage = fakeStorage({ [OLD_KEY]: JSON.stringify({ layout: { cpu: { x: 'a', y: null, w: 1.5, h: -2 }, disk: 7 } }) })
    const boxes = visibleBoxes(loadHestiaSettings(storage))
    expect(boxes).toHaveLength(WIDGET_IDS.length)
    expectNoOverlap(boxes)
  })

  it('keeps a widget saved above the top inside the grid', () => {
    const storage = fakeStorage({ [OLD_KEY]: JSON.stringify({ hidden: WIDGET_IDS.filter((id) => id !== 'cpu'), layout: { cpu: { x: 0, y: -1, w: 1, h: 2 } } }) })
    expect(loadHestiaSettings(storage).layout.cpu).toEqual({ x: 0, y: 0, w: 3, h: 8 })
  })

  it('gives widgets with part cells or huge numbers their starting place', () => {
    const fresh = loadHestiaSettings(fakeStorage({})).layout
    const layout = { cpu: { x: 0, y: 0, w: 1.5, h: 2 }, memory: { x: 0, y: 0, w: 3, h: 1e9 }, disk: { x: 0, y: 1e9, w: 3, h: 8 } }
    const settings = loadHestiaSettings(fakeStorage({ [NEW_KEY]: JSON.stringify({ hidden: WIDGET_IDS.filter((id) => !(id in layout)), layout }) }))
    expect(settings.layout.cpu).toEqual(fresh.cpu)
    expect(settings.layout.memory).toEqual(fresh.memory)
    expect(settings.layout.disk).toEqual(fresh.disk)
  })

  it('starts from the defaults when the saved text cannot be read', () => {
    const boxes = visibleBoxes(loadHestiaSettings(fakeStorage({ [OLD_KEY]: '{oops' })))
    expect(boxes).toHaveLength(WIDGET_IDS.length)
    expectNoOverlap(boxes)
  })
})

describe('Hestia widget drag', () => {
  const start = visibleBoxes(loadHestiaSettings(fakeStorage({})))

  it('resizes a widget and moves the ones in the way down', () => {
    const cpu = start.find((b) => b.id === 'cpu')!
    const next = drag(start, 'cpu', 1, 1, 4, 3, HESTIA_GRID)
    expect(next.find((b) => b.id === 'cpu')).toMatchObject({ x: cpu.x, y: cpu.y, w: cpu.w + 4, h: cpu.h + 3 })
    expectNoOverlap(next)
  })

  it('never resizes past the right side or below the minimum', () => {
    const wide = drag(start, 'disk-usage', 1, 0, 50, 0, HESTIA_GRID)
    expect(wide.find((b) => b.id === 'disk-usage')!.x + wide.find((b) => b.id === 'disk-usage')!.w).toBe(HESTIA_COLUMNS)
    const small = drag(start, 'cpu', 0, 1, 0, -50, HESTIA_GRID)
    expect(small.find((b) => b.id === 'cpu')!.h).toBe(4)
  })

  it('keeps every widget inside and apart through many random drags', () => {
    let seed = 7
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const sides = [-1, 0, 1] as const
    for (let i = 0; i < 500; i++) {
      const id = start[Math.floor(random() * start.length)].id
      const next = drag(start, id, sides[Math.floor(random() * 3)], sides[Math.floor(random() * 3)], (random() - 0.5) * 30, (random() - 0.5) * 30, HESTIA_GRID)
      expect(next.map((b) => b.id)).toEqual(start.map((b) => b.id))
      expectNoOverlap(next)
    }
  })
})
