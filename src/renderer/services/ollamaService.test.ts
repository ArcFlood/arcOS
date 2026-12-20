import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { streamOllamaChat } from './ollamaService'

describe('streamOllamaChat timeout', () => {
  let emit: (event: object) => void
  const streamAbort = vi.fn()

  beforeEach(() => {
    vi.useFakeTimers()
    streamAbort.mockReset()
    vi.stubGlobal('window', {
      setTimeout, clearTimeout,
      electron: {
        onStreamEvent: (_id: string, callback: (event: object) => void) => { emit = callback; return () => {} },
        ollamaStreamStart: async () => {},
        streamAbort: async (id: string) => { streamAbort(id) },
      },
    })
  })
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

  const start = () => {
    const callbacks = { onToken: vi.fn(), onComplete: vi.fn(), onError: vi.fn() }
    void streamOllamaChat('m', [], 8192, callbacks)
    return callbacks
  }

  it('lets a long answer finish while tokens keep arriving', () => {
    const callbacks = start()
    for (let i = 0; i < 3; i += 1) {
      vi.advanceTimersByTime(60_000)
      emit({ type: i === 0 ? 'thinking' : 'token', token: 'a' })
    }
    emit({ type: 'done', fullText: 'aa' })
    expect(callbacks.onError).not.toHaveBeenCalled()
    expect(callbacks.onComplete).toHaveBeenCalledWith('aa', undefined)
  })

  it('reports an error when Ollama never sends anything', () => {
    const callbacks = start()
    vi.advanceTimersByTime(90_000)
    expect(callbacks.onError).toHaveBeenCalledOnce()
    expect(streamAbort).toHaveBeenCalledOnce()
  })

  it('reports an error and stops Ollama when the stream goes silent', () => {
    const callbacks = start()
    emit({ type: 'token', token: 'a' })
    vi.advanceTimersByTime(90_000)
    expect(callbacks.onError).toHaveBeenCalledOnce()
    expect(streamAbort).toHaveBeenCalledOnce()
  })
})
