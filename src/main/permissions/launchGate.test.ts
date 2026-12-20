import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { PassThrough } from 'stream'
import type { IpcMain } from 'electron'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const policy = vi.hoisted(() => ({ value: 'workspace-only' }))
vi.mock('../database/operations', () => ({
  getSetting: () => JSON.stringify({ permissionPolicy: policy.value }),
  setSetting: vi.fn(),
}))
const showMessageBoxSync = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({ app: { getAppPath: () => '/app', getPath: () => '/app' }, dialog: { showMessageBoxSync }, shell: {} }))
vi.mock('../logger', () => ({ appendLog: vi.fn(), log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
const spawn = vi.hoisted(() => vi.fn())
vi.mock('child_process', async (original) => ({ ...await original<object>(), spawn }))

import { registerFabricIpc } from '../ipc/fabricIpc'
import { registerRuntimeStatusIpc } from '../ipc/runtimeStatusIpc'
import { enforceExecutePermission } from './policy'

const ALLOW = 0
const DENY = 1
const analysis = { summary: 's', intent: 'i', workflow: 'w', reasoning: 'r' }
const gatewayReplies: Record<string, object> = {
  'chat.send': { runId: 'run-1' },
  'agent.wait': { status: 'ok' },
  'chat.history': { messages: [{ role: 'assistant', content: JSON.stringify(analysis) }] },
}

type Handler = (event: unknown, params: unknown) => Promise<unknown>
const handlers = new Map<string, Handler>()
const ipcMain = { handle: (name: string, handler: Handler) => handlers.set(name, handler) } as unknown as IpcMain
const activeStreams = new Map<string, AbortController>()

let home: string
beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'arcos-launch-gate-'))
  vi.stubEnv('HOME', home)
  const write = (file: string, content = '') => {
    fs.mkdirSync(path.dirname(path.join(home, file)), { recursive: true })
    fs.writeFileSync(path.join(home, file), content)
  }
  write('.openclaw/openclaw.json', '{"gateway":{"auth":{"token":"test-token"}}}')
  write('.nvm/versions/node/v22.0.0/bin/node')
  write('.nvm/versions/node/v22.0.0/lib/node_modules/openclaw/openclaw.mjs')

  registerFabricIpc(ipcMain, activeStreams, enforceExecutePermission)
  registerRuntimeStatusIpc(ipcMain, {
    appPath: '/app',
    getCodingRuntimePaths: () => ({ appPath: '/app', dirname: '/app', cwd: '/app', environment: 'development' }),
    findOpenClawRuntime: () => { throw new Error('unused') },
    enforceExecutePermission,
  })
})
afterAll(() => {
  vi.unstubAllEnvs()
  fs.rmSync(home, { recursive: true, force: true })
})

beforeEach(() => {
  showMessageBoxSync.mockReset()
  spawn.mockReset()
  spawn.mockImplementation((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), kill: vi.fn(),
    })
    setImmediate(() => {
      child.stdout.emit('data', args[1] === 'gateway' ? JSON.stringify(gatewayReplies[args[3]]) : 'fabric output')
      child.emit('close', 0)
    })
    return child
  })
})

async function runFabric() {
  const send = vi.fn()
  await handlers.get('fabric-run-pattern')!(
    { sender: { isDestroyed: () => false, send } },
    { streamId: 's', pattern: 'summarize', input: 'text' },
  )
  return send.mock.calls.map(([channel, data]) => ({ channel, ...data as { type: string; error?: string } }))
}
const analyze = () => handlers.get('openclaw:analyze')!({}, {
  conversationId: 'c', prompt: 'p', conversationSection: '', memorySection: '', pluginSummary: '',
})

const cases = [
  { mode: 'readonly', answer: undefined, dialogs: 0, launches: false },
  { mode: 'workspace-only', answer: undefined, dialogs: 0, launches: true },
  { mode: 'ask', answer: ALLOW, dialogs: 1, launches: true },
  { mode: 'ask', answer: DENY, dialogs: 1, launches: false },
  { mode: 'unrestricted', answer: undefined, dialogs: 0, launches: true },
]

describe.each(cases)('policy $mode, dialog answer $answer', ({ mode, answer, dialogs, launches }) => {
  beforeEach(() => {
    policy.value = mode
    showMessageBoxSync.mockReturnValue(answer)
  })

  it(`${launches ? 'runs' : 'does not run'} a Fabric pattern`, async () => {
    const events = await runFabric()
    expect(spawn).toHaveBeenCalledTimes(launches ? 1 : 0)
    expect(showMessageBoxSync).toHaveBeenCalledTimes(dialogs)
    // The renderer waits for a final stream event, so a refusal must arrive as one.
    expect(events.at(-1)).toMatchObject(launches
      ? { channel: 'stream-s', type: 'done' }
      : { channel: 'stream-s', type: 'error', error: expect.stringContaining('Permission Policy') })
    expect(activeStreams.size).toBe(0)
  })

  it(`${launches ? 'runs' : 'does not run'} an OpenClaw analysis`, async () => {
    const result = await analyze()
    expect(showMessageBoxSync).toHaveBeenCalledTimes(dialogs)
    if (launches) {
      expect(result).toMatchObject({ success: true, analysis })
    } else {
      expect(spawn).not.toHaveBeenCalled()
      expect(result).toMatchObject({ success: false, error: expect.stringContaining('Permission Policy') })
    }
  })
})

it('asks again for every launch in ask mode', async () => {
  policy.value = 'ask'
  showMessageBoxSync.mockReturnValue(ALLOW)
  await runFabric()
  await runFabric()
  await analyze()
  await analyze()
  expect(showMessageBoxSync).toHaveBeenCalledTimes(4)
})
