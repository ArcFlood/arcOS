import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, describe, expect, it, vi } from 'vitest'

const picked = vi.hoisted(() => ({ filePath: '' }))
vi.mock('electron', () => ({ dialog: { showOpenDialog: async () => ({ canceled: false, filePaths: [picked.filePath] }) } }))

import { registerLayoutTransferIpc } from './layoutTransferIpc'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arcrelay-layout-import-'))
const handlers = new Map<string, () => Promise<unknown>>()
registerLayoutTransferIpc({ handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain, () => undefined)
const importFile = (name: string, content: string) => {
  picked.filePath = path.join(dir, name)
  fs.writeFileSync(picked.filePath, content)
  return handlers.get('layout:import')!()
}

describe('layout:import', () => {
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('reads a small layout file', async () => {
    expect(await importFile('ok.json', '{"version":1}')).toMatchObject({ success: true, payload: { version: 1 } })
  })

  it('refuses a file over 1 MB', async () => {
    const big = `{"pad":"${'x'.repeat(1024 * 1024)}"}`
    expect(await importFile('big.json', big)).toEqual({ success: false, error: 'Layout file is too large.' })
  })
})
