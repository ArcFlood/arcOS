import { EventEmitter } from 'events'
import type { WebContents } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const openExternal = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('electron', () => ({ shell: { openExternal } }))

import { guardNavigation } from './navigationGuard'

function windowAt(currentUrl: string) {
  let openHandler: (details: { url: string }) => unknown = () => ({ action: 'allow' })
  const contents = Object.assign(new EventEmitter(), {
    getURL: () => currentUrl,
    setWindowOpenHandler: (handler: typeof openHandler) => { openHandler = handler },
  })
  guardNavigation(contents as unknown as WebContents)
  return {
    /** Returns true when the window was allowed to go to the URL. */
    navigate: (url: string) => {
      const preventDefault = vi.fn()
      contents.emit('will-navigate', { preventDefault }, url)
      return preventDefault.mock.calls.length === 0
    },
    open: (url: string) => openHandler({ url }),
  }
}

describe('guardNavigation', () => {
  beforeEach(() => openExternal.mockClear())

  it('keeps the app window on the app and opens web links in the browser', () => {
    expect(windowAt('file:///app/dist/index.html').navigate('https://evil.example/x')).toBe(false)
    expect(openExternal).toHaveBeenCalledWith('https://evil.example/x')
  })

  it('opens new-window links in the browser, never in an app window', () => {
    expect(windowAt('file:///app/dist/index.html').open('https://evil.example/')).toEqual({ action: 'deny' })
    expect(openExternal).toHaveBeenCalledWith('https://evil.example/')
  })

  it.each(['file:///etc/passwd', 'javascript:alert(1)', 'smb://host/share', 'not a url'])(
    'blocks %s without opening it anywhere', (url) => {
      const win = windowAt('file:///app/dist/index.html')
      expect(win.navigate(url)).toBe(false)
      expect(win.open(url)).toEqual({ action: 'deny' })
      expect(openExternal).not.toHaveBeenCalled()
    })

  it('blocks another server that only starts with the app address', () => {
    expect(windowAt('http://localhost:5173/').navigate('http://localhost:5173.evil.example/')).toBe(false)
  })

  it('still lets the app page reload', () => {
    expect(windowAt('http://localhost:5173/?detachedPanel=a').navigate('http://localhost:5173/?detachedPanel=a')).toBe(true)
    expect(openExternal).not.toHaveBeenCalled()
  })
})
