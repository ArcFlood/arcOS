import type { IpcMain } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ shell: {} }))

import { registerMemoryIpc } from './memoryIpc'

function memoryStatus() {
  const handlers = new Map<string, () => unknown>()
  registerMemoryIpc({ handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain, () => ({}), () => null, () => null)
  return handlers.get('memory-status')!()
}

const fetchFails = (code?: string) =>
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(Object.assign(new TypeError('fetch failed'), { cause: code ? Object.assign(new Error(code), { code }) : undefined })))

afterEach(() => { vi.unstubAllGlobals() })

describe('memory-status', () => {
  it('reads a refused connection as ARC-Memory not running', async () => {
    fetchFails('ECONNREFUSED')
    expect(await memoryStatus()).toEqual({ success: true, running: false })
  })

  it('keeps any other failure as failed, with its cause code', async () => {
    fetchFails('ETIMEDOUT')
    const result = await memoryStatus() as { success: boolean; error: string }
    expect(result.success).toBe(false)
    expect(result.error).toContain('fetch failed')
    expect(result.error).toContain('ETIMEDOUT')
  })

  it('keeps a failure with no cause as failed', async () => {
    fetchFails()
    expect(await memoryStatus()).toMatchObject({ success: false, error: 'TypeError: fetch failed' })
  })
})
