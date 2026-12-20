import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { fakeElectron, seedWorkspace } from './fakeElectron.ts'

type StreamEvent = { type: string; token?: string; fullText?: string; mode?: string; error?: string }

/** Runs a stream and collects its events until it finishes. */
function collect(streamId: string, start: () => Promise<void>): Promise<StreamEvent[]> {
  return new Promise((resolve) => {
    const events: StreamEvent[] = []
    fakeElectron.onStreamEvent(streamId, (raw) => {
      const event = raw as StreamEvent
      events.push(event)
      if (event.type === 'done' || event.type === 'error') resolve(events)
    })
    void start()
  })
}

const chat = (streamId: string, content: string) =>
  collect(streamId, () => fakeElectron.ollamaStreamStart({ streamId, model: 'qwen3:14b', numCtx: 8192, messages: [{ role: 'user', content }] }))

const analyze = (prompt: string) =>
  fakeElectron.openClawAnalyze({ conversationId: 'c', prompt, conversationSection: '', memorySection: '', pluginSummary: '' })

const last = <T>(items: T[]) => items[items.length - 1]

const LAYOUT_KEY = 'arcos-workspace-v2'
const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  },
})

beforeEach(() => storage.clear())

test('a first visit opens Terminal, Routing and Transparency', () => {
  seedWorkspace()
  const { layout } = JSON.parse(storage.get(LAYOUT_KEY)!)
  assert.deepEqual(layout.modules.map((module: { panelId: string }) => module.panelId), ['chat', 'routing', 'transparency'])
})

test('a rearranged workspace is kept', () => {
  storage.set(LAYOUT_KEY, '{"layout":{"rows":3,"columns":2,"modules":[]}}')
  seedWorkspace()
  assert.equal(JSON.parse(storage.get(LAYOUT_KEY)!).layout.rows, 3)
})

test('every Terminal in the saved workspace has a conversation after a reload', async () => {
  storage.set(LAYOUT_KEY, JSON.stringify({
    layout: { modules: [{ conversationId: 'a' }] },
    pages: [{ layout: { modules: [{ conversationId: 'a' }, { conversationId: 'b' }] } }],
  }))
  const { data } = await fakeElectron.db.conversations.list()
  assert.deepEqual(data?.map((row) => row.id), ['a', 'b'])
})

test('saved settings can be read back', async () => {
  await fakeElectron.db.settings.set('app-settings', '{"routingMode":"auto"}')
  assert.equal((await fakeElectron.db.settings.get('app-settings')).value, '{"routingMode":"auto"}')
})

test('the runtime status succeeds, because Dev Tools retries a failure forever', async () => {
  const { success, status } = await fakeElectron.codingRuntimeStatus()
  assert.ok(success && status)
})

test('a normal prompt thinks first, then streams the reply it finishes with', async () => {
  const events = await chat('normal', 'Summarize my week')
  assert.equal(events[0].type, 'thinking')
  const tokens = events.filter((event) => event.type === 'token')
  assert.ok(tokens.length > 5)
  assert.equal(last(events).type, 'done')
  assert.equal(last(events).fullText, tokens.map((event) => event.token).join(''))
})

test('a normal prompt asks for a Fabric pattern that is installed', async () => {
  const { analysis } = await analyze('Summarize my week')
  const { patterns } = await fakeElectron.fabricListPatterns()
  assert.equal(analysis?.should_use_fabric, true)
  assert.ok(patterns.includes(analysis!.fabric_pattern!))
})

test('a Fabric pattern reports its mode, then finishes', async () => {
  const events = await collect('fabric', () => fakeElectron.fabricRunPattern({ streamId: 'fabric', pattern: 'summarize', input: 'x' }))
  assert.equal(events[0].type, 'meta')
  assert.equal(last(events).type, 'done')
})

test('the routing log returns what was added', async () => {
  await fakeElectron.routingAppend({ timestamp: '2026-01-01T00:00:00Z', queryPreview: 'q', chosenTier: 'ollama', reason: 'r', confidence: 1, wasOverridden: false })
  assert.equal(last((await fakeElectron.routingGetEntries()).entries).queryPreview, 'q')
})

test('demo:nofabric skips Fabric', async () => {
  const { success, analysis } = await analyze('demo:nofabric What time is standup?')
  assert.equal(success, true)
  assert.equal(analysis?.should_use_fabric, false)
})

test('demo:degraded fails the OpenClaw analysis', async () => {
  const { success, error } = await analyze('demo:degraded Summarize my week')
  assert.equal(success, false)
  assert.ok(error)
})

test('demo:error fails partway through the reply', async () => {
  const events = await chat('error', 'demo:error Summarize my week')
  assert.ok(events.some((event) => event.type === 'token'))
  assert.equal(last(events).type, 'error')
})

test('a normal prompt succeeds after demo:error appears in the thread summary', async () => {
  const events = await chat('after-error', 'Try again\n\n## Per-Message Chain Context\nUSER: demo:error Summarize my week')
  assert.equal(last(events).type, 'done')
})

test('stopping a stream ends its events', async () => {
  let count = 0
  fakeElectron.onStreamEvent('stopped', () => {
    count += 1
    if (count === 3) void fakeElectron.streamAbort('stopped')
  })
  await fakeElectron.ollamaStreamStart({ streamId: 'stopped', model: 'qwen3:14b', numCtx: 8192, messages: [{ role: 'user', content: 'Hi' }] })
  assert.equal(count, 3)
})

test('pulling a model reports an error instead of waiting forever', async () => {
  const events = await collect('pull', () => fakeElectron.ollamaPullModel({ streamId: 'pull', modelName: 'any' }))
  assert.equal(last(events).type, 'error')
})

test('a normal prompt has every service and step it needs to avoid a degraded path', async () => {
  for (const service of ['ollama', 'openclaw', 'fabric'] as const) {
    assert.equal((await fakeElectron.serviceStatus(service)).running, true, service)
  }
  assert.equal((await fakeElectron.openClawContext()).success, true)
  const vaultWrite = fakeElectron.memoryVaultWrite as () => Promise<{ success: boolean }>
  assert.equal((await vaultWrite()).success, true)
})

test('the chain still uses the heading that ends the new prompt', () => {
  const chain = readFileSync(new URL('../services/canonicalChainService.ts', import.meta.url), 'utf8')
  assert.ok(chain.includes("'## Per-Message Chain Context'"))
})

test('a reply still finishes when a hidden tab slows its timers', async (t) => {
  const realSetTimeout = globalThis.setTimeout
  t.after(() => void (globalThis.setTimeout = realSetTimeout))
  globalThis.setTimeout = ((run: () => void) => realSetTimeout(run, 1000)) as typeof setTimeout
  const started = Date.now()
  assert.equal(last(await chat('hidden-tab', 'Summarize my week')).type, 'done')
  assert.ok(Date.now() - started < 4000)
})
