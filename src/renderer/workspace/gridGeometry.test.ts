import { describe, expect, it } from 'vitest'
import { COLUMNS, MIN_H, MIN_W, clamp, drag, firstGap, fits, push, span, swap, tidy, type Box } from './gridGeometry'

const box = (id: string, x: number, y: number, w: number, h: number): Box => ({ id, x, y, w, h })
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

describe('span: one axis of a resize', () => {
  it('moves the dragged right edge with the pointer', () => {
    expect(span(1, 10, 20, 3, 3, 24)).toEqual([10, 23])
  })

  it('stops at the minimum size while the pointer is between the edges', () => {
    expect(span(1, 10, 20, -9, 3, 24)).toEqual([10, 13])
  })

  it('crosses past the left edge: the right side returns and the left side follows the pointer', () => {
    expect(span(1, 10, 20, -15, 3, 24)).toEqual([5, 20])
  })

  it('gives the same result as dragging the left edge to the same place', () => {
    expect(span(1, 10, 20, -15, 3, 24)).toEqual(span(-1, 10, 20, -5, 3, 24))
  })

  it('crosses past the right edge when the left edge is dragged right', () => {
    expect(span(-1, 10, 20, 14, 3, 24)).toEqual([10, 24])
  })

  it('stops at minimum width when a module against the left side is dragged past it', () => {
    expect(span(1, 0, 6, -40, 3, 24)).toEqual([0, 3])
  })

  it('stops at minimum width when a module against the right side is dragged past it', () => {
    expect(span(-1, 18, 24, 40, 3, 24)).toEqual([21, 24])
  })

  it('never goes past the sides', () => {
    expect(span(1, 10, 20, 50, 3, 24)).toEqual([10, 24])
    expect(span(-1, 10, 20, -50, 3, 24)).toEqual([0, 20])
  })

  it('moves both edges together and keeps the size inside the sides', () => {
    expect(span(0, 10, 20, 3, 3, 24)).toEqual([13, 23])
    expect(span(0, 10, 20, 30, 3, 24)).toEqual([14, 24])
    expect(span(0, 10, 20, -30, 3, 24)).toEqual([0, 10])
  })

  it('lets rows grow without limit', () => {
    expect(span(1, 0, 10, 100, 5, Infinity)).toEqual([0, 110])
  })
})

describe('push: other modules', () => {
  it('moves a module in the way down by just enough', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 6, 0, 6, 10)]
    expect(push(start, box('a', 0, 0, 8, 10))).toEqual([box('a', 0, 0, 8, 10), box('b', 6, 10, 6, 10)])
  })

  it('leaves modules that are not in the way where they are, gaps included', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 12, 20, 6, 10)]
    expect(push(start, box('a', 0, 2, 6, 10))).toEqual([box('a', 0, 2, 6, 10), box('b', 12, 20, 6, 10)])
  })

  it('returns a pushed module to its place once nothing covers it', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 6, 0, 6, 10)]
    const wide = push(start, box('a', 0, 0, 8, 10))
    expect(push(start, box('a', 0, 0, 6, 10))).toEqual(start)
    expect(wide[1].y).toBe(10)
  })

  it('pushes a chain of modules down', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 0, 10, 6, 10), box('c', 0, 20, 6, 10)]
    expect(push(start, box('a', 0, 0, 6, 15))).toEqual([box('a', 0, 0, 6, 15), box('b', 0, 15, 6, 10), box('c', 0, 25, 6, 10)])
  })

  it('pushes modules in top-to-bottom order, so a module stays above the one that was below it', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 6, 0, 6, 10), box('c', 0, 10, 12, 5)]
    expect(push(start, box('a', 0, 0, 12, 10))).toEqual([box('a', 0, 0, 12, 10), box('b', 6, 10, 6, 10), box('c', 0, 20, 12, 5)])
  })

  it('keeps extra fields on the modules', () => {
    const start = [{ ...box('a', 0, 0, 6, 10), title: 'A' }]
    expect(push(start, { ...start[0], x: 3 })[0].title).toBe('A')
  })
})

describe('swap', () => {
  it('exchanges places and sizes, so two full-height modules both stay visible', () => {
    const start = [box('a', 0, 0, 6, 32), box('b', 6, 0, 18, 32)]
    expect(swap(start, 'a', 'b')).toEqual([box('a', 6, 0, 18, 32), box('b', 0, 0, 6, 32)])
  })
})

describe('tidy', () => {
  it('closes the gaps by moving modules up', () => {
    const start = [box('a', 0, 4, 6, 10), box('b', 0, 20, 6, 10), box('c', 6, 30, 6, 5)]
    expect(tidy(start)).toEqual([box('a', 0, 0, 6, 10), box('b', 0, 10, 6, 10), box('c', 6, 0, 6, 5)])
  })

  it('never moves a module sideways or down', () => {
    const start = [box('a', 0, 0, 12, 10), box('b', 6, 10, 6, 5)]
    expect(tidy(start)).toEqual(start)
  })

  it('never moves a module down, even when the layout it gets already overlaps', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 0, 5, 6, 10)]
    expect(tidy(start)).toEqual(start)
  })

  it('lifts a module into a gap above a wider one', () => {
    const start = [box('x', 0, 0, 6, 5), box('y', 0, 5, 24, 5), box('z', 6, 20, 6, 5)]
    expect(tidy(start)).toEqual([box('x', 0, 0, 6, 5), box('y', 0, 5, 24, 5), box('z', 6, 0, 6, 5)])
  })
})

describe('firstGap and fits', () => {
  it('uses the first gap that fits, top to bottom, then left to right', () => {
    const boxes = [box('a', 0, 0, 6, 21), box('b', 6, 0, 12, 21)]
    expect(firstGap(boxes, 6, 11)).toEqual({ x: 18, y: 0 })
  })

  it('prefers a place further right on a higher row to a place further left on a lower row', () => {
    expect(firstGap([box('a', 0, 0, 6, 5)], 6, 5)).toEqual({ x: 6, y: 0 })
  })

  it('finds a gap that starts on any row, not only every fifth one', () => {
    expect(firstGap([box('a', 0, 0, 24, 3), box('b', 0, 8, 24, 5)], 24, 5)).toEqual({ x: 0, y: 3 })
  })

  it('puts the module at the bottom when no gap fits', () => {
    const boxes = [box('a', 0, 0, 24, 10), box('b', 0, 10, 12, 5)]
    expect(firstGap(boxes, 13, 5)).toEqual({ x: 0, y: 15 })
  })

  it('starts at the top left of an empty page', () => {
    expect(firstGap([], 6, 11)).toEqual({ x: 0, y: 0 })
  })

  it('tells whether a place is free', () => {
    const boxes = [box('a', 0, 0, 6, 10)]
    expect(fits(boxes, box('b', 6, 0, 6, 10))).toBe(true)
    expect(fits(boxes, box('b', 5, 0, 6, 10))).toBe(false)
    expect(fits(boxes, box('b', 20, 0, 6, 10))).toBe(false)
    expect(fits(boxes, box('b', 6, -1, 6, 10))).toBe(false)
  })

  it('ignores the module itself, so it fits where it already is', () => {
    expect(fits([box('a', 0, 0, 6, 10)], box('a', 0, 2, 6, 10))).toBe(true)
  })
})

describe('clamp', () => {
  it('keeps a module inside the sides and at least its minimum size', () => {
    expect(clamp(box('a', 22, -3, 1, 2))).toEqual(box('a', 21, 0, MIN_W, MIN_H))
    expect(clamp(box('a', 4, 0, 40, 10))).toEqual(box('a', 0, 0, COLUMNS, 10))
  })
})

describe('drag', () => {
  it('moves a module and pushes what it lands on', () => {
    const start = [box('a', 0, 0, 6, 10), box('b', 6, 0, 6, 10)]
    expect(drag(start, 'a', 0, 0, 6, 0)).toEqual([box('a', 6, 0, 6, 10), box('b', 6, 10, 6, 10)])
  })

  it('lands the dragged module where it was dragged and pushes the other one out of its way', () => {
    const start = [box('b', 0, 0, 6, 10), box('a', 0, 10, 6, 10)]
    expect(drag(start, 'a', 0, 0, 0, -10)).toEqual([box('b', 0, 10, 6, 10), box('a', 0, 0, 6, 10)])
  })

  it('moves by whole cells, and treats a missing distance as no move', () => {
    const start = [box('a', 6, 0, 6, 10)]
    expect(drag(start, 'a', 0, 0, 1.6, 0)).toEqual([box('a', 8, 0, 6, 10)])
    expect(drag(start, 'a', 0, 0, NaN, Infinity)).toEqual(start)
  })

  it('resizes from a corner past the opposite edge', () => {
    const start = [box('a', 10, 0, 6, 10)]
    expect(drag(start, 'a', 1, 1, -10, 0)).toEqual([box('a', 6, 0, 10, 10)])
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

function randomLayout(next: () => number): Box[] {
  const boxes: Box[] = []
  const count = 1 + Math.floor(next() * 10)
  for (let i = 0; i < count; i++) {
    const w = MIN_W + Math.floor(next() * (COLUMNS - MIN_W + 1))
    const h = MIN_H + Math.floor(next() * 20)
    boxes.push({ id: `m${i}`, ...firstGap(boxes, w, h), w, h })
  }
  return boxes
}

// Modules at random places with gaps between them, unlike the packed layouts above.
function randomSparseLayout(next: () => number): Box[] {
  const boxes: Box[] = []
  for (let i = 0; i < 1 + Math.floor(next() * 10); i++) {
    const w = MIN_W + Math.floor(next() * (COLUMNS - MIN_W + 1))
    const candidate = { id: `m${i}`, x: Math.floor(next() * (COLUMNS - w + 1)), y: Math.floor(next() * 60), w, h: MIN_H + Math.floor(next() * 20) }
    if (fits(boxes, candidate)) boxes.push(candidate)
  }
  return boxes.length ? boxes : [box('m0', 0, 0, 6, 10)]
}

function expectSound(before: Box[], after: Box[]) {
  expect(after.map((b) => b.id).sort()).toEqual(before.map((b) => b.id).sort())
  for (const b of after) {
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.y).toBeGreaterThanOrEqual(0)
    expect(b.x + b.w).toBeLessThanOrEqual(COLUMNS)
    expect(b.w).toBeGreaterThanOrEqual(MIN_W)
    expect(b.h).toBeGreaterThanOrEqual(MIN_H)
  }
  for (let i = 0; i < after.length; i++)
    for (let j = i + 1; j < after.length; j++) expect(overlap(after[i], after[j])).toBe(false)
}

describe('random layouts', () => {
  const next = random(20261220)
  const side = () => (Math.floor(next() * 3) - 1) as -1 | 0 | 1

  it('thousands of random drags and resizes leave no overlap, nothing lost and nothing off the sides', () => {
    for (let run = 0; run < 3000; run++) {
      const start = run % 2 ? randomSparseLayout(next) : randomLayout(next)
      const id = start[Math.floor(next() * start.length)].id
      const [sx, sy, dx, dy] = [side(), side(), Math.round((next() - 0.5) * 60), Math.round((next() - 0.5) * 60)]
      const after = drag(start, id, sx, sy, dx, dy)
      expectSound(start, after)
      const before = start.find((b) => b.id === id)!
      const active = after.find((b) => b.id === id)!
      expect([active.x, active.x + active.w]).toEqual(span(sx, before.x, before.x + before.w, dx, MIN_W, COLUMNS))
      expect([active.y, active.y + active.h]).toEqual(span(sy, before.y, before.y + before.h, dy, MIN_H, Infinity))
      after.forEach((b, i) => {
        if (b.id === id) return
        expect([b.x, b.w, b.h]).toEqual([start[i].x, start[i].w, start[i].h])
        expect(b.y).toBeGreaterThanOrEqual(start[i].y)
      })
    }
  })

  it('a drag back to the start returns the exact start layout', () => {
    for (let run = 0; run < 1000; run++) {
      const start = randomLayout(next)
      expect(drag(start, start[Math.floor(next() * start.length)].id, side(), side(), 0, 0)).toEqual(start)
    }
  })

  it('swap and tidy on random layouts leave no overlap and nothing lost', () => {
    for (let run = 0; run < 1000; run++) {
      const start = drag(randomLayout(next), 'm0', 0, 0, Math.round(next() * 20), Math.round(next() * 30))
      const a = start[Math.floor(next() * start.length)].id
      const b = start[Math.floor(next() * start.length)].id
      expectSound(start, swap(start, a, b))
      const tidied = tidy(start)
      expectSound(start, tidied)
      tidied.forEach((t, i) => expect(t.y).toBeLessThanOrEqual(start[i].y))
    }
  })

  it('a new module placed in the first gap never overlaps', () => {
    const wrong: string[] = []
    for (let run = 0; run < 1000; run++) {
      const start = run % 2 ? randomSparseLayout(next) : randomLayout(next)
      const w = MIN_W + Math.floor(next() * 22)
      const h = MIN_H + Math.floor(next() * 20)
      const gap = firstGap(start, w, h)
      if (!fits(start, { id: 'new', ...gap, w, h })) wrong.push(`run ${run}: gap ${gap.x},${gap.y} overlaps`)
      // One expect for the whole test, not per cell: thousands of expects made it time out on slower CI runners.
      for (let y = 0; y <= gap.y; y++)
        for (let x = 0; x + w <= COLUMNS && (y < gap.y || x < gap.x); x++)
          if (fits(start, { id: 'new', x, y, w, h })) wrong.push(`run ${run}: ${x},${y} fits before gap ${gap.x},${gap.y}`)
    }
    expect(wrong).toEqual([])
  })
})
