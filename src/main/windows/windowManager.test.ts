import { EventEmitter } from 'events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWindow extends EventEmitter {
  closed = false
  webContents = Object.assign(new EventEmitter(), { send: vi.fn() })
  show = vi.fn()
  showInactive = vi.fn()
  focus = vi.fn()
  setTitle() {}
  isDestroyed() { return this.closed }
  /** Like Electron: a 'close' listener may cancel the close. */
  close() {
    let prevented = false
    this.emit('close', { preventDefault: () => { prevented = true } })
    if (!prevented) this.destroy()
  }
  /** Like Electron: skips 'close' and cannot be cancelled. */
  destroy() {
    this.closed = true
    this.emit('closed')
  }
}
// A regular function, not an arrow: the code under test calls it with `new`.
vi.mock('electron', () => ({ BrowserWindow: vi.fn(function () { return new FakeWindow() }) }))
vi.mock('./rendererLoader', () => ({ loadRenderer: vi.fn() }))

import { WindowManager } from './windowManager'

describe('closing the main window', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const open = () => {
    const manager = new WindowManager({ isDev: false, dirname: '/app' })
    return { manager, win: manager.createMainWindow() as unknown as FakeWindow }
  }

  it('closes anyway when the page never answers', () => {
    const { win } = open()
    win.close()
    vi.advanceTimersByTime(4_999)
    expect(win.closed).toBe(false)
    vi.advanceTimersByTime(1)
    expect(win.closed).toBe(true)
  })

  it('waits as long as the user needs once the save dialog is open', () => {
    const { manager, win } = open()
    win.close()
    manager.acknowledgeClose()
    vi.advanceTimersByTime(600_000)
    expect(win.closed).toBe(false)
    manager.continueClose()
    expect(win.closed).toBe(true)
  })

  it('stays open after the user cancels, and can be closed again later', () => {
    const { manager, win } = open()
    win.close()
    manager.cancelClose()
    vi.advanceTimersByTime(600_000)
    expect(win.closed).toBe(false)
    win.close()
    vi.advanceTimersByTime(5_000)
    expect(win.closed).toBe(true)
  })

  it.each(['render-process-gone', 'unresponsive'])('closes when the page dies mid-close (%s)', (event) => {
    const { manager, win } = open()
    win.close()
    manager.acknowledgeClose()
    ;(event === 'unresponsive' ? win : win.webContents).emit(event)
    expect(win.closed).toBe(true)
  })

  it.each(['render-process-gone', 'unresponsive'])('does not close by itself on %s', (event) => {
    const { win } = open()
    ;(event === 'unresponsive' ? win : win.webContents).emit(event)
    vi.advanceTimersByTime(600_000)
    expect(win.closed).toBe(false)
  })

  it('asks the page once, however often the user tries to close', () => {
    const { manager, win } = open()
    win.close()
    win.close()
    expect(win.webContents.send.mock.calls).toEqual([['app-close:request']])
    manager.acknowledgeClose()
    vi.advanceTimersByTime(600_000)
    expect(win.closed).toBe(false)
  })

  it('leaves no countdown running after a normal close', () => {
    const { manager, win } = open()
    win.close()
    manager.continueClose()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('detached windows', () => {
  const open = () => {
    const manager = new WindowManager({ isDev: false, dirname: '/app' })
    const main = manager.createMainWindow() as unknown as FakeWindow
    const tools = { moduleId: 'a', panelId: 'tools' }
    manager.syncDetachedPanels([tools])
    const win = manager.createDetachedPanelWindow('a', 'tools') as unknown as FakeWindow
    return { manager, main, tools, win }
  }

  it('never brings a window that is already open to the front', () => {
    const { manager, tools, win } = open()
    manager.syncDetachedPanels([tools])
    manager.createDetachedPanelWindow('a', 'tools')
    expect(win.show).not.toHaveBeenCalled()
    expect(win.focus).not.toHaveBeenCalled()
  })

  it('opens a window the main window asks for behind the one being worked in', () => {
    const { manager } = open()
    manager.syncDetachedPanels([{ moduleId: 'b', panelId: 'routing' }])
    const win = manager.createDetachedPanelWindow('b', 'routing') as unknown as FakeWindow
    win.emit('ready-to-show')
    expect(win.showInactive).toHaveBeenCalled()
    expect(win.show).not.toHaveBeenCalled()
  })

  it('tells the main window when a detached window closes itself, so it can re-dock the module', () => {
    const { main, win } = open()
    win.close()
    expect(main.webContents.send).toHaveBeenCalledWith('workspace:detached-panel-closed', 'a')
  })

  it('does not tell the main window when the main window closed it', () => {
    const { manager, main, win } = open()
    manager.syncDetachedPanels([])
    expect(win.closed).toBe(true)
    expect(main.webContents.send).not.toHaveBeenCalled()
  })
})
