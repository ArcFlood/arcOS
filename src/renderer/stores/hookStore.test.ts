import { beforeEach, expect, it, vi } from 'vitest'
import { useHookStore } from './hookStore'

const listen = async (hookGetRegistry: () => Promise<unknown>) => {
  vi.stubGlobal('window', { electron: { hookGetRegistry } })
  const stop = useHookStore.getState().startListening()
  await new Promise((resolve) => setTimeout(resolve))
  stop()
  return useHookStore.getState().registryLoad
}

beforeEach(() => useHookStore.setState({ isListening: false, registeredHooks: [], registryLoad: { state: 'loading' } }))

it('records a registry read that answers with an error as failed, with its reason', async () => {
  expect(await listen(async () => ({ success: false, error: 'no registry' }))).toEqual({ state: 'failed', error: 'no registry' })
})

it('records a registry read that throws as failed, with its message', async () => {
  expect(await listen(() => Promise.reject(new Error('IPC gone')))).toEqual({ state: 'failed', error: 'IPC gone' })
})

it('records a registry read as ok once it answers, even with no hooks', async () => {
  expect(await listen(async () => ({ success: true, hooks: [] }))).toEqual({ state: 'ok' })
})
