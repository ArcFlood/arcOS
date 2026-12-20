import { expect, it, vi } from 'vitest'

const { exposed, on } = vi.hoisted(() => ({ exposed: {} as Record<string, unknown>, on: vi.fn() }))
vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld: (_name: string, api: object) => Object.assign(exposed, api) },
  ipcRenderer: { on, off: vi.fn(), invoke: vi.fn() },
}))

await import('./preload')

it('passes the Undo Layout Change menu item to the page', () => {
  const onMenuEvent = exposed.onMenuEvent as (channel: string, callback: () => void) => () => void
  const callback = vi.fn()
  onMenuEvent('menu:undo-layout', callback)
  expect(on).toHaveBeenCalledWith('menu:undo-layout', expect.any(Function))
  on.mock.calls.at(-1)![1]()
  expect(callback).toHaveBeenCalled()
})
