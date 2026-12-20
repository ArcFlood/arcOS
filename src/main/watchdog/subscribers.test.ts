import { afterEach, expect, it, vi } from 'vitest'
import { registerWatchdogIpc } from '../ipc/watchdogIpc'
import { startWatchdog, stopWatchdog, WatchdogStatus } from './serviceWatchdog'

vi.mock('electron', () => ({ BrowserWindow: { fromWebContents: (sender: { window: unknown }) => sender.window } }))
vi.mock('../logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../hooks/hookRegistry', () => ({ ingestHookEvent: vi.fn() }))
vi.mock('./recoveryRecipes', () => ({
  getRecipeForService: (name: string) => (name === 'ollama' ? { maxAttempts: 1, hint: 'Starting' } : undefined),
  executeRecovery: () => ({ launched: true }),
}))

const handlers = new Map<string, (event: unknown) => unknown>()
registerWatchdogIpc({ handle: (channel: string, handler: (event: unknown) => unknown) => handlers.set(channel, handler) } as never)

function openWindow() {
  const pushes: WatchdogStatus[] = []
  const window = { destroyed: false, isDestroyed: () => window.destroyed, webContents: { send: (_channel: string, status: WatchdogStatus) => pushes.push(status) } }
  const call = (channel: string) => handlers.get(channel)?.({ sender: { window } })
  return { window, pushes, call }
}

afterEach(() => {
  stopWatchdog()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('keeps updating a window after one of its panels closes, and a window opened later', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async () => new Response('{}'))
  const first = openWindow()
  first.call('watchdog:subscribe')
  first.call('watchdog:subscribe')
  first.call('watchdog:unsubscribe')
  startWatchdog()
  await vi.advanceTimersByTimeAsync(1)
  expect(first.pushes).toHaveLength(1)

  first.window.destroyed = true
  const second = openWindow()
  second.call('watchdog:subscribe')
  await vi.advanceTimersByTimeAsync(30_000)
  expect(first.pushes).toHaveLength(1)
  expect(second.pushes).toHaveLength(1)
})

it('tells windows that a restart has begun, without waiting for its result', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', () => Promise.reject(new Error('refused')))
  const { pushes, call } = openWindow()
  call('watchdog:subscribe')
  startWatchdog()
  await vi.advanceTimersByTimeAsync(91_000)
  expect(pushes.at(-1)?.services[0]).toMatchObject({ name: 'ollama', state: 'recovering' })
})
