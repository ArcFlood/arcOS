import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { executeCanonicalChain } from './canonicalChainService'
import { failedRequestSteps, latestFlowSteps, stoppedRequestSteps } from './flowSteps'
import { useTraceStore } from '../stores/traceStore'

const trace = useTraceStore.getState
const states = () => Object.fromEntries((latestFlowSteps(trace().entries) ?? []).map((step) => [step.id, step.state]))

interface Scenario { openClaw?: boolean; fabric?: boolean; analysis?: object; patterns?: string[]; fabricEvent?: object }

async function runChain(requestId: string, { openClaw = true, fabric = true, analysis = { should_use_fabric: false }, patterns = ['summarize'], fabricEvent = { type: 'done', fullText: 'short' } }: Scenario = {}) {
  let emit: (event: object) => void = () => {}
  vi.stubGlobal('window', { electron: {
    loadArcPrompts: async () => ({ success: true, content: 'rules', source: 'test' }),
    openClawContext: async () => ({ success: true, files: [] }),
    openClawAnalyze: async () => ('error' in analysis ? { success: false, ...analysis } : { success: true, analysis }),
    fabricListPatterns: async () => ({ success: true, patterns }),
    onStreamEvent: (_id: string, callback: (event: object) => void) => { emit = callback; return () => {} },
    fabricRunPattern: async () => emit(fabricEvent),
  } })
  await executeCanonicalChain({
    requestId, prompt: 'Hello', conversationId: 'c1', conversationHistory: [], isConversationStart: true, memoryCitations: [], plugin: null,
    chooseRoute: () => ({ tier: 'ollama', reason: '', initialTier: 'ollama', initialReason: '', fallbackToLocal: false, modelId: 'local' }),
    services: { openClawRunning: openClaw, fabricRunning: fabric },
  })
}

beforeEach(() => trace().clearEntries())
afterEach(() => vi.unstubAllGlobals())

const wantsFabric = { should_use_fabric: true, fabric_pattern: 'summarize' }

describe('the steps of a request', () => {
  it('has none before the first request', () => {
    expect(latestFlowSteps([])).toBeNull()
  })

  it.each<[string, Scenario, string, string]>([
    ['complete', { analysis: wantsFabric }, 'working', 'working'],
    ['planned without Fabric', {}, 'working', 'skipped'],
    ['with OpenClaw off', { openClaw: false }, 'off', 'skipped'],
    ['with a failed plan', { analysis: { error: 'gateway' } }, 'failed', 'skipped'],
    ['with a Fabric error', { analysis: wantsFabric, fabricEvent: { type: 'error', error: 'no vendor' } }, 'working', 'failed'],
    ['needing Fabric while it is off', { analysis: wantsFabric, fabric: false }, 'working', 'off'],
    ['wanting a pattern that is not installed', { analysis: wantsFabric, patterns: [] }, 'working', 'failed'],
  ])('%s', async (_name, scenario, plan, fabric) => {
    await runChain('r1', scenario)
    expect(states()).toEqual({ plan, fabric, model: 'unknown', reply: 'unknown' })
  })

  it('does not call work finished that stopped half way', () => {
    trace().appendEntry({ source: 'service', level: 'info', title: '', requestId: 'r1', steps: { plan: { state: 'busy', detail: '' } } })
    expect(states().plan).toBe('busy')
    trace().appendEntry({ source: 'chat', level: 'error', title: '', requestId: 'r1', steps: { reply: { state: 'failed', detail: 'crash' } } })
    expect(states()).toMatchObject({ plan: 'failed', reply: 'failed' })
  })
})

it('says Fabric was not asked when there was no plan', async () => {
  await runChain('r1', { openClaw: false })
  expect(latestFlowSteps(trace().entries)?.find((step) => step.id === 'fabric')?.detail).toBe('No plan, so nothing asked for Fabric')
})

describe('the latest request', () => {
  it('decides the mode alone', async () => {
    await runChain('r1', { openClaw: false })
    expect(trace().executionSummary('c1').degradedMode).toBe(true)
    await runChain('r2')
    expect(trace().executionSummary('c1').degradedMode).toBe(false)
    expect(states()).toMatchObject({ plan: 'working' })
  })

  it('is not changed by a service problem outside it', async () => {
    await runChain('r1')
    trace().appendEntry({ source: 'service', level: 'warn', title: 'Voice: off' })
    expect(trace().executionSummary('c1').degradedMode).toBe(false)
    expect(states()).toMatchObject({ plan: 'working' })
  })

  it('keeps its own steps when an older request reports late', async () => {
    await runChain('r1')
    await runChain('r2', { openClaw: false })
    trace().appendEntry({ source: 'chat', level: 'success', title: '', requestId: 'r1', steps: { reply: { state: 'working', detail: '' } } })
    expect(states()).toMatchObject({ plan: 'off', reply: 'unknown' })
  })
})

it('blames the model when it never answered, and the reply when it stopped part way', () => {
  expect(failedRequestSteps(false, 'no models')).toEqual({ model: { state: 'failed', detail: 'no models' }, reply: { state: 'skipped', detail: 'The model did not answer' } })
  expect(failedRequestSteps(true, 'cut off')).toEqual({ reply: { state: 'failed', detail: 'cut off' } })
})

it('blames the model only once the request was sent to it', () => {
  expect(stoppedRequestSteps(false, false, 'no route')).toEqual({ reply: { state: 'failed', detail: 'no route' } })
  expect(stoppedRequestSteps(true, false, 'no models')).toEqual(failedRequestSteps(false, 'no models'))
  expect(stoppedRequestSteps(true, true, 'cut off')).toEqual(failedRequestSteps(true, 'cut off'))
})

it('shows a stop before the model as Model not reached', () => {
  trace().appendEntry({ source: 'system', level: 'error', title: '', requestId: 'r1', steps: stoppedRequestSteps(false, false, 'no route') })
  expect(latestFlowSteps(trace().entries)?.find((step) => step.id === 'model')).toMatchObject({ state: 'unknown', detail: 'Not reached' })
})

it('keeps a running request busy, with later steps not started', () => {
  trace().appendEntry({ source: 'service', level: 'info', title: '', requestId: 'r1', steps: { plan: { state: 'busy', detail: 'Planning' } } })
  expect(latestFlowSteps(trace().entries)?.map((step) => [step.id, step.state, step.detail])).toEqual([
    ['plan', 'busy', 'Planning'], ['fabric', 'unknown', 'Not started'], ['model', 'unknown', 'Not started'], ['reply', 'unknown', 'Not started'],
  ])
  trace().appendEntry({ source: 'chat', level: 'error', title: '', requestId: 'r1', steps: { reply: { state: 'failed', detail: 'crash' } } })
  expect(latestFlowSteps(trace().entries)?.find((step) => step.id === 'fabric')?.detail).toBe('Not reached')
})
