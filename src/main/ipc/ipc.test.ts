import { EventEmitter } from 'events'
import http from 'http'
import type { AddressInfo } from 'net'
import { PassThrough } from 'stream'
import type { IpcMain } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const settings = new Map([['claude-api-key', 'enc:abc'], ['app-settings', '{}']])
vi.mock('../database/operations', () => ({
  getSetting: (key: string) => settings.get(key) ?? null,
  setSetting: (key: string, value: string) => { settings.set(key, value) },
}))
const showMessageBox = vi.hoisted(() => vi.fn())
const openPath = vi.hoisted(() => vi.fn(async () => ''))
vi.mock('electron', () => ({ app: { getAppPath: () => '/app', getPath: () => '/app' }, dialog: { showMessageBox }, safeStorage: {}, shell: { openPath } }))
const spawn = vi.hoisted(() => vi.fn())
vi.mock('child_process', async (original) => ({ ...await original<object>(), spawn }))
vi.mock('../logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))

vi.mock('../sessionHistory', () => ({ writeSessionSummary: () => '/tmp/summary.md' }))

import { registerDatabaseIpc } from './databaseIpc'
import { registerFabricIpc } from './fabricIpc'
import { registerHistoryIpc } from './historyIpc'
import { registerModelStreamingIpc } from './modelStreamingIpc'
import { registerRuntimeStatusIpc } from './runtimeStatusIpc'
import { registerWindowIpc } from './windowIpc'
import { getRegisteredHooks } from '../hooks/hookRegistry'
import { getOpenClawServiceInfo } from '../integrations/openclaw/runtime'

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
    expect(handlers.get('db:settings:get')!({}, 'app-settings')).toMatchObject({ success: true, value: '{}' })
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

  it('reports an error Ollama sends after some tokens and stops', async () => {
    const events = await run((async () => new Response(
      '{"message":{"content":"par"}}\n{"error":"model runner crashed"}\n{"message":{"content":"x"},"done":true}\n',
    )) as typeof fetch)
    expect(events).toEqual([{ type: 'token', token: 'par' }, { type: 'error', error: 'model runner crashed' }])
  })

  it('reports a final error line that has no newline', async () => {
    const events = await run((async () => new Response('{"error":"model runner crashed"}')) as typeof fetch)
    expect(events).toEqual([{ type: 'error', error: 'model runner crashed' }])
  })

  it('finishes on a final done line that has no newline', async () => {
    const events = await run((async () => new Response(
      '{"message":{"content":"he"}}\n{"message":{"content":"y"},"done":true,"eval_count":2}',
    )) as typeof fetch)
    expect(events).toEqual([
      { type: 'token', token: 'he' },
      { type: 'token', token: 'y' },
      { type: 'done', fullText: 'hey', evalTokens: 2 },
    ])
  })

  it('keeps the text when the stream ends after tokens but before done', async () => {
    const events = await run((async () => new Response('{"message":{"content":"hi"}}\n')) as typeof fetch)
    expect(events).toEqual([{ type: 'token', token: 'hi' }, { type: 'done', fullText: 'hi' }])
  })

  it('reports an error when the stream ends without tokens', async () => {
    const events = await run((async () => new Response('{"message":{"thinking":"hmm"}}\nnot json\n')) as typeof fetch)
    expect(events).toEqual([
      { type: 'thinking', token: 'hmm' },
      { type: 'error', error: expect.stringContaining('without returning any tokens') },
    ])
  })

  it('stops quietly when the user aborts it', async () => {
    let signal!: AbortSignal
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      signal = init.signal!
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"message":{"content":"hi"}}\n'))
          signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')))
        },
      }))
    })
    const send = vi.fn()
    const streams = new Map<string, AbortController>()
    const handlers = collect((ipcMain) => registerModelStreamingIpc(ipcMain, streams, () => '', () => null))
    const chatting = handlers.get('ollama-stream-start')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', model: 'qwen2.5-coder', messages: [], numCtx: 8192 },
    )
    while (send.mock.calls.length === 0) await new Promise((resolve) => { setImmediate(resolve) })
    expect(handlers.get('stream-abort')!({}, 's')).toEqual({ abortedCount: 1 })
    await chatting
    expect(signal.aborted).toBe(true)
    expect(send.mock.calls.map(([, data]) => (data as { type: string }).type)).toEqual(['token'])
    expect(streams.size).toBe(0)
  })
})

describe('ollama-pull-model', () => {
  afterEach(() => vi.unstubAllGlobals())

  const pull = async (...chunks: string[]) => {
    const body = new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        controller.close()
      },
    })
    vi.stubGlobal('fetch', async () => new Response(body))
    const send = vi.fn()
    const handlers = collect((ipcMain) => registerModelStreamingIpc(ipcMain, new Map(), () => '', () => null))
    await handlers.get('ollama-pull-model')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', modelName: 'missing' },
    )
    return send.mock.calls.map(([, data]) => data as object)
  }
  const failed = { type: 'error', error: 'pull model manifest: file does not exist' }

  it('reports an error sent inside a successful response and stops', async () => {
    expect(await pull('{"error":"pull model manifest: file does not exist"}\n{"status":"success"}\n')).toEqual([failed])
  })

  it('reports an error line split across chunks', async () => {
    expect(await pull('{"error":"pull model mani', 'fest: file does not exist"}\n')).toEqual([failed])
  })

  it('reports a final error line that has no newline', async () => {
    expect(await pull('{"error":"pull model manifest: file does not exist"}')).toEqual([failed])
  })

  it('keeps a progress line split across chunks', async () => {
    expect(await pull('{"status":"pulling","total":10,"comp', 'leted":5}\n{"status":"success"}\n')).toEqual([
      { type: 'progress', status: 'pulling', total: 10, completed: 5 },
      { type: 'done' },
    ])
  })

  it('reports an error when the download ends without success', async () => {
    expect(await pull('{"status":"pulling","total":10,"completed":5}\n')).toEqual([
      { type: 'progress', status: 'pulling', total: 10, completed: 5 },
      { type: 'error', error: expect.stringContaining('ended before') },
    ])
  })

  it('does not call a finished layer or a status line done before Ollama says success', async () => {
    expect(await pull('{"status":"pulling","total":10,"completed":10}\n{"status":"verifying sha256 digest"}\n')).toEqual([
      { type: 'progress', status: 'pulling', total: 10, completed: 10 },
      { type: 'progress', status: 'verifying sha256 digest', total: undefined, completed: undefined },
      { type: 'error', error: expect.stringContaining('ended before') },
    ])
  })

  it('ends a download the permission policy refuses with the refusal, without asking Ollama', async () => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const send = vi.fn()
    const streams = new Map<string, AbortController>()
    const handlers = collect((ipcMain) => registerModelStreamingIpc(ipcMain, streams, () => '', () => ({ error: 'Blocked by the permission policy.' })))
    await handlers.get('ollama-pull-model')!({ sender: { isDestroyed: () => false, send } }, { streamId: 's', modelName: 'big' })
    expect(send.mock.calls).toEqual([['stream-s', { type: 'error', error: 'Blocked by the permission policy.' }]])
    expect(fetch).not.toHaveBeenCalled()
    expect(streams.size).toBe(0)
  })

  it('stops a download quietly when the user aborts it', async () => {
    let signal!: AbortSignal
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      signal = init.signal!
      return new Response(new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"status":"pulling","total":10,"completed":5}\n'))
          signal.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')))
        },
      }))
    })
    const send = vi.fn()
    const streams = new Map<string, AbortController>()
    const handlers = collect((ipcMain) => registerModelStreamingIpc(ipcMain, streams, () => '', () => null))
    const pulling = handlers.get('ollama-pull-model')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', modelName: 'big' },
    )
    while (send.mock.calls.length === 0) await new Promise((resolve) => { setImmediate(resolve) })
    expect(handlers.get('stream-abort')!({}, 's')).toEqual({ abortedCount: 1 })
    await pulling
    expect(signal.aborted).toBe(true)
    expect(send.mock.calls.map(([, data]) => (data as { type: string }).type)).toEqual(['progress'])
    expect(streams.size).toBe(0)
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
    const handlers = collect((ipcMain) => registerFabricIpc(ipcMain, new Map(), () => null))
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

describe('claude-stream-start', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  // A real socket, so the test proves that the timeout really ends a stalled request.
  const run = async (respond: (res: http.ServerResponse) => void, drive: (send: ReturnType<typeof vi.fn>, streams: Map<string, AbortController>) => Promise<void>) => {
    const server = http.createServer((_req, res) => respond(res))
    await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
    const { port } = server.address() as AddressInfo
    const realFetch = fetch
    vi.stubGlobal('fetch', (_url: string, init: RequestInit) => realFetch(`http://127.0.0.1:${port}`, init))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const send = vi.fn()
    const activeStreams = new Map<string, AbortController>()
    const handlers = collect((ipcMain) => registerModelStreamingIpc(ipcMain, activeStreams, () => 'sk-test', () => null))
    const finished = handlers.get('claude-stream-start')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', model: 'm', systemPrompt: '', messages: [] },
    )
    try {
      await drive(send, activeStreams)
      await finished
    } finally {
      server.closeAllConnections()
      server.close()
    }
    expect(activeStreams.size).toBe(0)
    return send.mock.calls.map(([, data]) => data as { type: string; error?: string })
  }
  const token = 'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"a"}}\n\n'
  const until = async (ready: () => boolean) => {
    while (!ready()) await new Promise((resolve) => { setImmediate(resolve) })
  }

  it('reports an error when Claude never answers', async () => {
    let requested = false
    const events = await run(() => { requested = true }, async () => {
      await until(() => requested)
      vi.advanceTimersByTime(90_000)
    })
    expect(events).toEqual([{ type: 'error', error: expect.stringContaining('timed out') }])
  }, 2_000)

  it('reports an error when the stream goes silent', async () => {
    const events = await run((res) => { res.write(token) }, async (send) => {
      await until(() => send.mock.calls.length === 1)
      vi.advanceTimersByTime(90_000)
    })
    expect(events.map((event) => event.type)).toEqual(['token', 'error'])
  }, 2_000)

  it('reports no error when the user stops the stream', async () => {
    const events = await run((res) => { res.write(token) }, async (send, streams) => {
      await until(() => send.mock.calls.length === 1)
      streams.get('s')!.abort()
    })
    expect(events.map((event) => event.type)).toEqual(['token'])
  }, 2_000)

  it('lets a long answer finish while data keeps arriving', async () => {
    let res!: http.ServerResponse
    const events = await run((response) => { res = response; res.write(token) }, async (send) => {
      for (let received = 1; received <= 3; received += 1) {
        await until(() => send.mock.calls.length === received)
        vi.advanceTimersByTime(60_000)
        res.write(token)
      }
      res.end('data: {"type":"message_stop"}\n\n')
    })
    expect(events.at(-1)).toMatchObject({ type: 'done', fullText: 'aaaa' })
  }, 2_000)
})

describe('app-close:choose-terminal-action', () => {
  it('stops the close countdown before it waits for the user', () => {
    showMessageBox.mockReturnValue(new Promise(() => {}))
    const acknowledgeClose = vi.fn()
    const handlers = collect((ipcMain) => registerWindowIpc(ipcMain, {
      getMainWindow: () => ({ isDestroyed: () => false }) as never,
      acknowledgeClose,
      continueClose: vi.fn(), cancelClose: vi.fn(), detachPanel: vi.fn(), redockPanel: vi.fn(), syncDetachedPanels: vi.fn(),
    }))
    void handlers.get('app-close:choose-terminal-action')!({}, { terminalCount: 1 })
    expect(showMessageBox).toHaveBeenCalledOnce()
    expect(acknowledgeClose).toHaveBeenCalledOnce()
  })
})

describe('open-path', () => {
  // Finding the active repository runs the real git.
  beforeEach(async () => {
    spawn.mockImplementation((await vi.importActual<typeof import('child_process')>('child_process')).spawn)
  })
  const info = getOpenClawServiceInfo()
  const open = (target: unknown, denied: unknown = null) => {
    openPath.mockClear()
    const handlers = collect((ipcMain) => registerRuntimeStatusIpc(ipcMain, {
      appPath: process.cwd(),
      getCodingRuntimePaths: () => ({
        appPath: process.cwd(), dirname: process.cwd(), cwd: process.cwd(), environment: 'development',
      }),
      findOpenClawRuntime: () => { throw new Error('unused') },
      enforceExecutePermission: () => denied,
      enforceRunPermission: () => null,
      enforceAutomaticWritePermission: () => null,
    }))
    return handlers.get('open-path')!({}, target)
  }

  it.each([info.workspacePath, info.logsPath, info.configPath, process.cwd(), getRegisteredHooks()[0].sourceFile!])(
    'opens %s, which the app shows as a link', async (target) => {
      expect(await open(target)).toMatchObject({ success: true })
      expect(openPath).toHaveBeenCalledWith(target)
    })

  it.each(['/System/Applications/Calculator.app', `${info.workspacePath}/evil.command`, `${info.workspacePath}/../..`, 42])(
    'refuses %s', async (target) => {
      expect(await open(target)).toMatchObject({ success: false })
      expect(openPath).not.toHaveBeenCalled()
    })

  it('reports the error when the system cannot open the path', async () => {
    openPath.mockResolvedValueOnce('No such file')
    expect(await open(info.logsPath)).toEqual({ success: false, error: 'No such file' })
  })

  it('obeys the permission policy', async () => {
    const denied = { success: false, permissionDenied: true }
    expect(await open(info.logsPath, denied)).toEqual(denied)
    expect(openPath).not.toHaveBeenCalled()
  })
})
