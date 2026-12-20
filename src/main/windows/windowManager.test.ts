import { EventEmitter } from 'events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class FakeWindow extends EventEmitter {
  closed = false
  webContents = Object.assign(new EventEmitter(), { send: vi.fn() })
  show() {}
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
vi.mock('electron', () => ({ BrowserWindow: vi.fn(() => new FakeWindow()) }))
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
