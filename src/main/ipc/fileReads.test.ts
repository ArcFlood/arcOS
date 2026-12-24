import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

// The history folders are under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-reads-`)
  process.env.HOME = dir
  return dir
})
vi.mock('electron', () => ({ app: {}, BrowserWindow: {}, dialog: {}, shell: {} }))
vi.mock('../database/operations', () => ({ getSetting: () => null }))

import { getAuditDir } from '../audit/auditEngine'
import { registerAuditIpc } from './auditIpc'
import { registerHistoryIpc } from './historyIpc'

const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const ipcMain = { handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain
registerHistoryIpc(ipcMain, () => '', () => null)
registerAuditIpc(ipcMain)

const hub = path.join(home, '.noah-ai-hub')
const secret = path.join(home, '.openclaw', 'openclaw.json')
function write(filePath: string, content: string): string {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
  return filePath
}

describe.each([
  ['session:read', path.join(hub, 'history', 'sessions')],
  ['learnings:read', path.join(hub, 'history', 'learnings')],
  ['audit:read', getAuditDir()],
])('%s', (channel, root) => {
  const own = path.join(root, '2026-12', 'own.json')
  const read = (filePath: string) => handlers.get(channel)!({}, filePath)

  beforeAll(() => {
    expect(os.homedir()).toBe(home)
    write(secret, '{"token":"secret"}')
    write(own, '{"text":"mine"}')
    write(`${root}-other/file.json`, '{"token":"secret"}')
    fs.symlinkSync(secret, path.join(root, 'link.json'))
  })
  afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

  it('reads a file from its own folder', () => {
    const result = read(own)
    expect(result).toMatchObject({ success: true })
    expect(JSON.stringify(result)).toContain('mine')
  })

  it.each([
    ['another folder', secret],
    ['a parent path', `${root}/${path.relative(root, secret)}`],
    ['a folder that only shares its prefix', `${root}-other/file.json`],
    ['a link that leads out', `${root}/link.json`],
  ])('refuses %s', (_case, filePath) => {
    const result = read(filePath)
    expect(result).toMatchObject({ success: false })
    expect(JSON.stringify(result)).not.toContain('secret')
  })
})

afterAll(() => fs.rmSync(home, { recursive: true, force: true }))
