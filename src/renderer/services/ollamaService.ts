export interface StreamCallbacks {
  onToken: (token: string) => void
  onThinking?: (token: string) => void
  onComplete: (fullText: string, evalTokens?: number) => void
  onError: (error: Error) => void
}

const SILENCE_TIMEOUT_MS = 90_000

export async function streamOllamaChat(
  model: string,
  messages: Array<{ role: string; content: string }>,
  numCtx: number,
  callbacks: StreamCallbacks
): Promise<void> {
  const streamId = crypto.randomUUID()
  let fullText = ''
  let settled = false

  return new Promise<void>((resolve) => {
    const settle = () => {
      if (settled) return false
      settled = true
      return true
    }

    const onSilence = () => {
      if (!settle()) return
      cleanup()
      void window.electron.streamAbort(streamId)
      callbacks.onError(new Error('Ollama stream timed out: no output for 90 seconds.'))
      resolve()
    }
    let timeout = window.setTimeout(onSilence, SILENCE_TIMEOUT_MS)

    const cleanup = window.electron.onStreamEvent(streamId, (raw) => {
      const data = raw as { type: string; token?: string; fullText?: string; evalTokens?: number; error?: string }
      if (settled) return
      window.clearTimeout(timeout)
      timeout = window.setTimeout(onSilence, SILENCE_TIMEOUT_MS)

      if (data.type === 'token' && data.token) {
        fullText += data.token
        callbacks.onToken(data.token)
      } else if (data.type === 'thinking' && data.token) {
        callbacks.onThinking?.(data.token)
      } else if (data.type === 'done') {
        if (!settle()) return
        window.clearTimeout(timeout)
        cleanup()
        callbacks.onComplete(data.fullText ?? fullText, data.evalTokens)
        resolve()
      } else if (data.type === 'error') {
        if (!settle()) return
        window.clearTimeout(timeout)
        cleanup()
        callbacks.onError(new Error(data.error ?? 'Unknown Ollama error'))
        resolve()
      }
    })

    void window.electron.ollamaStreamStart({ streamId, model, messages, numCtx }).catch((error) => {
      if (!settle()) return
      window.clearTimeout(timeout)
      cleanup()
      callbacks.onError(error instanceof Error ? error : new Error(String(error)))
      resolve()
    })
  })
}

export async function listOllamaModels(): Promise<string[]> {
  const result = await window.electron.ollamaListModels()
  return result.models ?? []
}
