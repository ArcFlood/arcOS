import { afterEach, describe, expect, it, vi } from 'vitest'
import { getMemoryStatus } from './memoryService'

const status = (result: unknown) => vi.stubGlobal('window', { electron: { memoryStatus: async () => result } })

afterEach(() => { vi.unstubAllGlobals() })

describe('getMemoryStatus', () => {
  it('reads running:false as offline, not as a failed check', async () => {
    status({ success: true, running: false })
    const result = await getMemoryStatus()
    expect(result.running).toBe(false)
    expect(result.error).toBeUndefined()
  })

  it('reads a status reply as running', async () => {
    status({ success: true, indexed_docs: 3 })
    expect(await getMemoryStatus()).toMatchObject({ running: true, indexed_docs: 3 })
  })

  it('keeps a failed check as failed', async () => {
    status({ success: false, error: 'boom' })
    expect(await getMemoryStatus()).toMatchObject({ running: false, error: 'boom' })
  })
})
