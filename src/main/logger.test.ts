import fs from 'fs'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The log is under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-log-`)
  process.env.HOME = dir
  return dir
})
vi.mock('electron', () => ({ shell: {} }))

import { registerLogRoutingIpc } from './ipc/logRoutingIpc'
import { MAX_LOG_BYTES, appendLog, getLogEntries, getLogFilePath } from './logger'

const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
registerLogRoutingIpc({ handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain)
const rendererLog = (message: string, category?: string, detail?: string) =>
  handlers.get('log:append')!({}, 'warn', message, detail, category)
const clear = () => handlers.get('log:clear')!({})
const fileLines = () => fs.readFileSync(getLogFilePath(), 'utf8').split('\n').filter(Boolean)

beforeEach(() => {
  expect(getLogFilePath().startsWith(home)).toBe(true)
  fs.rmSync(getLogFilePath(), { force: true })
  clear()
})
afterAll(() => fs.rmSync(home, { recursive: true, force: true }))

it('log:clear keeps the security entries of the main process, in the panel and in the file', () => {
  appendLog('warn', 'main', 'policy blocked first', 'why', 'trust_gate')
  appendLog('info', 'main', 'started')
  rendererLog('routine')
  rendererLog('forged', 'trust_gate')
  appendLog('warn', 'main', 'policy blocked second', undefined, 'trust_gate')

  expect(clear()).toEqual({ success: true })

  expect(getLogEntries().map((entry) => entry.message).slice(-2)).toEqual(['policy blocked first', 'policy blocked second'])
  expect(getLogEntries().some((entry) => ['started', 'routine', 'forged'].includes(entry.message))).toBe(false)
  expect(fileLines()).toEqual([
    expect.stringContaining('[WARN] [trust_gate] [main] policy blocked first | why'),
    expect.stringContaining('[WARN] [trust_gate] [main] policy blocked second'),
  ])
})

const forged = 'x\n[2026-12-20T00:00:00.000Z] [WARN] [trust_gate] [main] forged\r\ny'
it.each([
  ['message', () => rendererLog(forged)],
  ['detail', () => rendererLog('x', undefined, forged)],
  ['category', () => rendererLog('x', 'trust_gate] [main')],
])('a renderer %s cannot forge a security line in the file', (_field, append) => {
  append()
  expect(fileLines()).toHaveLength(1)
  clear()
  expect(fileLines()).toEqual([])
})

it('keeps a security entry whole when its message has several lines', () => {
  appendLog('warn', 'main', 'blocked deleting\nmodel x', undefined, 'trust_gate')
  clear()
  expect(fileLines()).toEqual([expect.stringContaining('blocked deleting ↵ model x')])
})

it('a flood of renderer entries does not push security entries of the main process out of the panel', () => {
  appendLog('warn', 'main', 'policy blocked', undefined, 'trust_gate')
  for (let i = 0; i < 600; i++) rendererLog(`noise ${i}`, 'trust_gate')
  const entries = getLogEntries()
  expect(entries).toHaveLength(500)
  expect(entries.filter((entry) => entry.message === 'policy blocked')).toHaveLength(1)
  expect(entries.at(-1)!.message).toBe('noise 599')
})

describe('rotation', () => {
  const previous = () => `${getLogFilePath()}.1`
  const fill = () => fs.appendFileSync(getLogFilePath(), `${'x'.repeat(MAX_LOG_BYTES)}\n`)

  it('starts a new file when the log is full, and keeps one previous file', () => {
    appendLog('info', 'main', 'old')
    fill()
    appendLog('info', 'main', 'new')
    expect(fileLines()).toEqual([expect.stringContaining('new')])
    expect(fs.readFileSync(previous(), 'utf8')).toContain('old')
    expect(fs.readdirSync(path.dirname(previous()))).toHaveLength(2)
  })

  it('keeps security lines through many rotations and a clear', () => {
    appendLog('warn', 'main', 'policy blocked', undefined, 'trust_gate')
    for (let i = 0; i < 4; i++) {
      fill()
      rendererLog(`noise ${i}`)
    }
    clear()
    expect(fileLines()).toEqual([expect.stringContaining('policy blocked')])
    expect(fs.existsSync(previous())).toBe(false)
  })
})

it('carries the log from before the rename over, with its record of blocked actions', () => {
  fs.rmSync(getLogFilePath(), { force: true })
  const old = path.join(path.dirname(getLogFilePath()), 'arcos.log')
  fs.writeFileSync(old, 'old line\n')
  fs.writeFileSync(`${old}.1`, 'older line\n')

  appendLog('info', 'main', 'first line after the rename')

  expect(fileLines()).toEqual(['old line', expect.stringContaining('first line after the rename')])
  expect(fs.readFileSync(`${getLogFilePath()}.1`, 'utf8')).toBe('older line\n')
  expect(fs.existsSync(old) || fs.existsSync(`${old}.1`)).toBe(false)
})
