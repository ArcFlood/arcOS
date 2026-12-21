import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useServiceStore } from './serviceStore'
import { serviceViews } from '../services/serviceState'
import { useTraceStore } from './traceStore'
import { useSettingsStore } from './settingsStore'

const answers: Record<string, { running: boolean | null; problem?: string; port?: number }> = {}
const electron = {
  serviceStatus: vi.fn(async (name: string) => answers[name]),
  serviceStart: vi.fn(async (): Promise<{ success: boolean; error?: string }> => ({ success: true })),
  serviceStop: vi.fn(async (): Promise<{ success: boolean; error?: string }> => ({ success: true })),
  ollamaListModels: vi.fn(async (): Promise<{ success: boolean; models: string[]; error?: string }> => ({ success: false, models: [], error: 'timeout' })),
  ollamaListModelDetails: async () => ({ success: false, models: [] }),
}
const initial = useServiceStore.getState()
const memory = () => useServiceStore.getState().getService('arc-memory')!
const titles = () => useTraceStore.getState().entries.map((entry) => entry.title)
const levels = () => useTraceStore.getState().entries.map((entry) => entry.level)
const memoryView = () => {
  const { services, availableOllamaModels, modelListError, monitor, voice } = useServiceStore.getState()
  return serviceViews({ services, chatModels: availableOllamaModels.length, modelListError, monitor, claudeKey: null, voice }).find((each) => each.id === 'arc-memory')!
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('window', { electron })
  useServiceStore.setState(initial, true)
  useTraceStore.setState({ entries: [] })
  for (const name of ['ollama', 'fabric', 'arc-memory', 'openclaw']) answers[name] = { running: true }
  electron.serviceStatus.mockClear()
  electron.serviceStart.mockClear()
  electron.serviceStop.mockClear()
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

it('ignores a slow check that began before a stop', async () => {
  await useServiceStore.getState().checkAllServices()
  let answerSlowCheck: (value: { running: boolean }) => void = () => {}
  electron.serviceStatus.mockImplementation(async (name: string) => (name === 'arc-memory' ? new Promise((resolve) => (answerSlowCheck = resolve)) : answers[name]))
  const slow = useServiceStore.getState().checkAllServices()
  electron.serviceStatus.mockImplementation(async (name: string) => answers[name])
  answers['arc-memory'] = { running: false }
  await useServiceStore.getState().stopService('arc-memory')
  answerSlowCheck({ running: true })
  await slow
  expect(memory().running).toBe(false)
})

it('writes one feed entry when two checks see the same change', async () => {
  answers.openclaw = { running: false }
  await Promise.all([useServiceStore.getState().checkAllServices(), useServiceStore.getState().checkAllServices()])
  expect(titles().filter((title) => title.startsWith('OpenClaw'))).toHaveLength(1)
})

it('reports a start that works', async () => {
  answers['arc-memory'] = { running: false }
  await useServiceStore.getState().checkAllServices()
  useTraceStore.setState({ entries: [] })
  electron.serviceStatus.mockClear()
  const start = useServiceStore.getState().startService('arc-memory')
  answers['arc-memory'] = { running: true }
  await vi.runAllTimersAsync()
  await start
  expect(memory()).toMatchObject({ action: undefined, failed: undefined, running: true })
  expect(titles()).toEqual(['ARC-Memory started'])
  expect(electron.serviceStatus.mock.calls.length).toBeLessThan(15)
})

it('reports a rejected start or stop as failed, with the reason', async () => {
  electron.serviceStart.mockRejectedValueOnce(new Error('IPC closed'))
  await useServiceStore.getState().startService('arc-memory')
  expect(memory().failed).toEqual({ action: 'start', error: 'Error: IPC closed' })
  electron.serviceStop.mockRejectedValueOnce(new Error('IPC closed'))
  await useServiceStore.getState().stopService('arc-memory')
  expect(memory().failed).toEqual({ action: 'stop', error: 'Error: IPC closed' })
})

it('ignores a second start or stop while one is under way', async () => {
  answers['arc-memory'] = { running: false }
  const start = useServiceStore.getState().startService('arc-memory')
  answers['arc-memory'] = { running: true }
  const again = useServiceStore.getState().startService('arc-memory')
  const stop = useServiceStore.getState().stopService('arc-memory')
  await vi.runAllTimersAsync()
  await Promise.all([start, again, stop])
  expect(electron.serviceStart).toHaveBeenCalledTimes(1)
  expect(electron.serviceStop).not.toHaveBeenCalled()
  expect(titles()).toEqual(['ARC-Memory started'])
})

it('stops waiting for a start that a newer action replaced', async () => {
  answers['arc-memory'] = { running: false }
  const start = useServiceStore.getState().startService('arc-memory')
  await vi.advanceTimersByTimeAsync(1500)
  useServiceStore.getState().setServiceStatus('arc-memory', { action: undefined })
  await useServiceStore.getState().stopService('arc-memory')
  await vi.runAllTimersAsync()
  await start
  expect(titles()).toEqual(['ARC-Memory stopped'])
  expect(memory().failed).toBeUndefined()
})

it('keeps a start error when a check from before the start answers late', async () => {
  answers['arc-memory'] = { running: false }
  await useServiceStore.getState().checkAllServices()
  let answerSlowCheck: (value: { running: boolean }) => void = () => {}
  electron.serviceStatus.mockImplementation(async (name: string) => (name === 'arc-memory' ? new Promise((resolve) => (answerSlowCheck = resolve)) : answers[name]))
  const slow = useServiceStore.getState().checkAllServices()
  electron.serviceStatus.mockImplementation(async (name: string) => answers[name])
  electron.serviceStart.mockResolvedValueOnce({ success: false, error: 'uv is missing' })
  await useServiceStore.getState().startService('arc-memory')
  answerSlowCheck({ running: true })
  await slow
  expect(memory().failed?.error).toBe('uv is missing')
})

it('adds one feed entry for a stop while a routine check is in flight', async () => {
  await useServiceStore.getState().checkAllServices()
  const pending: Array<(value: { running: boolean }) => void> = []
  electron.serviceStatus.mockImplementation(async (name: string) => (name === 'arc-memory' ? new Promise((resolve) => pending.push(resolve)) : answers[name]))
  const stop = useServiceStore.getState().stopService('arc-memory')
  await vi.advanceTimersByTimeAsync(0)
  const poll = useServiceStore.getState().checkAllServices()
  await vi.advanceTimersByTimeAsync(0)
  pending.shift()!({ running: false })
  await stop
  pending.shift()?.({ running: false })
  await poll
  electron.serviceStatus.mockImplementation(async (name: string) => answers[name])
  answers['arc-memory'] = { running: false }
  await useServiceStore.getState().checkAllServices()
  expect(titles().filter((title) => title.startsWith('ARC-Memory'))).toEqual(['ARC-Memory stopped'])
})

it('clears a failed stop once a later check finds the service stopped', async () => {
  electron.serviceStop.mockResolvedValueOnce({ success: false, error: 'Timed out.' })
  await useServiceStore.getState().stopService('arc-memory')
  expect(memory().failed?.action).toBe('stop')
  answers['arc-memory'] = { running: false }
  await useServiceStore.getState().checkAllServices()
  expect(memory().failed).toBeUndefined()
})

it('clears the model list error after a later listing works', async () => {
  useSettingsStore.setState({ autoFixOllamaModel: () => {} })
  await useServiceStore.getState().checkAllServices()
  expect(useServiceStore.getState().modelListError).toBe('timeout')
  electron.ollamaListModels.mockResolvedValueOnce({ success: true, models: ['llama3:8b'] })
  await useServiceStore.getState().checkAllServices()
  expect(useServiceStore.getState().modelListError).toBeUndefined()
})

it('writes a feed entry when Ollama loses its last chat model', async () => {
  useSettingsStore.setState({ autoFixOllamaModel: () => {} })
  electron.ollamaListModels.mockResolvedValueOnce({ success: true, models: ['llama3:8b'] })
  await useServiceStore.getState().checkAllServices()
  useTraceStore.setState({ entries: [] })
  electron.ollamaListModels.mockResolvedValueOnce({ success: true, models: [] })
  await useServiceStore.getState().checkAllServices()
  expect(titles()).toEqual(['Ollama: Running, but no chat model is installed'])
})

it('shows a check that could not run as unknown, with the reason', async () => {
  electron.serviceStatus.mockImplementation(async (name: string) => (name === 'arc-memory' ? Promise.reject(new Error('IPC closed')) : answers[name]))
  await useServiceStore.getState().checkAllServices()
  electron.serviceStatus.mockImplementation(async (name: string) => answers[name])
  expect(memory().running).toBeNull()
  expect(memoryView()).toMatchObject({ state: 'unknown', detail: expect.stringContaining('IPC closed') })
})

it('keeps the port when the check does not give one', async () => {
  answers['arc-memory'] = { running: true, port: 9000 }
  await useServiceStore.getState().checkAllServices()
  answers['arc-memory'] = { running: true }
  await useServiceStore.getState().checkAllServices()
  expect(memory().port).toBe(9000)
})

describe('the feed', () => {
  beforeEach(() => {
    useSettingsStore.setState({ autoFixOllamaModel: () => {} })
    electron.ollamaListModels.mockResolvedValue({ success: true, models: ['llama3:8b'] })
  })
  afterEach(() => electron.ollamaListModels.mockReset().mockResolvedValue({ success: false, models: [], error: 'timeout' }))

  it('writes nothing for the first healthy check', async () => {
    await useServiceStore.getState().checkAllServices()
    expect(titles()).toEqual([])
  })

  it('marks a change to working as success, to failed as error, and anything else as a warning', async () => {
    answers.fabric = { running: false, problem: 'bad config' }
    answers['arc-memory'] = { running: false }
    await useServiceStore.getState().checkAllServices()
    expect(levels().sort()).toEqual(['error', 'warn'])
    useTraceStore.setState({ entries: [] })
    answers['arc-memory'] = { running: true }
    await useServiceStore.getState().checkAllServices()
    expect(levels()).toEqual(['success'])
  })

  it('writes nothing for a change to or from busy', async () => {
    await useServiceStore.getState().checkAllServices()
    // An older restart counts only while the check finds the service stopped.
    useServiceStore.getState().setMonitor({ running: true, lastSweep: null, services: [{
      name: 'arc-memory', displayName: 'ARC-Memory', probeUrl: '', state: 'recovering', consecutiveFailures: 2, recoveryAttempts: 1,
      lastChecked: new Date(0).toISOString(), lastHealthy: null, hint: '',
    }] })
    answers['arc-memory'] = { running: false }
    await useServiceStore.getState().checkAllServices()
    expect(memoryView().state).toBe('busy')
    answers['arc-memory'] = { running: true }
    await useServiceStore.getState().checkAllServices()
    expect(memoryView().state).toBe('working')
    expect(titles()).toEqual([])
  })
})

it('lets a routine check pass over a service while it starts', async () => {
  answers['arc-memory'] = { running: false }
  const start = useServiceStore.getState().startService('arc-memory')
  await vi.advanceTimersByTimeAsync(0)
  electron.serviceStatus.mockClear()
  await useServiceStore.getState().checkAllServices()
  expect(electron.serviceStatus.mock.calls.map(([name]) => name)).not.toContain('arc-memory')
  answers['arc-memory'] = { running: true }
  await vi.runAllTimersAsync()
  await start
  expect(titles().filter((title) => title.startsWith('ARC-Memory'))).toEqual(['ARC-Memory started'])
})

describe('checkNow', () => {
  it('flags the check while it runs, clears old stop errors and asks the monitor too', async () => {
    const watchdogSweep = vi.fn(async () => ({ success: true }))
    vi.stubGlobal('window', { electron: { ...electron, watchdogSweep } })
    useServiceStore.getState().setServiceStatus('fabric', { failed: { action: 'stop', error: 'old' } })
    const done = useServiceStore.getState().checkNow()
    expect(useServiceStore.getState().checking).toBe(true)
    await done
    expect(useServiceStore.getState().checking).toBe(false)
    expect(watchdogSweep).toHaveBeenCalled()
    expect(useServiceStore.getState().getService('fabric')!.failed).toBeUndefined()
    expect(useServiceStore.getState().checkError).toBeUndefined()
  })

  it('records a failed sweep, and a check that throws, instead of hiding them', async () => {
    vi.stubGlobal('window', { electron: { ...electron, watchdogSweep: async () => ({ success: false, error: 'monitor down' }) } })
    await useServiceStore.getState().checkNow()
    expect(useServiceStore.getState().checkError).toMatch(/monitor down/)

    vi.stubGlobal('window', { electron: { ...electron, watchdogSweep: async () => ({ success: true }) } })
    useServiceStore.setState({ checkAllServices: async () => { throw new Error('IPC gone') } })
    await useServiceStore.getState().checkNow()
    expect(useServiceStore.getState().checking).toBe(false)
    expect(useServiceStore.getState().checkError).toMatch(/IPC gone/)
  })

  it('records a sweep that throws, and clears the error once a check passes', async () => {
    vi.stubGlobal('window', { electron: { ...electron, watchdogSweep: async () => { throw new Error('no handler') } } })
    await useServiceStore.getState().checkNow()
    expect(useServiceStore.getState().checkError).toMatch(/Monitor sweep failed: .*no handler/)

    vi.stubGlobal('window', { electron: { ...electron, watchdogSweep: async () => ({ success: true }) } })
    await useServiceStore.getState().checkNow()
    expect(useServiceStore.getState().checkError).toBeUndefined()
  })

  it('ends the check and records why when the bridge to main is missing', async () => {
    vi.stubGlobal('window', {})
    await useServiceStore.getState().checkNow()
    expect(useServiceStore.getState().checking).toBe(false)
    expect(useServiceStore.getState().checkError).toMatch(/Check failed/)
  })

  it('ends the check even when a check throws before it can answer', async () => {
    useServiceStore.setState({ checkAllServices: () => { throw new Error('IPC gone') } })
    await expect(useServiceStore.getState().checkNow()).rejects.toThrow('IPC gone')
    expect(useServiceStore.getState().checking).toBe(false)
  })

  it('runs once while a check is under way', async () => {
    const checkAllServices = vi.fn(async () => {})
    useServiceStore.setState({ checkAllServices })
    await Promise.all([useServiceStore.getState().checkNow(), useServiceStore.getState().checkNow()])
    expect(checkAllServices).toHaveBeenCalledTimes(1)
  })
})
