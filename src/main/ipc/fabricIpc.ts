import { spawn } from 'child_process'
import type { IpcMain } from 'electron'
import { listFabricPatternsCli } from '../integrations/fabric/patterns'
import { log } from '../logger'
import { optionalString, requireObject, requireString } from './validation'

export function registerFabricIpc(
  ipcMain: IpcMain,
  activeStreams: Map<string, AbortController>,
  enforceExecutePermission: (action: string) => { error: string } | null,
): void {
  ipcMain.handle('fabric-list-patterns', async () => {
    try {
      return { success: true, patterns: await listFabricPatternsCli() }
    } catch (error) {
      log.error('Fabric pattern list error', String(error))
      return { success: false, patterns: [] }
    }
  })

  ipcMain.handle('fabric-run-pattern', async (event, params: unknown) => {
    const payload = requireObject(params, 'Fabric run payload')
    const streamId = requireString(payload.streamId, 'stream id', 200)
    const pattern = requireString(payload.pattern, 'Fabric pattern', 200)
    const input = requireString(payload.input, 'Fabric input', 500_000)
    const model = optionalString(payload.model, 'Fabric model', 200)

    const emit = (data: object) => {
      if (!event.sender.isDestroyed()) {
        event.sender.send(`stream-${streamId}`, data)
      }
    }

    const denied = enforceExecutePermission(`run Fabric pattern ${pattern}`)
    if (denied) {
      // The renderer reads only stream events, so without this the run would never end.
      emit({ type: 'error', error: denied.error })
      return
    }

    const controller = new AbortController()
    activeStreams.set(streamId, controller)

    const runViaCli = async () => {
      emit({ type: 'meta', mode: 'cli', stage: 'Fabric' })
      let fullText = ''
      let errText = ''
      const args = model
        ? ['-m', model, '--pattern', pattern, '--stream']
        : ['--pattern', pattern, '--stream']
      const child = spawn('fabric', args, {
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...process.env,
          OLLAMA_HTTP_TIMEOUT: process.env.OLLAMA_HTTP_TIMEOUT ?? '300s',
        },
      })

      controller.signal.addEventListener('abort', () => {
        try {
          child.kill()
        } catch {
          // Best-effort process cleanup only.
        }
      })

      // Fabric can exit before it reads the input; the exit code reports why.
      child.stdin.on('error', () => {})
      child.stdin.write(input)
      child.stdin.end()

      child.stdout.on('data', (chunk: Buffer | string) => {
        const token = chunk.toString()
        if (!token) return
        fullText += token
        emit({ type: 'token', token })
      })

      child.stderr.on('data', (chunk: Buffer | string) => {
        errText += chunk.toString()
      })

      await new Promise<void>((resolve, reject) => {
        child.on('error', reject)
        child.on('close', (code) => {
          if (controller.signal.aborted) {
            resolve()
            return
          }
          if (code === 0) {
            emit({ type: 'done', fullText })
            resolve()
            return
          }
          reject(new Error(errText.trim() || `Fabric exited with code ${code ?? 'unknown'}`))
        })
      })
    }

    try {
      await runViaCli()
    } catch (error) {
      emit({ type: 'error', error: String(error) })
    } finally {
      activeStreams.delete(streamId)
    }
  })
}
