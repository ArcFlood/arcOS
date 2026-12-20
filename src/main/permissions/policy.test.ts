import { beforeEach, describe, expect, it, vi } from 'vitest'

const getSetting = vi.hoisted(() => vi.fn<(key: string) => string | null>())
const appendLog = vi.hoisted(() => vi.fn())
vi.mock('../database/operations', () => ({ getSetting }))
vi.mock('../logger', () => ({ appendLog }))
vi.mock('electron', () => ({ app: { getAppPath: () => '/app', getPath: () => '/app' }, dialog: {} }))

import { enforceExecutePermission, enforceWritePermission } from './policy'

const errorLogs = () => appendLog.mock.calls.filter(([level]) => level === 'error')

beforeEach(() => {
  getSetting.mockReset()
  appendLog.mockReset()
})

describe('stored permission policy', () => {
  it.each([
    ['the settings row is missing', null],
    ['the policy field is missing', '{"routingMode":"auto"}'],
  ])('uses workspace-only on first run, when %s', (_name, stored) => {
    getSetting.mockReturnValue(stored)
    expect(enforceExecutePermission('run')).toBeNull()
    expect(errorLogs()).toEqual([])
  })

  it.each([
    ['is not JSON', '{"permissionPolicy":"readonly"'],
    ['is empty', ''],
    ['is JSON null', 'null'],
    ['is not an object', '"readonly"'],
    ['is an array', '[]'],
    ['has an unknown policy', '{"permissionPolicy":"read-only"}'],
    ['has a null policy', '{"permissionPolicy":null}'],
  ])('falls back to readonly and logs when the stored value %s', (_name, stored) => {
    getSetting.mockReturnValue(stored)
    expect(enforceExecutePermission('run')).toMatchObject({ permissionDenied: true, activePolicy: 'readonly' })
    expect(enforceWritePermission('write')).toMatchObject({ permissionDenied: true, activePolicy: 'readonly' })
    expect(errorLogs()).not.toEqual([])
  })

  it('falls back to readonly and logs when the database read throws', () => {
    getSetting.mockImplementation(() => { throw new Error('database is locked') })
    expect(enforceExecutePermission('run')).toMatchObject({ permissionDenied: true, activePolicy: 'readonly' })
    expect(JSON.stringify(errorLogs())).toContain('database is locked')
  })

  it('does not copy stored settings into the log', () => {
    getSetting.mockReturnValue('sk-ant-secret')
    enforceExecutePermission('run')
    expect(JSON.stringify(appendLog.mock.calls)).not.toContain('sk-ant')
  })

  it('obeys a valid stored policy', () => {
    getSetting.mockReturnValue('{"permissionPolicy":"readonly"}')
    expect(enforceExecutePermission('run')).toMatchObject({ activePolicy: 'readonly' })
    getSetting.mockReturnValue('{"permissionPolicy":"unrestricted"}')
    expect(enforceExecutePermission('run')).toBeNull()
    expect(errorLogs()).toEqual([])
  })
})
