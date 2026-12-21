import { beforeEach, expect, it } from 'vitest'
import { thisWeek, useCostStore } from './costStore'

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)

beforeEach(() => useCostStore.setState({ records: [] }))

it('starts this week on Monday at midnight, local time', () => {
  // 20 December 2026 is a Sunday.
  expect(thisWeek(new Date(2026, 11, 20, 15, 30))).toEqual({ start: new Date(2026, 11, 14).getTime(), day: '2026-12-14' })
  expect(thisWeek(new Date(2026, 11, 14, 0, 0))).toEqual({ start: new Date(2026, 11, 14).getTime(), day: '2026-12-14' })
  expect(thisWeek(new Date(2027, 0, 1)).day).toBe('2026-12-28')
})

it('sums spend by model over the window asked for, not everything loaded', () => {
  useCostStore.setState({ records: [
    { id: 'a', date: daysAgo(0), model: 'haiku', amount: 1 },
    { id: 'b', date: daysAgo(3), model: 'arc-opus', amount: 2 },
    { id: 'c', date: daysAgo(40), model: 'haiku', amount: 5 },
  ] })
  expect(useCostStore.getState().getRecordsByTier(30)).toEqual({ ollama: 0, haiku: 1, 'arc-sonnet': 0, 'arc-opus': 2 })
})
