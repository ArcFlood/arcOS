import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { executeCanonicalChain, type CanonicalChainOptions } from './canonicalChainService'
import { useTraceStore } from '../stores/traceStore'
import type { ModelTier } from '../stores/types'

let emit: (event: object) => void = () => {}
const fabricRunPattern = vi.fn()

function stubElectron(fabricOutput = 'fabric result') {
  fabricRunPattern.mockReset()
  fabricRunPattern.mockImplementation(async () => { emit({ type: 'done', fullText: fabricOutput }) })
  vi.stubGlobal('window', {
    electron: {
      loadArcPrompts: async () => ({ success: true, content: 'PAI CORE RULES', source: 'test' }),
      openClawContext: async () => ({ success: true, files: [] }),
      openClawAnalyze: async () => ({
        success: true,
        analysis: { summary: 's', intent: 'i', recommended_tier: 'arc-sonnet', should_use_fabric: true, fabric_pattern: 'review_code' },
      }),
      fabricListPatterns: async () => ({ success: true, patterns: ['review_code'] }),
      onStreamEvent: (_id: string, callback: (event: object) => void) => { emit = callback; return () => {} },
      fabricRunPattern,
    },
  })
}

function options(tier: ModelTier, overrides: Partial<CanonicalChainOptions> = {}): CanonicalChainOptions {
  return {
    requestId: 'r1',
    prompt: 'Review this code',
    conversationId: 'c1',
    conversationHistory: [],
    isConversationStart: true,
    memoryCitations: [],
    plugin: null,
    chooseRoute: () => ({
      tier, reason: 'test', initialTier: tier, initialReason: 'test', fallbackToLocal: false,
      modelId: tier === 'ollama' ? 'qwen3:14b' : 'claude-sonnet-4-6',
    }),
    services: { openClawRunning: true, fabricRunning: true },
    ...overrides,
  }
}

describe('executeCanonicalChain', () => {
  beforeEach(() => stubElectron())
  afterEach(() => vi.unstubAllGlobals())

  it('chooses the model from the OpenClaw suggestion before Fabric runs, and runs Fabric on it', async () => {
    const opts = options('arc-sonnet')
    const chooseRoute = vi.fn(opts.chooseRoute)
    const result = await executeCanonicalChain({ ...opts, chooseRoute })

    expect(chooseRoute).toHaveBeenCalledWith('arc-sonnet')
    expect(fabricRunPattern).toHaveBeenCalledWith(expect.objectContaining({ model: 'claude-sonnet-4-6' }))
    expect(result.route.tier).toBe('arc-sonnet')
  })

  it('gives Claude the full Fabric output that the local model gets cut', async () => {
    stubElectron(`${'x'.repeat(5000)}END`)
    expect((await executeCanonicalChain(options('arc-sonnet'))).rebuiltUserPrompt).toContain('END')
    expect((await executeCanonicalChain(options('ollama'))).rebuiltUserPrompt).not.toContain('END')
  })

  it('reports an estimated cost only when Fabric ran on a paid model', async () => {
    expect((await executeCanonicalChain(options('arc-sonnet'))).diagnostics.fabric.estimatedCost).toBeGreaterThan(0)
    expect((await executeCanonicalChain(options('ollama'))).diagnostics.fabric.estimatedCost).toBe(0)
  })

  it('counts input and output tokens at the Sonnet price', async () => {
    const { fabric } = (await executeCanonicalChain(options('arc-sonnet'))).diagnostics
    const input = fabricRunPattern.mock.calls[0][0].input as string
    const expected = (Math.ceil(input.length / 4) * 3 + Math.ceil(fabric.output!.length / 4) * 15) / 1_000_000
    expect(fabric.estimatedCost).toBeCloseTo(expected, 8)
  })

  it('still answers when Fabric fails', async () => {
    fabricRunPattern.mockImplementation(async () => { emit({ type: 'error', error: 'no vendor' }) })
    const result = await executeCanonicalChain(options('arc-sonnet'))
    expect(result.diagnostics.fabric).toMatchObject({ executed: false, estimatedCost: 0 })
    expect(result.diagnostics.fabric.error).toContain('no vendor')
    expect(result.rebuiltUserPrompt).toContain('Review this code')
  })

  it('still answers when the permission policy refuses OpenClaw', async () => {
    const denied = { success: false, permissionDenied: true, error: 'Execute actions are not allowed in readonly mode.' }
    Object.assign(window.electron, { openClawAnalyze: async () => denied })
    const result = await executeCanonicalChain(options('arc-sonnet'))
    expect(result.diagnostics).toMatchObject({ chainPath: 'degraded-fallback', openClawError: denied.error })
    expect(fabricRunPattern).not.toHaveBeenCalled()
    expect(result.rebuiltUserPrompt).toContain('Review this code')
  })

  it.each([
    ['planned', { success: true, analysis: { summary: 'Plan', should_use_fabric: false } }, 'Plan Took 12.0 s.'],
    ['failed', { success: false, error: 'It timed out.' }, 'It timed out. Took 12.0 s.'],
  ])('says in the trace how long OpenClaw took when it %s', async (_name, result, detail) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    Object.assign(window.electron, { openClawAnalyze: async () => { vi.advanceTimersByTime(12_000); return result } })
    await executeCanonicalChain(options('ollama'))
    vi.useRealTimers()
    expect(useTraceStore.getState().entries.map((entry) => entry.detail)).toContain(detail)
  })

  it('puts the text of staged memory in the final prompt, not only its title', async () => {
    const result = await executeCanonicalChain(options('ollama', {
      memoryCitations: [{
        title: 'Deploy notes', date: '2026-01-01', source_type: 'obsidian', source_path: '/v/a.md',
        excerpt: 'The server port is 4821', score: 1, obsidian_uri: '',
      }],
    }))
    expect(result.rebuiltUserPrompt).toContain('The server port is 4821')
  })

  it('sends the PAI system prompt on follow-up messages too', async () => {
    const result = await executeCanonicalChain(options('ollama', {
      isConversationStart: false,
      conversationHistory: [{ role: 'user', content: 'hi' }, { role: 'assistant', content: 'hello' }],
    }))
    expect(result.rebuiltSystemPrompt).toContain('PAI CORE RULES')
    expect(result.usesPaiSystemPrompt).toBe(true)
  })
})
