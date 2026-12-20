import { shell, type IpcMain } from 'electron'
import { getAuditDir, listAuditReports, readAuditReport, runAudit } from '../audit/auditEngine'
import { enforceWritePermission } from '../permissions/policy'
import { optionalInteger, requireString } from './validation'

export function registerAuditIpc(ipcMain: IpcMain): void {
  // The daily scheduled audit calls runAudit directly and runs in every mode, as the owner chose.
  ipcMain.handle('audit:run', async () => {
    const denied = enforceWritePermission('run an audit and save its report')
    if (denied) return denied
    try {
      const report = await runAudit()
      return { success: true, report }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('audit:list', (_event, limit?: number) => {
    try {
      return { success: true, reports: listAuditReports(optionalInteger(limit, 'audit list limit', 30, 1, 200)) }
    } catch (e) {
      return { success: false, reports: [], error: String(e) }
    }
  })

  ipcMain.handle('audit:read', (_event, filePath: string) => {
    try {
      const report = readAuditReport(requireString(filePath, 'audit report path', 4096))
      return { success: !!report, report }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('audit:open-dir', () => {
    shell.openPath(getAuditDir())
    return { success: true }
  })
}
