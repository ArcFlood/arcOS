import type { IpcMain } from 'electron'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: {}, dialog: {} }))

import { registerWindowIpc } from './windowIpc'

function setup() {
  const handlers = new Map<string, (event: unknown, payload: unknown) => unknown>()
  const deps = {
    getMainWindow: () => null,
    acknowledgeClose: vi.fn(),
    continueClose: vi.fn(),
    cancelClose: vi.fn(),
    detachPanel: vi.fn(),
    redockPanel: vi.fn(),
    syncDetachedPanels: vi.fn(),
  }
  registerWindowIpc({ handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain, deps)
  const call = (name: string, payload: unknown) => handlers.get(name)!({}, payload)
  return { deps, call }
}

describe('workspace:detach-panel', () => {
  it('passes a valid payload on', () => {
    const { deps, call } = setup()
    expect(call('workspace:detach-panel', { moduleId: 'a', panelId: 'prompt_inspector', title: 'Inspector' })).toEqual({ success: true })
    expect(deps.detachPanel).toHaveBeenCalledWith('a', 'prompt_inspector', 'Inspector')
  })

  it.each([
    ['a non-object', 'tools'],
    ['an array', [{ moduleId: 'a', panelId: 'tools' }]],
    ['a long moduleId', { moduleId: 'x'.repeat(101), panelId: 'tools' }],
    ['a bad panelId', { moduleId: 'a', panelId: '../Tools' }],
    ['a long panelId', { moduleId: 'a', panelId: 'a'.repeat(41) }],
  ])('rejects %s', (_label, payload) => {
    const { deps, call } = setup()
    expect(call('workspace:detach-panel', payload)).toMatchObject({ success: false })
    expect(deps.detachPanel).not.toHaveBeenCalled()
  })

  // A title is only the window's name: a bad one must never stop the module's window from opening.
  it.each([
    ['an empty title', '', undefined],
    ['a long title', 't'.repeat(201), 't'.repeat(200)],
    ['a non-string title', 5, undefined],
  ])('still detaches with %s, using a safe title', (_label, title, safe) => {
    const { deps, call } = setup()
    expect(call('workspace:detach-panel', { moduleId: 'a', panelId: 'tools', title })).toEqual({ success: true })
    expect(deps.detachPanel).toHaveBeenCalledWith('a', 'tools', safe)
  })
})

describe('workspace:sync-detached-panels', () => {
  it('drops invalid entries and keeps valid ones', () => {
    const { deps, call } = setup()
    expect(call('workspace:sync-detached-panels', [
      { moduleId: 'a', panelId: 'tools' },
      { moduleId: 'b', panelId: 'Bad Id' },
      null,
      { moduleId: 'c', panelId: 'chat', title: 'Terminal 1' },
    ])).toEqual({ success: true })
    expect(deps.syncDetachedPanels).toHaveBeenCalledWith([
      { moduleId: 'a', panelId: 'tools', title: undefined },
      { moduleId: 'c', panelId: 'chat', title: 'Terminal 1' },
    ])
  })

  it('rejects a non-array', () => {
    const { deps, call } = setup()
    expect(call('workspace:sync-detached-panels', { moduleId: 'a', panelId: 'tools' })).toMatchObject({ success: false })
    expect(deps.syncDetachedPanels).not.toHaveBeenCalled()
  })

  it('rejects more than 100 modules', () => {
    const { deps, call } = setup()
    const modules = Array.from({ length: 101 }, (_, i) => ({ moduleId: `m${i}`, panelId: 'tools' }))
    expect(call('workspace:sync-detached-panels', modules)).toMatchObject({ success: false })
    expect(call('workspace:sync-detached-panels', modules.slice(0, 100))).toEqual({ success: true })
    expect(deps.syncDetachedPanels).toHaveBeenCalledTimes(1)
  })
})
