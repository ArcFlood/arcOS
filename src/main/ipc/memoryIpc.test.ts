import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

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

  it('passes on only the expected status fields, coerced to their types', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      running: 1, ingest_running: false, indexed_docs: '12', indexed_chunks: 40, db_size_mb: 2.5, last_indexed: '2026-12-01',
      error: 'injected', success: false, extra: { nested: true },
    }) }))
    expect(await memoryStatus()).toEqual({
      success: true, running: true, ingest_running: false, indexed_docs: 12, indexed_chunks: 40, db_size_mb: 2.5, last_indexed: '2026-12-01',
    })
  })

  it('leaves out status fields the service did not send', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ running: true }) }))
    expect(await memoryStatus()).toEqual({ success: true, running: true })
  })

  it('keeps a failure with no cause as failed', async () => {
    fetchFails()
    expect(await memoryStatus()).toMatchObject({ success: false, error: 'TypeError: fetch failed' })
  })
})

describe('memory:vault-write', () => {
  const vault = fs.mkdtempSync(path.join(os.tmpdir(), 'arcrelay-vault-'))
  const folder = path.join(vault, 'arcos')
  const handlers = new Map<string, (event: unknown, params: unknown) => Promise<{ success: boolean; filePath?: string }>>()
  registerMemoryIpc({ handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain, () => ({ VAULT_PATH: vault }), () => null, () => null)
  const write = (content: string) => handlers.get('memory:vault-write')!({}, {
    conversationId: 'c1', title: 'Trip', createdAt: 0, messages: [{ role: 'user', content }], tags: [], totalCost: 0,
  })
  afterEach(() => { vi.restoreAllMocks(); fs.rmSync(folder, { recursive: true, force: true }) })
  afterAll(() => fs.rmSync(vault, { recursive: true, force: true }))

  it('keeps the newest copy when writes overlap, and leaves no partial file', async () => {
    const results = await Promise.all([write('x'.repeat(5_000_000)), write('second'), write('newest')])
    expect(results.every((result) => result.success)).toBe(true)
    expect(fs.readdirSync(folder)).toEqual([path.basename(results[0].filePath!)])
    expect(fs.readFileSync(results[0].filePath!, 'utf8')).toMatch(/newest$/)
  })

  it('a failed write keeps the previous copy and does not block the next one', async () => {
    const { filePath } = await write('first')
    vi.spyOn(fs.promises, 'writeFile').mockRejectedValueOnce(new Error('disk full'))
    const failed = write('second')
    expect(await failed).toMatchObject({ success: false, error: 'Error: disk full' })
    expect(fs.readFileSync(filePath!, 'utf8')).toMatch(/first$/)
    expect(await write('third')).toMatchObject({ success: true })
  })
})
