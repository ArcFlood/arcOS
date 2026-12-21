import { beforeEach, expect, it, vi } from 'vitest'
import type { AsyncCommandResult } from './commandRunner'

const ismc = vi.fn<() => AsyncCommandResult | Promise<AsyncCommandResult>>()
vi.mock('./commandRunner', () => ({
  runCommandAsync: vi.fn(async (command: string) => (/ismc$/i.test(command) ? ismc() : { success: false, stdout: '', stderr: '' })),
}))
const { getHestiaSystemMetrics } = await import('./hestiaMetrics')
const sensors = async () => (await getHestiaSystemMetrics('/no/such/project')).sensors

beforeEach(() => ismc.mockReset())

it('says sensors are missing when no iSMC could start', async () => {
  ismc.mockReturnValue({ success: false, stdout: '', stderr: '', error: 'spawn iSMC ENOENT', code: 'ENOENT' })
  expect(await sensors()).toMatchObject({ available: false, reason: 'missing' })
})

it('says sensors failed when iSMC is installed but errors', async () => {
  ismc.mockReturnValue({ success: false, stdout: '', stderr: 'SMC open failed', code: 1 })
  const result = await sensors()
  expect(result).toMatchObject({ available: false, reason: 'error' })
  expect(result.detail).toMatch(/SMC open failed/)
})

it('gives no reason when readings arrive', async () => {
  ismc.mockReturnValue({ success: true, stdout: JSON.stringify({ Temperature: { CPU: { quantity: 50 } } }), stderr: '' })
  const result = await sensors()
  expect(result.available).toBe(true)
  expect(result.reason).toBeUndefined()
})

it('says missing again once iSMC is gone after a sample where it failed', async () => {
  ismc.mockReturnValue({ success: false, stdout: '', stderr: 'SMC open failed', code: 1 })
  expect(await sensors()).toMatchObject({ reason: 'error' })
  ismc.mockReturnValue({ success: false, stdout: '', stderr: '', error: 'spawn iSMC ENOENT', code: 'ENOENT' })
  const result = await sensors()
  expect(result).toMatchObject({ available: false, reason: 'missing' })
  expect(result.detail).not.toMatch(/SMC open failed/)
})

it('says failed, not missing, when iSMC starts but gives no readings', async () => {
  ismc.mockReturnValue({ success: true, stdout: '{}', stderr: '' })
  const result = await sensors()
  expect(result).toMatchObject({ available: false, reason: 'error' })
  expect(result.detail).toMatch(/installed but unavailable: it returned no readings/)
})

it('keeps a failed install as failed when another sample overlaps it', async () => {
  const missing: AsyncCommandResult = { success: false, stdout: '', stderr: '', error: 'spawn iSMC ENOENT', code: 'ENOENT' }
  let release!: (result: AsyncCommandResult) => void
  ismc.mockReturnValue(missing)
  ismc
    .mockReturnValueOnce({ success: false, stdout: '', stderr: 'SMC open failed', code: 1 })
    .mockReturnValueOnce(new Promise((resolve) => { release = resolve }))
  const first = sensors()
  await vi.waitFor(() => expect(ismc).toHaveBeenCalledTimes(2))
  expect(await sensors()).toMatchObject({ reason: 'missing' })
  release(missing)
  const result = await first
  expect(result).toMatchObject({ available: false, reason: 'error' })
  expect(result.detail).toMatch(/SMC open failed/)
})
