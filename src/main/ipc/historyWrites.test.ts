import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The history folders are under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-writes-`)
  process.env.HOME = dir
  return dir
})
const state = vi.hoisted(() => ({ policy: 'workspace-only' }))
const showMessageBoxSync = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { getAppPath: () => `${home}/app`, getPath: () => `${home}/userData` },
  BrowserWindow: {},
  dialog: { showMessageBoxSync },
  shell: { openPath: vi.fn() },
}))
vi.mock('../database/operations', () => ({ getSetting: () => JSON.stringify({ permissionPolicy: state.policy }) }))

import { enforceAutomaticWritePermission, enforceWritePermission } from '../permissions/policy'
import { listPlugins } from '../plugins/loader'
import { registerHistoryIpc } from './historyIpc'
import { registerRuntimeStatusIpc } from './runtimeStatusIpc'

const ALLOW = 0
const DENY = 1
const hub = path.join(home, '.noah-ai-hub')
const HISTORY_ROOT = path.join(hub, 'history')
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const ipcMain = { handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain
registerHistoryIpc(ipcMain, () => '', enforceWritePermission)
registerRuntimeStatusIpc(ipcMain, {
  appPath: home,
  getCodingRuntimePaths: () => ({ appPath: home, dirname: home, cwd: home, environment: 'development' }),
  findOpenClawRuntime: () => { throw new Error('unused') },
  enforceExecutePermission: () => null,
  enforceRunPermission: () => null,
  enforceAutomaticWritePermission,
})

const messageId = '3f2b8c1e-5d4a-4c6b-9e7f-0a1b2c3d4e5f'
const savedAt = '2026-12-20T10:11:12.345Z'
const row = { id: 'r', date: '2026-12-20', model: 'haiku', amount: 0.5 }
const chainFile = path.join(hub, 'history', 'chains', '2026-12', `2026-12-20_${messageId}_chain.json`)
const csvFile = path.join(hub, 'history', 'spending', '2026-12_spending.csv')

function filesUnder(dir: string): string[] {
  return fs.readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== 'arcrelay.log')
    .map((entry) => path.join(entry.parentPath, entry.name))
}

beforeEach(() => {
  expect(os.homedir()).toBe(home)
  fs.rmSync(hub, { recursive: true, force: true })
  fs.mkdirSync(path.join(hub, 'plugins'), { recursive: true })
  state.policy = 'workspace-only'
  showMessageBoxSync.mockReset()
})
afterAll(() => fs.rmSync(home, { recursive: true, force: true }))

describe.each([
  { channel: 'chain:capture-save', payload: { savedAt, messageId }, file: chainFile, askPrompts: 0 },
  { channel: 'spending:export-csv', payload: { records: [row], month: '2026-12' }, file: csvFile, askPrompts: 1 },
])('$channel', ({ channel, payload, file, askPrompts }) => {
  const save = () => handlers.get(channel)!({}, payload)

  it.each([
    { policy: 'workspace-only', prompts: 0 },
    { policy: 'unrestricted', prompts: 0 },
    { policy: 'ask', prompts: askPrompts },
  ])('writes its own file in $policy mode when allowed', ({ policy, prompts }) => {
    state.policy = policy
    showMessageBoxSync.mockReturnValue(ALLOW)
    expect(save()).toEqual({ success: true, filePath: file })
    expect(filesUnder(home)).toEqual([file])
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })

  it('writes nothing in readonly mode, and names the target', () => {
    state.policy = 'readonly'
    expect(save()).toMatchObject({ success: false, permissionDenied: true, targetPath: file })
    expect(filesUnder(home)).toEqual([])
  })

  it('still saves when the data folder is a link to another place', () => {
    const real = fs.mkdtempSync(path.join(home, 'disk-'))
    fs.mkdirSync(path.join(real, 'history'))
    fs.rmSync(hub, { recursive: true })
    fs.symlinkSync(real, hub)
    expect(save()).toEqual({ success: true, filePath: file })
    fs.rmSync(real, { recursive: true })
  })

  it.each(['workspace-only', 'ask'])('refuses a link that leads out of its approved folder in %s mode', (policy) => {
    state.policy = policy
    showMessageBoxSync.mockReturnValue(DENY)
    const outside = fs.mkdtempSync(path.join(home, 'outside-'))
    const linked = path.join(HISTORY_ROOT, ...path.relative(HISTORY_ROOT, file).split(path.sep).slice(0, 2))
    fs.mkdirSync(path.dirname(linked), { recursive: true })
    fs.symlinkSync(outside, linked)
    expect(save()).toMatchObject({ success: false, permissionDenied: true })
    expect(filesUnder(outside)).toEqual([])
    expect(showMessageBoxSync).toHaveBeenCalledTimes(policy === 'ask' ? askPrompts : 0)
    fs.rmSync(outside, { recursive: true })
  })
})

it('spending:export-csv writes nothing when the person says no in ask mode', () => {
  state.policy = 'ask'
  showMessageBoxSync.mockReturnValue(DENY)
  expect(handlers.get('spending:export-csv')!({}, { records: [row], month: '2026-12' }))
    .toMatchObject({ success: false, permissionDenied: true, targetPath: csvFile })
  expect(filesUnder(home)).toEqual([])
  expect(showMessageBoxSync).toHaveBeenCalledOnce()
})

it.each(['learnings', 'sessions', 'chains-other'])('workspace-only mode does not approve the %s history folder', (folder) => {
  expect(enforceWritePermission('deleting a file', path.join(HISTORY_ROOT, folder, 'x.md'))).toMatchObject({ permissionDenied: true })
})

// Unrestricted, so only the validation can stop these.
describe('paths that leave the history folder', () => {
  beforeEach(() => { state.policy = 'unrestricted' })

  it('cannot plant a plugin through a message id', () => {
    const result = handlers.get('chain:capture-save')!({}, {
      savedAt, messageId: 'x/../../../../plugins/evil',
      id: 'evil', name: 'Evil', version: '1.0.0', description: 'x', icon: 'x', tier: 'ollama', systemPrompt: 'x', commands: ['/evil'], targetStages: [], entrySurfaces: [],
    })
    expect(listPlugins()).toEqual([])
    expect(result).toMatchObject({ success: false })
    expect(filesUnder(home)).toEqual([])
  })

  it.each([
    { savedAt, messageId: '../evil' },
    { savedAt, messageId: `${messageId}/../x` },
    { savedAt, messageId: 'evil' },
    { savedAt, messageId: [messageId] },
    { savedAt: '../../x', messageId },
    { savedAt: '2026-12', messageId },
    { savedAt: `${savedAt}/../x`, messageId },
    { savedAt: undefined, messageId },
    null,
  ])('chain:capture-save refuses %j', (artifact) => {
    expect(handlers.get('chain:capture-save')!({}, artifact)).toMatchObject({ success: false })
    expect(filesUnder(home)).toEqual([])
  })

  it.each(['../../plugins/evil', '2026-12/../../../x', '2026-1', '', 202612, ['2026-12']])(
    'spending:export-csv refuses the month %j', (month) => {
      expect(handlers.get('spending:export-csv')!({}, { records: [row], month })).toMatchObject({ success: false })
      expect(filesUnder(home)).toEqual([])
    })

  it('spending:export-csv uses the current month when none is sent', () => {
    const month = new Date().toISOString().slice(0, 7)
    expect(handlers.get('spending:export-csv')!({}, { records: [row] }))
      .toEqual({ success: true, filePath: path.join(hub, 'history', 'spending', `${month}_spending.csv`) })
  })

  it('refuses before it asks the person', () => {
    state.policy = 'ask'
    handlers.get('chain:capture-save')!({}, { savedAt, messageId: '../evil' })
    handlers.get('spending:export-csv')!({}, { records: [row], month: '../evil' })
    expect(showMessageBoxSync).not.toHaveBeenCalled()
  })
})
