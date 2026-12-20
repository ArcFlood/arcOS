import { BrowserWindow, type IpcMain } from 'electron'
import {
  getWatchdogStatus,
  subscribeWatchdogWindow,
  triggerSweep,
} from '../watchdog/serviceWatchdog'

export function registerWatchdogIpc(ipcMain: IpcMain): void {
  ipcMain.handle('watchdog:status', () => {
    try {
      return { success: true, status: getWatchdogStatus() }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('watchdog:sweep', () => {
    try {
      triggerSweep()
      return { success: true }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  // There is no unsubscribe: panels share their window, so one closing panel would silence the rest.
  ipcMain.handle('watchdog:subscribe', (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (win) subscribeWatchdogWindow(win)
    return { success: true }
  })
}
