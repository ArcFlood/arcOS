import type { BrowserWindow, MenuItemConstructorOptions } from 'electron'
import { expect, it, vi } from 'vitest'

const setApplicationMenu = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { name: 'arcRelay' },
  Menu: { buildFromTemplate: (template: unknown) => template, setApplicationMenu },
  nativeImage: {},
  shell: {},
  Tray: class {},
}))
vi.mock('../logger', () => ({ getLogFilePath: () => '' }))

import { buildAppMenu } from './appMenu'

const editMenu = () => {
  const send = vi.fn()
  buildAppMenu({ webContents: { send } } as unknown as BrowserWindow, false)
  const template = setApplicationMenu.mock.calls.at(-1)![0] as MenuItemConstructorOptions[]
  return { send, items: template.find((menu) => menu.label === 'Edit')!.submenu as MenuItemConstructorOptions[] }
}

it('undoes the last layout change from the Edit menu with Option+Cmd+Z', () => {
  const { send, items } = editMenu()
  const item = items.find((entry) => entry.label === 'Undo Layout Change')!
  expect(item.accelerator).toBe('Alt+CmdOrCtrl+Z')
  ;(item.click as () => void)()
  expect(send).toHaveBeenCalledWith('menu:undo-layout')
})

it('leaves Cmd+Z to undo typing', () => {
  const { items } = editMenu()
  expect(items.find((entry) => entry.role === 'undo')).toEqual({ role: 'undo' })
  expect(items.filter((entry) => entry.accelerator === 'CmdOrCtrl+Z')).toEqual([])
})
