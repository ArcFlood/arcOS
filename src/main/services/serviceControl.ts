import { app } from 'electron'
import { ChildProcess, spawn } from 'child_process'
import fs from 'fs'
import path from 'path'
import { listFabricPatternsCli, shortProblem } from '../integrations/fabric/patterns'
import { getOpenClawServiceInfo } from '../integrations/openclaw/runtime'
import { log } from '../logger'
import { enforceExecutePermission } from '../permissions/policy'
import { runCommandAsync } from './commandRunner'

const FABRIC_NOTE = 'Fabric is a command-line tool. arcRelay runs it on demand, so there is no server to start or stop.'
const ARC_MEMORY_PORT = 8082
const SERVICE_NAMES = new Set(['ollama', 'fabric', 'arc-memory', 'openclaw'])
const serviceProcesses: Record<string, ChildProcess> = {}

function requireServiceName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('service name must be a string')
  }
  const name = value.trim()
  if (!SERVICE_NAMES.has(name)) {
    throw new Error(`Unknown service: ${name}`)
  }
  return name
}

/** `running` is null when the check itself could not run, which says nothing about the service. */
interface ServiceCheck {
  running: boolean | null
  /** Why the check failed, or what is wrong with a service that did respond. */
  problem?: string
  needsSetup?: boolean
}

async function checkHttp(url: string, timeoutMs = 1500): Promise<ServiceCheck> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    return response.ok ? { running: true } : { running: true, problem: `Answered with error ${response.status}` }
  } catch (error) {
    const code = (error as { cause?: { code?: string } }).cause?.code
    if (code === 'ECONNREFUSED') return { running: false }
    return { running: null, problem: code ? `The check failed: ${code}` : `It did not answer within ${timeoutMs / 1000} seconds` }
  }
}

async function checkOllamaProcess(): Promise<ServiceCheck & { pid?: number }> {
  const result = await runCommandAsync('pgrep', ['-x', 'ollama'], { timeoutMs: 1500, maxOutputBytes: 16_000 })
  if (result.success) return { running: true, pid: parseInt(result.stdout) || undefined }
  // pgrep exits with 1 when nothing matches. Anything else means it could not look.
  return result.code === 1 ? { running: false } : { running: null, problem: result.error && shortProblem(result.error) }
}

async function checkFabric(): Promise<ServiceCheck> {
  try {
    await listFabricPatternsCli()
    return { running: true }
  } catch (error) {
    const { code, message } = error as Error & { code?: number | string | null }
    if (code === 'ENOENT') return { running: false, needsSetup: true, problem: 'The fabric command is not installed, or is not on the PATH arcRelay uses.' }
    return { running: code === undefined ? null : false, problem: message }
  }
}

export async function getServiceStatus(requestedName: unknown) {
  try {
    const name = requireServiceName(requestedName)
    if (name === 'ollama') return await checkOllamaProcess()
    if (name === 'fabric') return { ...(await checkFabric()), manageable: false, managementNote: FABRIC_NOTE }
    if (name === 'arc-memory') return await checkHttp(`http://localhost:${ARC_MEMORY_PORT}/status`)
    if (name === 'openclaw') {
      const info = getOpenClawServiceInfo()
      const checks = await Promise.all([checkHttp(info.gatewayCanvasUrl), checkHttp(info.controlUrl)])
      // An error page still proves that OpenClaw is there. Its pages can require a sign-in.
      const check = checks.some(({ running }) => running) ? { running: true } : checks.find(({ running }) => running === null) ?? { running: false }
      return {
        ...check,
        port: info.gatewayPort,
        displayName: 'OpenClaw',
        manageable: false,
        managementNote: 'Managed from the existing .openclaw runtime',
        detailLines: [
          `Gateway mode: ${info.gatewayMode}`,
          `Gateway: ws://${info.bindHost}:${info.gatewayPort}`,
          `Control UI: ${info.controlUrl}`,
        ],
        links: [
          { label: 'Open Control UI', target: info.controlUrl, kind: 'url' },
          { label: 'Open Workspace', target: info.workspacePath, kind: 'path' },
          { label: 'Open Logs', target: info.logsPath, kind: 'path' },
          { label: 'Open Config', target: info.configPath, kind: 'path' },
        ],
      }
    }
  } catch (error) { return { running: null, problem: String(error) } }
  return { running: null, problem: 'Unknown service' }
}

const STOP_CHECKS = 6
const STOP_CHECK_INTERVAL_MS = 500

/** A signal is only a request, so look until the service is gone. */
async function confirmStopped(name: string): Promise<{ success: boolean; error?: string }> {
  let running: boolean | null = null
  for (let check = 0; check < STOP_CHECKS; check++) {
    await new Promise((resolve) => setTimeout(resolve, STOP_CHECK_INTERVAL_MS))
    running = (await getServiceStatus(name)).running
    if (running === false) return { success: true }
  }
  return { success: false, error: running ? `${name} is still running after arcRelay asked it to stop.` : `arcRelay asked ${name} to stop, but could not confirm that it did.` }
}

export function startService(requestedName: unknown) {
  try {
    const name = requireServiceName(requestedName)
    const denied = enforceExecutePermission(`starting service ${name}`)
    if (denied) return denied
    if (name === 'ollama') {
      const p = spawn('ollama', ['serve'], {
        detached: true,
        stdio: 'ignore',
      })
      p.unref(); serviceProcesses[name] = p
      return { success: true }
    }
    if (name === 'fabric') {
      return { success: false, error: FABRIC_NOTE }
    }
    if (name === 'arc-memory') {
      const memDir = app.isPackaged
        ? path.join(process.resourcesPath, 'memory-service')
        : path.join(app.getAppPath(), 'memory-service')

      if (!fs.existsSync(memDir)) {
        const error = `ARC-Memory resources not found at ${memDir}`
        log.error('ARC-Memory start failed', error)
        return { success: false, error }
      }

      const p = spawn('uv', ['run', 'arc-serve'], {
        cwd: memDir,
        detached: true,
        stdio: 'ignore',
      })
      p.unref(); serviceProcesses[name] = p
      return { success: true }
    }
    if (name === 'openclaw') {
      return { success: false, error: 'OpenClaw is linked from ~/.openclaw and is not started by arcRelay yet.' }
    }
  } catch (e) { return { success: false, error: String(e) } }
  return { success: false, error: 'Unknown service' }
}

async function killPortListeners(port: number): Promise<void> {
  const listeners = await runCommandAsync('lsof', ['-ti', `tcp:${port}`, '-sTCP:LISTEN'], { timeoutMs: 1500, maxOutputBytes: 16_000 })
  const pids = listeners.stdout.split('\n').map((line) => line.trim()).filter((pid) => /^\d+$/.test(pid))
  if (pids.length) await runCommandAsync('kill', pids, { timeoutMs: 1500 })
}

export async function stopService(requestedName: unknown) {
  try {
    const name = requireServiceName(requestedName)
    const denied = enforceExecutePermission(`stopping service ${name}`)
    if (denied) return denied
    if (serviceProcesses[name]) { serviceProcesses[name].kill(); delete serviceProcesses[name] }
    if (name === 'ollama') {
      await runCommandAsync('pkill', ['-x', 'ollama'], { timeoutMs: 1500 })
    }
    if (name === 'fabric') {
      return { success: false, error: FABRIC_NOTE }
    }
    if (name === 'arc-memory') {
      // startService runs `uv run arc-serve`, and uv runs the arc-serve script in its own environment.
      await runCommandAsync('pkill', ['-f', '(uv run |/bin/)arc-serve$'], { timeoutMs: 1500 })
      // memory-service/README.md starts it by hand with `python -m mcp_server.server`, so stop whatever holds its port.
      await killPortListeners(ARC_MEMORY_PORT)
    }
    if (name === 'openclaw') {
      return { success: false, error: 'OpenClaw is managed outside arcRelay right now.' }
    }
    return await confirmStopped(name)
  } catch (e) { return { success: false, error: String(e) } }
}

export function stopManagedServiceProcesses(): void {
  Object.values(serviceProcesses).forEach((processHandle) => {
    try {
      processHandle.kill()
    } catch {
      // Best-effort child cleanup during shutdown.
    }
  })
}
