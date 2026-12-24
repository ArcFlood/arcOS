import os from 'os'
import { shell, type IpcMain } from 'electron'
import { chainArtifactPath, writeChainArtifact, type ChainArtifact } from '../chainHistory'
import { getRegisteredHooks } from '../hooks/hookRegistry'
import { analyzeWithOpenClaw, type OpenClawAnalysisRequest } from '../integrations/openclaw/analysis'
import { getOpenClawServiceInfo, loadOpenClawContext, type OpenClawRuntime } from '../integrations/openclaw/runtime'
import { requireHttpUrl, requireObject, requireString, optionalString } from './validation'
import { getCodingRuntimeStatus, resolveActiveRepositoryPath } from '../services/codingRuntimeStatus'
import { getHestiaSystemMetrics, type HestiaSystemMetrics } from '../services/hestiaMetrics'
import { deleteOllamaModel, listOllamaModelDetails, listOllamaModels } from '../services/ollamaModels'
import { loadArcPrompts } from '../services/paiPrompts'
import { getPlatformUpdateCheck } from '../services/platformUpdates'
import { getServiceStatus, startService, stopService } from '../services/serviceControl'
import { getVoiceServerStatus, sendVoiceNotification, synthesizeElevenLabsAudio } from '../services/voiceService'

type RuntimeStatusIpcDeps = {
  appPath: string
  getCodingRuntimePaths: () => {
    appPath: string
    dirname: string
    cwd: string
    environment: 'development' | 'packaged'
  }
  findOpenClawRuntime: () => OpenClawRuntime
  enforceExecutePermission: (action: string) => unknown
  enforceRunPermission: (action: string) => unknown
  enforceAutomaticWritePermission: (action: string, targetPath: string) => unknown
}

// The exact paths the UI links to. Not "anything inside these folders": opening a file there could run it.
async function isLinkedPath(targetPath: string, deps: RuntimeStatusIpcDeps): Promise<boolean> {
  const { workspacePath, logsPath, configPath } = getOpenClawServiceInfo()
  if ([workspacePath, logsPath, configPath].includes(targetPath)) return true
  if (getRegisteredHooks().some((hook) => hook.sourceFile === targetPath)) return true
  return targetPath === await resolveActiveRepositoryPath(deps.getCodingRuntimePaths())
}

export function registerRuntimeStatusIpc(ipcMain: IpcMain, deps: RuntimeStatusIpcDeps): void {
  ipcMain.handle('load-arc-prompts', async () => {
    return loadArcPrompts()
  })

  ipcMain.handle('ollama-list-models', async () => {
    return listOllamaModels()
  })

  ipcMain.handle('ollama-list-model-details', async () => {
    return listOllamaModelDetails()
  })

  ipcMain.handle('service-status', (_event, requestedName: unknown) => getServiceStatus(requestedName))
  ipcMain.handle('service-start', (_event, requestedName: unknown) => startService(requestedName))
  ipcMain.handle('service-stop', (_event, requestedName: unknown) => stopService(requestedName))

  ipcMain.handle('open-external', (_event, requestedUrl: unknown) => {
    try {
      shell.openExternal(requireHttpUrl(requestedUrl, 'external URL'))
      return { success: true }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('openclaw-context', () => {
    try {
      return { success: true, ...loadOpenClawContext() }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('openclaw:analyze', async (_event, request: OpenClawAnalysisRequest) => {
    try {
      const denied = deps.enforceRunPermission('run OpenClaw')
      if (denied) return denied
      const result = await analyzeWithOpenClaw(request)
      return { success: true, ...result }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('chain:capture-save', (_event, artifact: ChainArtifact) => {
    try {
      const denied = deps.enforceAutomaticWritePermission('saving chain history', chainArtifactPath(artifact))
      if (denied) return denied
      const filePath = writeChainArtifact(artifact)
      return { success: true, filePath }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('open-path', async (_event, requestedPath: unknown) => {
    try {
      const targetPath = requireString(requestedPath, 'target path', 4096)
      if (!await isLinkedPath(targetPath, deps)) throw new Error('This path is not one arcRelay links to')
      const denied = deps.enforceExecutePermission(`opening ${targetPath}`)
      if (denied) return denied
      const error = await shell.openPath(targetPath)
      return { success: error.length === 0, error: error || undefined }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('voice:status', async () => {
    return getVoiceServerStatus()
  })

  ipcMain.handle('voice:notify', async (_event, params: unknown) => {
    try {
      const payload = requireObject(params, 'voice notification payload')
      return sendVoiceNotification({
        message: requireString(payload.message, 'voice message', 10_000),
        title: optionalString(payload.title, 'voice title', 200),
        voiceId: optionalString(payload.voiceId, 'voice id', 200),
      })
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('voice:synthesize', async (_event, params: unknown) => {
    try {
      const payload = requireObject(params, 'voice synthesis payload')
      return synthesizeElevenLabsAudio({
        message: requireString(payload.message, 'voice message', 10_000),
        voiceId: optionalString(payload.voiceId, 'voice id', 200),
      })
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('coding-runtime:status', async () => {
    try {
      return { success: true, status: await getCodingRuntimeStatus(deps.getCodingRuntimePaths()) }
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('platform-updates:check', async () => {
    try {
      return await getPlatformUpdateCheck(deps.findOpenClawRuntime)
    } catch (e) {
      return {
        success: false,
        checkedAt: new Date().toISOString(),
        policy: 'check-only-manual-approval' as const,
        targets: [],
        error: String(e),
      }
    }
  })

  ipcMain.handle('hestia:system-metrics', async () => {
    try {
      return await getHestiaSystemMetrics(await resolveActiveRepositoryPath(deps.getCodingRuntimePaths()) ?? deps.appPath)
    } catch (e) {
      return {
        success: false,
        sampledAt: Date.now(),
        platform: process.platform,
        hostname: os.hostname(),
        uptimeSeconds: 0,
        bootTimeIso: new Date().toISOString(),
        cpu: { model: 'unknown', coreCount: 0, loadAverage: [], totalPercent: 0, cores: [] },
        memory: { totalBytes: 0, freeBytes: 0, usedBytes: 0, usedPercent: 0 },
        disks: [],
        network: [],
        topProcesses: [],
        sensors: { available: false, detail: 'Sensor data unavailable.', temperatures: [], fans: [], power: [], current: [], voltage: [], battery: [] },
        error: String(e),
      } satisfies HestiaSystemMetrics
    }
  })

  ipcMain.handle('ollama-delete-model', async (_event, requestedModelName: unknown) => {
    try {
      const modelName = requireString(requestedModelName, 'model name', 200)
      const denied = deps.enforceExecutePermission(`deleting Ollama model ${modelName}`)
      if (denied) return denied
      return await deleteOllamaModel(modelName)
    } catch (e) {
      return { success: false, error: String(e) }
    }
  })

  ipcMain.handle('tools:list', () => {
    return { success: true, builtinCount: 20 }
  })
}
