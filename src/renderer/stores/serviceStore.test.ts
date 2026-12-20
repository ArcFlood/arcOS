import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useServiceStore } from './serviceStore'
import { useTraceStore } from './traceStore'

const answers: Record<string, { running: boolean | null; problem?: string }> = {}
const electron = {
  serviceStatus: async (name: string) => answers[name],
  serviceStart: vi.fn(async (): Promise<{ success: boolean; error?: string }> => ({ success: true })),
  serviceStop: vi.fn(async (): Promise<{ success: boolean; error?: string }> => ({ success: true })),
  ollamaListModels: async () => ({ success: false, models: [], error: 'timeout' }),
  ollamaListModelDetails: async () => ({ success: false, models: [] }),
}
const initial = useServiceStore.getState()
const memory = () => useServiceStore.getState().getService('arc-memory')!
const titles = () => useTraceStore.getState().entries.map((entry) => entry.title)

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { electron })
  useServiceStore.setState(initial, true)
  useTraceStore.setState({ entries: [] })
  for (const name of ['ollama', 'fabric', 'arc-memory', 'openclaw']) answers[name] = { running: true }
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('adds nothing to the feed while nothing changes, and one entry when something does', async () => {
  answers.ollama = { running: false }
  await useServiceStore.getState().checkAllServices()
  useTraceStore.setState({ entries: [] })
  for (let minute = 0; minute < 40; minute++) await useServiceStore.getState().checkAllServices()
  expect(titles()).toEqual([])
  answers['arc-memory'] = { running: false }
  await useServiceStore.getState().checkAllServices()
  expect(titles()).toEqual(['ARC-Memory: Not running'])
})

it('remembers that listing models failed', async () => {
  await useServiceStore.getState().checkAllServices()
  expect(useServiceStore.getState().modelListError).toBe('timeout')
})

it('keeps a start error through routine checks, until the service runs', async () => {
  answers['arc-memory'] = { running: false }
  electron.serviceStart.mockResolvedValueOnce({ success: false, error: 'uv is missing' })
  await useServiceStore.getState().startService('arc-memory')
  await useServiceStore.getState().checkAllServices()
  expect(memory().failed?.error).toBe('uv is missing')
  answers['arc-memory'] = { running: true }
  await useServiceStore.getState().checkAllServices()
  expect(memory().failed).toBeUndefined()
})

it('reports a start that never responds', async () => {
  answers['arc-memory'] = { running: false }
  const start = useServiceStore.getState().startService('arc-memory')
  expect(memory().action).toBe('starting')
  await vi.runAllTimersAsync()
  await start
  expect(memory()).toMatchObject({ action: undefined, failed: { action: 'start', error: expect.stringContaining('did not respond') } })
})

it('does not call a refused stop stopped', async () => {
  await useServiceStore.getState().checkAllServices()
  electron.serviceStop.mockResolvedValueOnce({ success: false, error: 'Not allowed in readonly mode.' })
  await useServiceStore.getState().stopService('arc-memory')
  await useServiceStore.getState().checkAllServices()
  expect(memory()).toMatchObject({ running: true, failed: { action: 'stop', error: 'Not allowed in readonly mode.' } })
  useServiceStore.getState().dismissStopErrors()
  expect(memory().failed).toBeUndefined()
})
