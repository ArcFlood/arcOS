import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import type { IpcMain } from 'electron'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// Reports are saved under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-bug-report-`)
  process.env.HOME = dir
  return dir
})
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0', isPackaged: false, getPath: () => home }, shell: {} }))
vi.mock('../integrations/fabric/patterns', () => ({ listFabricPatternsCli: async () => [] }))
// The gh CLI is missing, so nothing is posted to GitHub.
vi.mock('child_process', async (original) => ({
  ...await original<object>(),
  spawn: () => {
    const child = new EventEmitter()
    setImmediate(() => child.emit('error', new Error('spawn gh ENOENT')))
    return child
  },
}))

import { registerBugReportIpc } from './bugReportIpc'

type Result = { success: boolean; filePath?: string; error?: string }
const handlers = new Map<string, (event: unknown, params: unknown) => Promise<Result>>()
registerBugReportIpc({ handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain)
const submit = (title: string, description: string) => handlers.get('bug-report:submit')!({}, { title, description })

describe('bug-report:submit', () => {
  beforeAll(() => {
    expect(os.homedir()).toBe(home)
    vi.stubGlobal('fetch', async () => new Response('{}'))
  })
  afterAll(() => {
    vi.unstubAllGlobals()
    fs.rmSync(home, { recursive: true, force: true })
  })

  it('saves a report that has only a title', async () => {
    const result = await submit('Broken', '')
    expect(result).toMatchObject({ success: true, method: 'file' })
    expect(JSON.parse(fs.readFileSync(result.filePath!, 'utf8'))).toMatchObject({ title: 'Broken', description: '' })
  })

  it('still requires a title', async () => {
    expect(await submit(' ', 'Steps')).toMatchObject({ success: false, error: expect.stringContaining('title is required') })
  })

  it('still limits the description to 20,000 characters', async () => {
    expect(await submit('Broken', 'x'.repeat(20_000))).toMatchObject({ success: true })
    expect(await submit('Broken', 'x'.repeat(20_001))).toMatchObject({ success: false, error: expect.stringContaining('exceeds 20000') })
  })
})
