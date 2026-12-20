import { EventEmitter } from 'events'
import { PassThrough } from 'stream'
import type { IpcMain } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

const settings = new Map([['claude-api-key', 'enc:abc'], ['app-settings', '{}']])
vi.mock('../database/operations', () => ({
  getSetting: (key: string) => settings.get(key) ?? null,
  setSetting: (key: string, value: string) => { settings.set(key, value) },
}))
vi.mock('electron', () => ({ safeStorage: {}, shell: {} }))
const spawn = vi.hoisted(() => vi.fn())
vi.mock('child_process', async (original) => ({ ...await original<object>(), spawn }))
vi.mock('../logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

vi.mock('../sessionHistory', () => ({ writeSessionSummary: () => '/tmp/summary.md' }))

import { registerDatabaseIpc } from './databaseIpc'
import { registerFabricIpc } from './fabricIpc'
import { registerHistoryIpc } from './historyIpc'
import { registerModelStreamingIpc } from './modelStreamingIpc'

type Handler = (event: unknown, ...args: unknown[]) => unknown
function collect(register: (ipcMain: IpcMain) => void): Map<string, Handler> {
  const handlers = new Map<string, Handler>()
  register({ handle: (name: string, handler: Handler) => handlers.set(name, handler) } as unknown as IpcMain)
  return handlers
}

describe('settings IPC', () => {
  const handlers = collect(registerDatabaseIpc)

  it('does not let the renderer read or replace the Claude key', () => {
    expect(handlers.get('db:settings:get')!({}, 'claude-api-key')).toMatchObject({ success: false })
    expect(handlers.get('db:settings:get')!({}, ' claude-api-key ')).toMatchObject({ success: false })
    expect(handlers.get('db:settings:set')!({}, 'claude-api-key', 'x')).toMatchObject({ success: false })
    expect(settings.get('claude-api-key')).toBe('enc:abc')
  })

  it('still serves normal settings', () => {
    expect(handlers.get('db:settings:get')!({}, 'app-settings')).toEqual({ success: true, value: '{}' })
  })
})

describe('ollama-stream-start', () => {
  afterEach(() => vi.unstubAllGlobals())

  const run = async (fetchMock: typeof fetch) => {
    vi.stubGlobal('fetch', fetchMock)
    const send = vi.fn()
    const handlers = collect((ipcMain) => registerModelStreamingIpc(ipcMain, new Map(), () => '', () => null))
    await handlers.get('ollama-stream-start')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', model: 'qwen2.5-coder', messages: [], numCtx: 8192 },
    )
    return send.mock.calls.map(([, data]) => data as { type: string })
  }

  it('retries without thinking when the model does not support it', async () => {
    const bodies: Array<{ think?: boolean; options?: { num_ctx: number } }> = []
    const events = await run((async (_url: string, init: RequestInit) => {
      const body = JSON.parse(init.body as string)
      bodies.push(body)
      return body.think
        ? new Response('{"error":"\\"qwen2.5-coder\\" does not support thinking"}', { status: 400 })
        : new Response('{"message":{"content":"hi"},"done":true}\n')
    }) as typeof fetch)

    expect(events.at(-1)).toMatchObject({ type: 'done', fullText: 'hi' })
    expect(bodies).toHaveLength(2)
    expect(bodies[1].options).toEqual({ num_ctx: 8192 })
  })

  it('does not retry other errors', async () => {
    const fetchMock = vi.fn(async () => new Response('model not found', { status: 404 }))
    const events = await run(fetchMock as unknown as typeof fetch)
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(events).toEqual([expect.objectContaining({ type: 'error' })])
  })
})

describe('session:write-summary', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('calls Claude only when the renderer allows a paid call', async () => {
    const fetchMock = vi.fn(async () => new Response('{}'))
    vi.stubGlobal('fetch', fetchMock)
    const handlers = collect((ipcMain) => registerHistoryIpc(ipcMain, () => 'sk-test', () => null))
    const save = (allowCloud: boolean) =>
      handlers.get('session:write-summary')!({}, { data: { messages: [] }, allowCloud })

    expect(await save(false)).toMatchObject({ success: true })
    expect(fetchMock).not.toHaveBeenCalled()
    await save(true)
    expect(fetchMock).toHaveBeenCalledOnce()
  })
})

describe('fabric-run-pattern', () => {
  it('reports a failed run as an error, never as a result', async () => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
    })
    spawn.mockReturnValue(child)
    const send = vi.fn()
    const handlers = collect((ipcMain) => registerFabricIpc(ipcMain, new Map()))
    const run = handlers.get('fabric-run-pattern')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', pattern: 'summarize', input: 'text' },
    )
    child.stderr.emit('data', 'no vendor for model')
    child.emit('close', 1)
    await run

    const events = send.mock.calls.map(([, data]) => data as { type: string })
    expect(events.at(-1)).toMatchObject({ type: 'error', error: expect.stringContaining('no vendor') })
    expect(events.some((event) => event.type === 'done')).toBe(false)
  })
})
