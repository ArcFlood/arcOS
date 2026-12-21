import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, test } from 'node:test'
import { serviceViews } from '../services/serviceState.ts'
import type { ServiceStatus } from '../stores/types.ts'
import { loadWorkspace, saveWorkspace } from '../workspace/layoutStorage.ts'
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

const OLD_KEY = 'arcos-workspace-v2'
const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  },
})

beforeEach(() => storage.clear())

function openDemo(query: string) {
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: query } })
}
afterEach(() => openDemo(''))

async function demoStates() {
  const services: ServiceStatus[] = []
  for (const name of ['openclaw', 'fabric', 'ollama', 'arc-memory'] as const) {
    services.push({ name, displayName: name, checkedAt: Date.now() - 1000, ...(await fakeElectron.serviceStatus(name)) })
  }
  const { status } = await fakeElectron.watchdogStatus!()
  const { hasKey } = await fakeElectron.apiKeyHas()
  const { models } = await fakeElectron.ollamaListModels()
  const views = serviceViews({ services, chatModels: models.length, monitor: status!, claudeKey: hasKey, voice: { key: false, voiceId: false } })
  return Object.fromEntries(views.map((view) => [view.id, view.state]))
}

test('each demo preset shows the service states it is named for', async () => {
  assert.deepEqual(await demoStates(), { openclaw: 'working', fabric: 'working', ollama: 'working', 'arc-memory': 'working', claude: 'setup', voice: 'setup' })
  openDemo('?demo=unknown')
  assert.deepEqual(await demoStates(), { openclaw: 'unknown', fabric: 'unknown', ollama: 'unknown', 'arc-memory': 'unknown', claude: 'setup', voice: 'setup' })
  openDemo('?demo=degraded')
  assert.deepEqual(await demoStates(), { openclaw: 'busy', fabric: 'setup', ollama: 'working', 'arc-memory': 'warning', claude: 'key-saved', voice: 'setup' })
  openDemo('?demo=failed')
  assert.deepEqual(await demoStates(), { openclaw: 'off', fabric: 'failed', ollama: 'failed', 'arc-memory': 'off', claude: 'setup', voice: 'setup' })
})

test('a manual monitor check reports to the app', async () => {
  let reported = 0
  const stop = fakeElectron.watchdogOnStatus!(() => void (reported += 1))
  await fakeElectron.watchdogSweep!()
  stop()
  await fakeElectron.watchdogSweep!()
  assert.equal(reported, 1)
})

test('starting a service fails in the failed preset', async () => {
  openDemo('?demo=failed')
  assert.equal((await fakeElectron.serviceStart('arc-memory')).success, false)
})

/** The modules of the first saved page, as name and place on the grid. */
function firstPage() {
  const loaded = loadWorkspace(localStorage)
  assert.equal(loaded.status, 'ok')
  if (loaded.status !== 'ok') return []
  return loaded.workspace.pages[0].layout.modules.map(({ panelId, x, y, w, h }) => [panelId, x, y, w, h])
}

test('a first visit opens Terminal, Routing and Transparency, filling the window', () => {
  seedWorkspace()
  assert.deepEqual(firstPage(), [['chat', 0, 0, 12, 32], ['routing', 12, 0, 6, 32], ['transparency', 18, 0, 6, 32]])
  assert.equal(storage.has(OLD_KEY), false)
})

test('a rearranged workspace is kept', () => {
  const page = { id: 'p', label: 'Mine', createdAt: 0, layout: { modules: [{ id: 'a', panelId: 'tools' as const, x: 2, y: 3, w: 6, h: 11 }] } }
  saveWorkspace(localStorage, { version: 3, activePageId: 'p', activeLayoutId: null, pages: [page], savedLayouts: [] })
  seedWorkspace()
  assert.deepEqual(firstPage(), [['tools', 2, 3, 6, 11]])
})

test('an old saved layout is kept, and opens in the new grid with the same arrangement', () => {
  const old = JSON.stringify({ layout: { rows: 3, columns: 2, modules: [{ id: 'a', panelId: 'routing', column: 2, row: 2, width: 1, height: 2 }] } })
  storage.set(OLD_KEY, old)
  seedWorkspace()
  assert.equal(storage.get(OLD_KEY), old)
  assert.deepEqual(firstPage(), [['routing', 12, 11, 12, 21]])
})

test('a Terminal saved in the new grid has a conversation after a reload', async () => {
  seedWorkspace()
  const { data } = await fakeElectron.db.conversations.list()
  assert.deepEqual(data?.map((row) => row.id), ['demo-terminal'])
})

test('every Terminal in an old saved workspace has a conversation after a reload', async () => {
  const terminal = (conversationId: string) => ({ panelId: 'chat', conversationId, column: 1, row: 1, width: 1, height: 1 })
  storage.set(OLD_KEY, JSON.stringify({
    layout: { modules: [terminal('a')] },
    pages: [{ layout: { modules: [terminal('a'), terminal('b')] } }],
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
  await fakeElectron.routingAppend({ timestamp: '2026-01-01T00:00:00Z', queryPreview: 'q', chosenTier: 'ollama', reason: 'r', wasOverridden: false })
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

test('the demo declares hooks and records their events, with a failure in the failed preset', async () => {
  assert.ok((await fakeElectron.hookGetRegistry!()).hooks!.length > 0)
  assert.ok((await fakeElectron.hookGetRecent!()).events!.length > 0)
  assert.equal((await fakeElectron.hookGetStats!()).stats!.recentFailures, 0)
  openDemo('?demo=failed')
  assert.ok((await fakeElectron.hookGetRecent!()).events!.some((event) => event.status === 'failed'))
  assert.equal((await fakeElectron.hookGetStats!()).stats!.recentFailures, 1)
})

test('Discord starts signed out, connects with any token, and loads a channel', async () => {
  assert.equal((await fakeElectron.discordStatus!()).status!.state, 'disconnected')
  let reported = ''
  const stop = fakeElectron.discordOnStatus!((status) => void (reported = status.state))
  assert.equal((await fakeElectron.discordConnect!('demo-token')).success, true)
  stop()
  assert.equal(reported, 'connected')
  const { status } = await fakeElectron.discordStatus!()
  assert.ok(status!.monitoredChannels.length > 0)
  assert.ok((await fakeElectron.discordChannelHistory!(status!.channels[0].id)).messages!.length > 0)
  assert.equal((await fakeElectron.discordSend!(status!.channels[0].id, 'hi')).success, true)
  await fakeElectron.discordDisconnect!()
  assert.equal((await fakeElectron.discordStatus!()).status!.state, 'disconnected')
})

test('Discord refuses the token in the degraded preset', async () => {
  openDemo('?demo=degraded')
  assert.equal((await fakeElectron.discordConnect!('demo-token')).success, false)
})

test('Discord sends and saves fail in the failed preset', async () => {
  openDemo('?demo=failed')
  assert.equal((await fakeElectron.discordConnect!('demo-token')).success, true)
  assert.equal((await fakeElectron.discordSend!('c', 'hi')).success, false)
  assert.equal((await fakeElectron.discordSaveConfig!({ projectMapping: {}, monitoredChannels: [], autoRespond: false })).success, false)
  await fakeElectron.discordDisconnect!()
})

test('Hestia reads normally, fails with a reason, is old in degraded, and waits in unknown', async () => {
  const normal = await fakeElectron.hestiaSystemMetrics!()
  assert.equal(normal.success, true)
  assert.ok(Date.now() - normal.sampledAt < 1000)
  assert.ok(normal.cpu.cores.length > 0 && normal.disks.length > 0 && normal.sensors.available)
  openDemo('?demo=failed')
  const failed = await fakeElectron.hestiaSystemMetrics!()
  assert.equal(failed.success, false)
  assert.match(failed.error!, /Demo/)
  openDemo('?demo=degraded')
  const old = await fakeElectron.hestiaSystemMetrics!()
  assert.ok(old.success && Date.now() - old.sampledAt > 60_000)
  assert.equal(old.sensors.available, false)
  openDemo('?demo=unknown')
  const waiting = await Promise.race([fakeElectron.hestiaSystemMetrics!(), new Promise((resolve) => setTimeout(() => resolve('waiting'), 50))])
  assert.equal(waiting, 'waiting')
})
