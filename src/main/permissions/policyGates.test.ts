import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Reports are saved under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-gates-`)
  process.env.HOME = dir
  return dir
})
const state = vi.hoisted(() => ({ policy: '' }))
const showMessageBoxSync = vi.hoisted(() => vi.fn())
const spawn = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { getVersion: () => '0.0.0', isPackaged: false, getPath: () => home, getAppPath: () => home },
  dialog: { showMessageBoxSync },
  shell: {},
}))
vi.mock('../database/operations', () => ({ getSetting: () => JSON.stringify({ permissionPolicy: state.policy }) }))
vi.mock('../integrations/fabric/patterns', () => ({ listFabricPatternsCli: async () => [] }))
vi.mock('child_process', async (original) => ({ ...await original<object>(), spawn }))

import { registerBugReportIpc } from '../ipc/bugReportIpc'
import { registerModelStreamingIpc } from '../ipc/modelStreamingIpc'
import { enforceExecutePermission } from './policy'

const ALLOW = 0
const DENY = 1
const issueUrl = 'https://github.com/example/arcrelay/issues/1'
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const ipcMain = { handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain
registerBugReportIpc(ipcMain)
const activeStreams = new Map<string, AbortController>()
registerModelStreamingIpc(ipcMain, activeStreams, () => '', enforceExecutePermission)

const fetchMock = vi.fn()
beforeEach(() => {
  expect(os.homedir()).toBe(home)
  fs.mkdirSync(path.join(home, 'arcrelay', '.git'), { recursive: true })
  vi.stubGlobal('fetch', fetchMock.mockReset().mockImplementation(async () => new Response('{"status":"success"}\n')))
  showMessageBoxSync.mockReset()
  spawn.mockReset().mockImplementation((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill: vi.fn() })
    setImmediate(() => {
      if (args[0] === 'issue') child.stdout.emit('data', Buffer.from(issueUrl))
      child.emit('close', 0)
    })
    return child
  })
})
afterEach(() => vi.unstubAllGlobals())
afterAll(() => fs.rmSync(home, { recursive: true, force: true }))

const allowed = [
  { policy: 'workspace-only', answer: DENY, prompts: 0 },
  { policy: 'unrestricted', answer: DENY, prompts: 0 },
  { policy: 'ask', answer: ALLOW, prompts: 1 },
]
const refused = [
  { policy: 'readonly', answer: ALLOW, prompts: 0, message: 'not allowed in readonly mode' },
  { policy: 'ask', answer: DENY, prompts: 1, message: 'User denied this action' },
]

describe('ollama-pull-model', () => {
  const pull = async (policy: string, answer: number) => {
    state.policy = policy
    showMessageBoxSync.mockReturnValue(answer)
    const send = vi.fn()
    await handlers.get('ollama-pull-model')!(
      { sender: { isDestroyed: () => false, send } },
      { streamId: 's', modelName: 'qwen3:7b' },
    )
    return send.mock.calls
  }

  it.each(allowed)('downloads in $policy mode when allowed', async ({ policy, answer, prompts }) => {
    expect(await pull(policy, answer)).toEqual([['stream-s', { type: 'done' }]])
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })

  it.each(refused)('ends the stream with the reason when $policy mode refuses', async ({ policy, answer, prompts, message }) => {
    expect(await pull(policy, answer)).toEqual([
      ['stream-s', { type: 'error', error: expect.stringContaining(message) }],
    ])
    expect(fetchMock).not.toHaveBeenCalled()
    expect(activeStreams.size).toBe(0)
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })
})

describe('bug-report:submit', () => {
  const submit = async (policy: string, answer: number) => {
    state.policy = policy
    showMessageBoxSync.mockReturnValue(answer)
    return await handlers.get('bug-report:submit')!({}, { title: 'Broken', description: 'Steps' }) as { filePath: string }
  }
  const issuesCreated = () => spawn.mock.calls.filter(([command, args]) => command === 'gh' && args[0] === 'issue').length

  it.each(allowed)('posts to GitHub in $policy mode when allowed', async ({ policy, answer, prompts }) => {
    const result = await submit(policy, answer)
    expect(result).toMatchObject({ success: true, method: 'github', issueUrl })
    expect(fs.existsSync(result.filePath)).toBe(true)
    expect(issuesCreated()).toBe(1)
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })

  it.each(refused)('only saves the report locally when $policy mode refuses', async ({ policy, answer, prompts, message }) => {
    const result = await submit(policy, answer)
    expect(issuesCreated()).toBe(0)
    expect(result).toMatchObject({ success: true, method: 'file', error: expect.stringContaining(message) })
    expect(fs.existsSync(result.filePath)).toBe(true)
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })

  it('ask mode shows the whole issue it posts, title, labels and body (C12)', async () => {
    await submit('ask', ALLOW)
    const detail = (showMessageBoxSync.mock.calls[0].at(-1) as { detail: string }).detail
    const args = spawn.mock.calls.find(([command, a]) => command === 'gh' && a[0] === 'issue')![1] as string[]
    expect(detail).toContain(`Issue title: ${args[args.indexOf('--title') + 1]}`)
    expect(detail).toContain(`Labels: ${args[args.indexOf('--label') + 1]}`)
    expect(detail).toContain(args[args.indexOf('--body') + 1])
  })

  it('saves the report before it asks, so quitting at the prompt does not lose it', async () => {
    const reports = path.join(home, '.noah-ai-hub', 'bug-reports')
    fs.rmSync(reports, { recursive: true, force: true })
    state.policy = 'ask'
    let savedAtPrompt: string[] = []
    showMessageBoxSync.mockImplementation(() => {
      savedAtPrompt = fs.existsSync(reports) ? fs.readdirSync(reports) : []
      return DENY
    })
    await handlers.get('bug-report:submit')!({}, { title: 'Broken', description: 'Steps' })
    expect(savedAtPrompt).toHaveLength(1)
  })
})
