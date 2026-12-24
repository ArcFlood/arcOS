import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import { PassThrough } from 'stream'
import type { IpcMain } from 'electron'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The log is under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-chain-`)
  process.env.HOME = dir
  return dir
})
const settings = vi.hoisted(() => new Map<string, string>())
const showMessageBoxSync = vi.hoisted(() => vi.fn())
const spawn = vi.hoisted(() => vi.fn())
const analyzeWithOpenClaw = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { getAppPath: () => home, getPath: () => home },
  BrowserWindow: {},
  dialog: {
    // The person always confirms a policy change here, so these tests count only the other dialogs.
    showMessageBoxSync: (options: { title: string }) =>
      options.title === 'arcRelay Permission Policy' ? 1 : showMessageBoxSync(options),
  },
  safeStorage: {},
  shell: {},
}))
vi.mock('../database/operations', () => ({
  getSetting: (key: string) => settings.get(key) ?? null,
  setSetting: (key: string, value: string) => { settings.set(key, value) },
}))
vi.mock('child_process', async (original) => ({ ...await original<object>(), spawn }))
vi.mock('../integrations/openclaw/analysis', () => ({ analyzeWithOpenClaw }))

import { registerDatabaseIpc } from '../ipc/databaseIpc'
import { registerFabricIpc } from '../ipc/fabricIpc'
import { registerRuntimeStatusIpc } from '../ipc/runtimeStatusIpc'
import { clearLog, getLogEntries } from '../logger'
import { enforceAutomaticWritePermission, enforceExecutePermission, enforceRunPermission } from './policy'

const ALLOW = 0
const DENY = 1
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const ipcMain = { handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain
const activeStreams = new Map<string, AbortController>()
registerDatabaseIpc(ipcMain)
registerFabricIpc(ipcMain, activeStreams, enforceRunPermission)
registerRuntimeStatusIpc(ipcMain, {
  appPath: home,
  getCodingRuntimePaths: () => ({ appPath: home, dirname: home, cwd: home, environment: 'development' }),
  findOpenClawRuntime: () => { throw new Error('unused') },
  enforceExecutePermission,
  enforceRunPermission,
  enforceAutomaticWritePermission,
})

const setPolicy = (permissionPolicy: string, extra = {}) =>
  handlers.get('db:settings:set')!({}, 'app-settings', JSON.stringify({ permissionPolicy, ...extra }))

const fabric = async () => {
  const send = vi.fn()
  await handlers.get('fabric-run-pattern')!(
    { sender: { isDestroyed: () => false, send } },
    { streamId: 's', pattern: 'summarize', input: 'text' },
  )
  return (send.mock.calls.at(-1)![1]) as { type: string; error?: string }
}
const openClaw = () => handlers.get('openclaw:analyze')!({}, { conversationId: 'c', prompt: 'p' })

beforeEach(() => {
  expect(os.homedir()).toBe(home)
  // Leaving ask mode forgets earlier answers, so each test starts clean.
  setPolicy('ask')
  setPolicy('workspace-only')
  showMessageBoxSync.mockReset()
  analyzeWithOpenClaw.mockReset().mockResolvedValue({ analysis: {} })
  spawn.mockReset().mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn(),
    })
    setImmediate(() => child.emit('close', 0))
    return child
  })
})
afterAll(() => fs.rmSync(home, { recursive: true, force: true }))

// launchGate.test.ts covers what each mode allows. These tests cover how long an answer lasts.
describe.each([
  { name: 'Fabric', run: fabric, allowed: { type: 'done' }, refused: { type: 'error' }, runs: spawn },
  { name: 'OpenClaw', run: openClaw, allowed: { success: true }, refused: { success: false }, runs: analyzeWithOpenClaw },
])('$name in ask mode', ({ run, allowed, refused, runs }) => {
  it('asks once, then keeps the approval', async () => {
    setPolicy('ask')
    showMessageBoxSync.mockReturnValue(ALLOW)
    expect(await run()).toMatchObject(allowed)
    expect(await run()).toMatchObject(allowed)
    expect(runs).toHaveBeenCalledTimes(2)
    expect(showMessageBoxSync).toHaveBeenCalledOnce()
    expect(showMessageBoxSync.mock.calls[0][0]).toMatchObject({
      buttons: ['Allow Until arcRelay Quits', 'Deny'], defaultId: DENY, cancelId: DENY,
    })
  })

  it('asks once, then keeps the denial', async () => {
    setPolicy('ask')
    showMessageBoxSync.mockReturnValue(DENY)
    expect(await run()).toMatchObject({ ...refused, error: expect.stringContaining('denied') })
    expect(await run()).toMatchObject(refused)
    expect(runs).not.toHaveBeenCalled()
    expect(showMessageBoxSync).toHaveBeenCalledOnce()
  })

  it('asks again after the policy changes, even when nothing ran in between', async () => {
    setPolicy('ask')
    showMessageBoxSync.mockReturnValue(ALLOW)
    await run()
    setPolicy('readonly')
    setPolicy('ask')
    await run()
    expect(showMessageBoxSync).toHaveBeenCalledTimes(2)
  })

  it('keeps the answer when another setting changes', async () => {
    setPolicy('ask')
    showMessageBoxSync.mockReturnValue(ALLOW)
    await run()
    setPolicy('ask', { theme: 'dark' })
    await run()
    expect(showMessageBoxSync).toHaveBeenCalledOnce()
  })
})

it('asks for Fabric and OpenClaw separately', async () => {
  setPolicy('ask')
  showMessageBoxSync.mockReturnValueOnce(ALLOW).mockReturnValueOnce(DENY)
  expect(await fabric()).toMatchObject({ type: 'done' })
  expect(await openClaw()).toMatchObject({ success: false })
  expect(showMessageBoxSync).toHaveBeenCalledTimes(2)
})

it('logs an approval, and log:clear keeps it', async () => {
  setPolicy('ask')
  showMessageBoxSync.mockReturnValue(ALLOW)
  await fabric()
  clearLog()
  expect(getLogEntries().at(-1)).toMatchObject({
    source: 'main', category: 'trust_gate', message: 'User approved this action until arcRelay quits. Action: run Fabric',
  })
})

it('logs an approval of a single action too', () => {
  setPolicy('ask')
  showMessageBoxSync.mockReturnValue(ALLOW)
  expect(enforceExecutePermission('starting service ollama')).toBeNull()
  expect(getLogEntries().at(-1)).toMatchObject({
    source: 'main', category: 'trust_gate', message: 'User approved this action once. Action: starting service ollama',
  })
})

it('does not let a chain approval cover other actions', async () => {
  setPolicy('ask')
  showMessageBoxSync.mockReturnValueOnce(ALLOW).mockReturnValueOnce(DENY)
  await fabric()
  expect(enforceExecutePermission('starting service ollama')).toMatchObject({ permissionDenied: true })
  expect(showMessageBoxSync.mock.calls[1][0]).toMatchObject({ buttons: ['Allow Once', 'Deny'] })
})
