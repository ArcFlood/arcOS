import { app, dialog, type BrowserWindow, type IpcMain } from 'electron'
import { requireObject, requireString } from './validation'

type DetachedPanelPayload = {
  moduleId: string
  panelId: string
  title?: string
}

// shortcut: main has no runtime list of panel ids (the renderer's WorkspacePanelId is a type only), so check the shape.
const PANEL_ID = /^[a-z_-]{1,40}$/
const MAX_DETACHED_MODULES = 100

function toDetachedPanel(value: unknown): DetachedPanelPayload {
  const payload = requireObject(value, 'payload')
  const panelId = payload.panelId
  if (typeof panelId !== 'string' || !PANEL_ID.test(panelId)) throw new Error('panelId is invalid')
  return {
    moduleId: requireString(payload.moduleId, 'moduleId', 100),
    panelId,
    // Only the window's name: a bad one gets a safe fallback, never stops the module's window from opening.
    title: typeof payload.title === 'string' ? payload.title.trim().slice(0, 200) || undefined : undefined,
  }
}

type WindowIpcDeps = {
  getMainWindow: () => BrowserWindow | null
  acknowledgeClose: () => void
  continueClose: () => void
  cancelClose: () => void
  detachPanel: (moduleId: string, panelId: string, title?: string) => void
  redockPanel: (moduleId: string) => void
  syncDetachedPanels: (modules: DetachedPanelPayload[]) => void
}

export function registerWindowIpc(ipcMain: IpcMain, deps: WindowIpcDeps): void {
  ipcMain.handle('get-platform', () => process.platform)

  ipcMain.handle('app-close:choose-terminal-action', async (_event, params: { terminalCount: number }) => {
    deps.acknowledgeClose()
    const mainWindow = deps.getMainWindow()
    if (!mainWindow || mainWindow.isDestroyed()) return { action: 'cancel' }
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'question',
      buttons: ['Save All', 'Archive All', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 3,
      title: 'Close arcRelay',
      message: `${params.terminalCount} active terminal thread${params.terminalCount === 1 ? '' : 's'} found.`,
      detail: 'Save keeps threads available locally. Archive writes them to ARC-Memory and Sessions before closing. Don’t Save deletes them.',
    })
    const actions = ['save', 'archive', 'discard', 'cancel'] as const
    return { action: actions[choice.response] ?? 'cancel' }
  })

  ipcMain.handle('app-close:continue', () => {
    deps.continueClose()
    return { success: true }
  })

  ipcMain.handle('app-close:cancel', () => {
    deps.cancelClose()
    return { success: true }
  })

  ipcMain.handle('workspace:detach-panel', (_event, value: unknown) => {
    let payload: DetachedPanelPayload
    try {
      payload = toDetachedPanel(value)
    } catch (e) {
      return { success: false, error: String(e) }
    }
    deps.detachPanel(payload.moduleId, payload.panelId, payload.title)
    return { success: true }
  })

  ipcMain.handle('workspace:redock-panel', (_event, moduleId: string) => {
    deps.redockPanel(moduleId)
    return { success: true }
  })

  ipcMain.handle('workspace:sync-detached-panels', (_event, value: unknown) => {
    if (!Array.isArray(value) || value.length > MAX_DETACHED_MODULES) {
      return { success: false, error: `modules must be an array of at most ${MAX_DETACHED_MODULES}` }
    }
    const modules = value.flatMap((entry) => {
      try {
        return [toDetachedPanel(entry)]
      } catch {
        return []
      }
    })
    deps.syncDetachedPanels(modules)
    return { success: true }
  })

  ipcMain.handle('app:quit', () => {
    app.quit()
    return { success: true }
  })
}
