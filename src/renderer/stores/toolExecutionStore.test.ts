import { beforeEach, expect, it, vi } from 'vitest'
import { useToolExecutionStore } from './toolExecutionStore'

const fabricListPatterns = vi.fn()

beforeEach(() => {
  vi.stubGlobal('window', { electron: { fabricListPatterns } })
  useToolExecutionStore.setState({ patterns: [], loadingPatterns: false, patternsAreSample: false })
})

it('marks the built-in list as a sample when Fabric returns no patterns', async () => {
  fabricListPatterns.mockResolvedValue({ success: false, patterns: [], error: 'fabric: command not found' })
  await useToolExecutionStore.getState().loadPatterns()
  expect(useToolExecutionStore.getState().patterns.length).toBeGreaterThan(0)
  expect(useToolExecutionStore.getState().patternsAreSample).toBe(true)
})

it('clears the sample mark once Fabric lists its own patterns', async () => {
  useToolExecutionStore.setState({ patternsAreSample: true })
  fabricListPatterns.mockResolvedValue({ success: true, patterns: ['summarize'] })
  await useToolExecutionStore.getState().loadPatterns()
  expect(useToolExecutionStore.getState()).toMatchObject({ patterns: ['summarize'], patternsAreSample: false })
})
