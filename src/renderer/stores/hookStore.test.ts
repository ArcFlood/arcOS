import { beforeEach, expect, it, vi } from 'vitest'
import { useHookStore } from './hookStore'

const ok = async () => ({ success: true })
const listenAll = async (electron: Record<string, (() => Promise<unknown>) | undefined>) => {
  vi.stubGlobal('window', { electron: { hookGetRegistry: ok, hookGetRecent: ok, hookGetStats: ok, ...electron } })
  const stop = useHookStore.getState().startListening()
  await new Promise((resolve) => setTimeout(resolve))
  stop()
  return useHookStore.getState()
}
const listen = async (hookGetRegistry: (() => Promise<unknown>) | undefined) => (await listenAll({ hookGetRegistry })).registryLoad

beforeEach(() => useHookStore.setState({ isListening: false, registeredHooks: [], registryLoad: { state: 'loading' }, logLoad: { state: 'loading' } }))

it('records a registry read that answers with an error as failed, with its reason', async () => {
  expect(await listen(async () => ({ success: false, error: 'no registry' }))).toEqual({ state: 'failed', error: 'no registry' })
})

it('records a registry read that throws as failed, with its message', async () => {
  expect(await listen(() => Promise.reject(new Error('IPC gone')))).toEqual({ state: 'failed', error: 'IPC gone' })
})

it('records a registry read as ok once it answers, even with no hooks', async () => {
  expect(await listen(async () => ({ success: true, hooks: [] }))).toEqual({ state: 'ok' })
})

it('records a hook log read that throws as failed, with its message', async () => {
  expect((await listenAll({ hookGetRecent: () => Promise.reject(new Error('log gone')) })).logLoad).toEqual({ state: 'failed', error: 'log gone' })
})

it('records a hook stats read that answers with an error as failed, with its reason', async () => {
  expect((await listenAll({ hookGetStats: async () => ({ success: false, error: 'stats unreadable' }) })).logLoad).toEqual({ state: 'failed', error: 'stats unreadable' })
})

it('records the hook log as ok once both events and stats answer', async () => {
  const state = await listenAll({ hookGetRecent: async () => ({ success: true, events: [] }), hookGetStats: async () => ({ success: true, stats: { totalEvents: 0, byType: {}, byStatus: {}, recentFailures: 0 } }) })
  expect(state.logLoad).toEqual({ state: 'ok' })
})

it('records a build with no hook stats reader as a failed log, without throwing', async () => {
  expect((await listenAll({ hookGetStats: undefined })).logLoad).toEqual({ state: 'failed', error: 'This build has no hook log' })
})

it('records a build with no hook registry reader as a failed registry, without throwing', async () => {
  expect(await listen(undefined)).toEqual({ state: 'failed', error: 'This build has no hook registry' })
})
