import type { IpcMain } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const APP = 'app-settings'
const db = vi.hoisted(() => ({ rows: new Map<string, string>(), unreadable: false }))
const showMessageBoxSync = vi.hoisted(() => vi.fn())
vi.mock('../database/operations', () => ({
  getSetting: (key: string) => {
    if (db.unreadable) throw new Error('database is locked')
    return db.rows.get(key) ?? null
  },
  setSetting: (key: string, value: string) => { db.rows.set(key, value) },
}))
vi.mock('../logger', () => ({ appendLog: vi.fn(), log: {} }))
vi.mock('electron', () => ({ app: {}, dialog: { showMessageBoxSync }, safeStorage: {} }))

import { registerDatabaseIpc } from '../ipc/databaseIpc'

type Handler = (event: unknown, ...args: string[]) => unknown
const handlers = new Map<string, Handler>()
registerDatabaseIpc({ handle: (name: string, handler: Handler) => handlers.set(name, handler) } as unknown as IpcMain)
const set = handlers.get('db:settings:set')!
const get = handlers.get('db:settings:get')!

const KEEP = 0
const CHANGE = 1
const save = (settings: object) => set({}, APP, JSON.stringify(settings))
const stored = () => JSON.parse(db.rows.get(APP)!)

beforeEach(() => {
  db.rows.clear()
  db.unreadable = false
  showMessageBoxSync.mockReset().mockReturnValue(KEEP)
})

describe('saving the permission policy from the renderer', () => {
  const strictestFirst = ['readonly', 'ask', 'workspace-only', 'unrestricted']
  const pairs = strictestFirst.flatMap((from, i) => strictestFirst.map((to, j) => ({ from, to, looser: j > i })))

  it.each(pairs.filter((p) => p.looser))('keeps $from when the user declines $to', ({ from, to }) => {
    db.rows.set(APP, JSON.stringify({ permissionPolicy: from }))
    expect(save({ permissionPolicy: to, routingMode: 'auto' })).toEqual({ success: true, permissionPolicy: from })
    expect(stored()).toEqual({ permissionPolicy: from, routingMode: 'auto' })
  })

  it.each(pairs.filter((p) => p.looser))('saves the change from $from to $to when the user confirms', ({ from, to }) => {
    showMessageBoxSync.mockReturnValue(CHANGE)
    db.rows.set(APP, JSON.stringify({ permissionPolicy: from }))
    expect(save({ permissionPolicy: to })).toEqual({ success: true, permissionPolicy: to })
    expect(stored()).toEqual({ permissionPolicy: to })
  })

  it.each(pairs.filter((p) => !p.looser))('saves $from to $to without a prompt', ({ from, to }) => {
    db.rows.set(APP, JSON.stringify({ permissionPolicy: from }))
    save({ permissionPolicy: to })
    expect(stored()).toEqual({ permissionPolicy: to })
    expect(showMessageBoxSync).not.toHaveBeenCalled()
  })

  it('names both policies, and makes keeping the current one the default and the Escape answer', () => {
    db.rows.set(APP, '{"permissionPolicy":"readonly"}')
    save({ permissionPolicy: 'unrestricted' })
    const options = showMessageBoxSync.mock.calls[0].at(-1)
    expect(options).toMatchObject({
      message: 'Change the permission policy from Read Only to Unrestricted?',
      defaultId: KEEP,
      cancelId: KEEP,
    })
    expect(options.buttons[KEEP]).toBe('Keep Read Only')
    expect(options.buttons[CHANGE]).toBe('Change to Unrestricted')
  })

  it.each([null, '{"routingMode":"auto"}'])('keeps workspace-only when nothing was chosen before (%j)', (row) => {
    if (row) db.rows.set(APP, row)
    expect(save({ permissionPolicy: 'unrestricted' })).toEqual({ success: true, permissionPolicy: 'workspace-only' })
    expect(showMessageBoxSync).toHaveBeenCalledTimes(1)
  })

  it('does not prompt for the default policy on first run', () => {
    save({ permissionPolicy: 'workspace-only' })
    expect(showMessageBoxSync).not.toHaveBeenCalled()
  })

  it('treats removing the policy field as a change to workspace-only', () => {
    db.rows.set(APP, '{"permissionPolicy":"readonly"}')
    save({ routingMode: 'auto' })
    expect(stored()).toEqual({ routingMode: 'auto', permissionPolicy: 'readonly' })
  })

  it('treats saved settings it cannot read as readonly', () => {
    db.rows.set(APP, 'not json')
    save({ permissionPolicy: 'workspace-only' })
    expect(stored()).toEqual({ permissionPolicy: 'readonly' })

    db.unreadable = true
    save({ permissionPolicy: 'workspace-only' })
    expect(stored()).toEqual({ permissionPolicy: 'readonly' })
  })

  it('guards the key when it has spaces around it', () => {
    db.rows.set(APP, '{"permissionPolicy":"readonly"}')
    set({}, ` ${APP} `, '{"permissionPolicy":"unrestricted"}')
    expect(stored()).toEqual({ permissionPolicy: 'readonly' })
  })

  it.each(['not json', '', 'null', '[]'])(
    'rejects %j and keeps the saved settings',
    (value) => {
      db.rows.set(APP, '{"permissionPolicy":"ask"}')
      expect(set({}, APP, value)).toMatchObject({ success: false })
      expect(stored()).toEqual({ permissionPolicy: 'ask' })
    },
  )

  it.each(['admin', null])('keeps the current policy and saves the rest when the policy is %j', (permissionPolicy) => {
    db.rows.set(APP, '{"permissionPolicy":"ask"}')
    expect(save({ permissionPolicy, routingMode: 'auto' })).toEqual({ success: true, permissionPolicy: 'ask' })
    expect(stored()).toEqual({ permissionPolicy: 'ask', routingMode: 'auto' })
    expect(showMessageBoxSync).not.toHaveBeenCalled()
  })

  it('tells the renderer which policy is enforced, even when the saved settings are corrupt', () => {
    expect(get({}, APP)).toEqual({ success: true, value: null, permissionPolicy: 'workspace-only' })
    db.rows.set(APP, 'not json')
    expect(get({}, APP)).toEqual({ success: true, value: 'not json', permissionPolicy: 'readonly' })
  })

  it('leaves other settings keys alone', () => {
    expect(set({}, 'layout', 'anything')).toEqual({ success: true })
    expect(db.rows.get('layout')).toBe('anything')
  })
})
