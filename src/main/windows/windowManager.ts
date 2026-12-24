import { BrowserWindow } from 'electron'
import path from 'path'
import { loadRenderer } from './rendererLoader'

const CLOSE_ANSWER_TIMEOUT_MS = 5_000

type WindowManagerOptions = {
  isDev: boolean
  dirname: string
}

type DetachedPanelPayload = {
  moduleId: string
  panelId: string
  title?: string
}

export class WindowManager {
  private readonly isDev: boolean
  private readonly dirname: string
  private mainWindow: BrowserWindow | null = null
  private readonly detachedPanelWindows = new Map<string, BrowserWindow>()
  private readonly suppressedDetachedPanelNotifications = new Set<string>()
  private appCloseResolutionInProgress = false
  private appCloseResolved = false
  private closeAnswerTimer: NodeJS.Timeout | undefined

  constructor(options: WindowManagerOptions) {
    this.isDev = options.isDev
    this.dirname = options.dirname
  }

  getMainWindow(): BrowserWindow | null {
    return this.mainWindow
  }

  createMainWindow(): BrowserWindow {
    this.appCloseResolved = false
    this.appCloseResolutionInProgress = false
    const win = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 900,
      minHeight: 600,
      titleBarStyle: 'hiddenInset',
      backgroundColor: '#1a1a1a',
      show: false,
      webPreferences: {
        preload: path.join(this.dirname, 'preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    })

    win.once('ready-to-show', () => win.show())
    loadRenderer(win, {
      isDev: this.isDev,
      distIndexPath: path.join(this.dirname, '../dist/index.html'),
      openDevTools: true,
    })
    win.on('close', (event) => {
      if (this.appCloseResolved) return
      event.preventDefault()
      if (this.appCloseResolutionInProgress) return
      this.appCloseResolutionInProgress = true
      this.closeAnswerTimer = setTimeout(() => win.destroy(), CLOSE_ANSWER_TIMEOUT_MS)
      win.webContents.send('app-close:request')
    })
    const closeIfWaiting = () => {
      if (this.appCloseResolutionInProgress) win.destroy()
    }
    win.webContents.on('render-process-gone', closeIfWaiting)
    win.on('unresponsive', closeIfWaiting)
    win.on('closed', () => {
      this.acknowledgeClose()
      if (this.mainWindow === win) {
        this.mainWindow = null
      }
    })

    this.mainWindow = win
    return win
  }

  showOrCreateMainWindow(): BrowserWindow {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return this.createMainWindow()
    }
    this.mainWindow.show()
    this.mainWindow.focus()
    return this.mainWindow
  }

  /** The page is alive and handling the close, so stop the countdown: the user may take any time to decide. */
  acknowledgeClose(): void {
    clearTimeout(this.closeAnswerTimer)
  }

  continueClose(): void {
    this.acknowledgeClose()
    this.appCloseResolutionInProgress = false
    this.appCloseResolved = true
    this.mainWindow?.close()
  }

  cancelClose(): void {
    this.acknowledgeClose()
    this.appCloseResolutionInProgress = false
  }

  createDetachedPanelWindow(moduleId: string, panelId: string, title?: string, behind = false): BrowserWindow {
    const existing = this.detachedPanelWindows.get(moduleId)
    // A window that is already open never takes focus: it would jump in front of the one being worked in.
    if (existing && !existing.isDestroyed()) return existing

    const win = new BrowserWindow({
      width: 1080,
      height: 760,
      minWidth: 720,
      minHeight: 480,
      titleBarStyle: 'hiddenInset',
      backgroundColor: '#12161c',
      show: false,
      webPreferences: {
        preload: path.join(this.dirname, 'preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    })

    win.setTitle(`arcRelay · ${title ?? panelId}`)
    win.once('ready-to-show', () => (behind ? win.showInactive() : win.show()))
    loadRenderer(win, {
      isDev: this.isDev,
      distIndexPath: path.join(this.dirname, '../dist/index.html'),
      query: { detachedPanel: panelId, detachedModule: moduleId },
    })
    this.detachedPanelWindows.set(moduleId, win)

    win.on('closed', () => {
      this.detachedPanelWindows.delete(moduleId)
      if (this.suppressedDetachedPanelNotifications.has(moduleId)) {
        this.suppressedDetachedPanelNotifications.delete(moduleId)
        return
      }
      this.notifyDetachedPanelClosed(moduleId)
    })

    return win
  }

  closeDetachedPanelWindow(moduleId: string, suppressNotification = true): void {
    const win = this.detachedPanelWindows.get(moduleId)
    if (!win || win.isDestroyed()) return
    if (suppressNotification) {
      this.suppressedDetachedPanelNotifications.add(moduleId)
    }
    win.close()
  }

  syncDetachedPanels(modules: DetachedPanelPayload[]): void {
    const desired = new Set(modules.map((module) => module.moduleId))
    for (const module of modules) {
      this.createDetachedPanelWindow(module.moduleId, module.panelId, module.title, true)
    }
    for (const [moduleId] of this.detachedPanelWindows) {
      if (!desired.has(moduleId)) {
        this.closeDetachedPanelWindow(moduleId, true)
      }
    }
  }

  private notifyDetachedPanelClosed(moduleId: string): void {
    if (this.mainWindow && !this.mainWindow.isDestroyed()) {
      this.mainWindow.webContents.send('workspace:detached-panel-closed', moduleId)
    }
  }
}
