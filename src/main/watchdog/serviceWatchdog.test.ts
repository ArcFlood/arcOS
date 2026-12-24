import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ policy: 'workspace-only', ollamaUp: false, memoryUp: true }))
const appendLog = vi.hoisted(() => vi.fn())
const spawn = vi.hoisted(() => vi.fn(() => ({ unref: vi.fn() })))
const showMessageBoxSync = vi.hoisted(() => vi.fn(() => 1))

vi.mock('child_process', () => ({ spawn }))
vi.mock('electron', () => ({ app: {}, dialog: { showMessageBoxSync } }))
vi.mock('../database/operations', () => ({
  getSetting: () => JSON.stringify({ permissionPolicy: state.policy }),
}))
vi.mock('../logger', () => ({
  appendLog,
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}))
vi.mock('../hooks/hookRegistry', () => ({ ingestHookEvent: vi.fn() }))

const SWEEP_MS = 30_000
const SWEEPS_UNTIL_FAILED = 4

/** Runs a fresh monitor with Ollama down until it has failed, then past the recovery wait. */
async function runUntilOllamaFails() {
  const watchdog = await import('./serviceWatchdog')
  watchdog.startWatchdog()
  await vi.advanceTimersByTimeAsync(SWEEP_MS * (SWEEPS_UNTIL_FAILED - 1) + 6_000)
  const ollama = () => watchdog.getWatchdogStatus().services.find((s) => s.name === 'ollama')!
  return { watchdog, ollama }
}

describe('automatic recovery follows the permission policy', () => {
  let stop = () => {}

  beforeEach(() => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.useFakeTimers()
    state.ollamaUp = false
    state.memoryUp = true
    vi.stubGlobal('fetch', async (url: string) => {
      const down = (url.includes('11434') && !state.ollamaUp) || (url.includes('8082') && !state.memoryUp)
      if (down) throw new Error('connection refused')
      return { ok: true, status: 200 }
    })
  })

  afterEach(() => {
    stop()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each(['workspace-only', 'unrestricted'])('starts Ollama in %s mode', async (policy) => {
    state.policy = policy
    const { watchdog, ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(spawn).toHaveBeenCalledWith('ollama serve', expect.anything())
    expect(showMessageBoxSync).not.toHaveBeenCalled()
    expect(ollama()).toMatchObject({ state: 'recovering', recoveryAttempts: 1 })
  })

  it('does not start Ollama in readonly mode, and reports a refusal instead of an attempt', async () => {
    state.policy = 'readonly'
    const { watchdog, ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    expect(spawn).not.toHaveBeenCalled()
    expect(showMessageBoxSync).not.toHaveBeenCalled()
    expect(ollama()).toMatchObject({ state: 'failed', recoveryAttempts: 0 })
    expect(ollama().hint).toMatch(/not allowed in readonly mode/i)
    expect(ollama().refusal).toMatch(/not allowed in readonly mode\. Start it yourself outside arcRelay\./i)
  })

  it('does not start Ollama or show a dialog in ask mode, and reports that approval is needed', async () => {
    state.policy = 'ask'
    const { watchdog, ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    await vi.advanceTimersByTimeAsync(SWEEP_MS * 3)
    expect(spawn).not.toHaveBeenCalled()
    expect(showMessageBoxSync).not.toHaveBeenCalled()
    expect(ollama()).toMatchObject({ state: 'failed', recoveryAttempts: 0 })
    expect(ollama().hint).toMatch(/needs your approval/i)
    expect(appendLog).toHaveBeenCalledTimes(1)
  })

  it('tells the person to start it themselves, because changing the policy does not retry this outage', async () => {
    state.policy = 'ask'
    const { watchdog, ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    expect(ollama().hint).toMatch(/start it yourself/i)
    state.policy = 'workspace-only'
    await vi.advanceTimersByTimeAsync(SWEEP_MS * 2)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('keeps the manual start instructions for a service that has no recovery command', async () => {
    state.policy = 'readonly'
    state.memoryUp = false
    const { watchdog } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    const memory = watchdog.getWatchdogStatus().services.find((s) => s.name === 'arc-memory')!
    expect(memory.hint).toMatch(/uv run arc-serve/)
    expect(memory.refusal).toBeUndefined()
    expect(memory).toMatchObject({ state: 'failed', recoveryAttempts: 0 })
  })

  it('still asks in ask mode when a person starts the action', async () => {
    state.policy = 'ask'
    const { enforceExecutePermission } = await import('../permissions/policy')
    expect(enforceExecutePermission('starting service ollama')).toMatchObject({ permissionDenied: true })
    expect(showMessageBoxSync).toHaveBeenCalledTimes(1)
    showMessageBoxSync.mockReturnValueOnce(0)
    expect(enforceExecutePermission('starting service ollama')).toBeNull()
  })

  it('clears the refusal once Ollama is healthy again', async () => {
    state.policy = 'readonly'
    const { watchdog, ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    expect(ollama().refusal).toBeDefined()
    state.ollamaUp = true
    await vi.advanceTimersByTimeAsync(SWEEP_MS)
    expect(ollama()).toMatchObject({ state: 'healthy', hint: '' })
    expect(ollama().refusal).toBeUndefined()
  })

  it('stops trying after the most attempts the recipe allows, and says so', async () => {
    state.policy = 'workspace-only'
    const { watchdog, ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    expect(spawn).toHaveBeenCalledTimes(1)
    state.ollamaUp = true
    await vi.advanceTimersByTimeAsync(SWEEP_MS)
    state.ollamaUp = false
    await vi.advanceTimersByTimeAsync(SWEEP_MS * SWEEPS_UNTIL_FAILED)
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(ollama()).toMatchObject({ state: 'failed', recoveryAttempts: 1 })
    expect(ollama().hint).toMatch(/max recovery attempts reached/i)
    expect(ollama().refusal).toBeUndefined()
  })

  it('reports a recovered service as healthy to open windows', async () => {
    state.policy = 'workspace-only'
    spawn.mockImplementationOnce(() => {
      state.ollamaUp = true
      return { unref: vi.fn() }
    })
    const pushes: { services: { name: string; state: string; hint: string }[] }[] = []
    const watchdog = await import('./serviceWatchdog')
    watchdog.subscribeWatchdogWindow({ isDestroyed: () => false, webContents: { send: (_: string, status: never) => pushes.push(status) } } as never)
    const { ollama } = await runUntilOllamaFails()
    stop = watchdog.stopWatchdog
    expect(ollama()).toMatchObject({ state: 'healthy', hint: '' })
    expect(pushes.at(-1)!.services.find((s) => s.name === 'ollama')).toMatchObject({ state: 'healthy', hint: '' })
  })
})
