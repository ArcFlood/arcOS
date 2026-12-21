// Demo mode (`npm run demo`): stands in for the Electron preload API with in-memory sample data.
// vite.config.ts loads this file before the app. Nothing in the app may import it.

import { loadWorkspace, saveWorkspace } from '../workspace/layoutStorage.ts'

const MODEL = 'qwen3:14b'

const REPLY = `**ANSWER:** This is a sample reply from demo mode.

**SUMMARY:** No real model was called. The text is the same every time.

**ANALYSIS:** Use it to check layout, streaming and formatting.

**ACTIONS:**
- Received the prompt
- Streamed this \`sample\` text

**RESULTS:**

\`\`\`ts
const status = 'demo'
\`\`\`

**STATUS:** Complete

**CAPTURE:** Nothing was saved.

**NEXT:** Check Transparency to see each stage.

**COMPLETED:** Demo reply finished.`

type StreamEvent =
  | { type: 'meta'; mode: 'cli'; stage: string }
  | { type: 'thinking' | 'token'; token: string }
  | { type: 'done'; fullText: string }
  | { type: 'error'; error: string }

const listeners = new Map<string, (data: unknown) => void>()
const routingEntries: Awaited<ReturnType<Window['electron']['routingGetEntries']>>['entries'] = []
const settings = new Map<string, string>()
const monitorListeners = new Set<(status: MonitorStatus) => void>()
const runningServices = new Set(['ollama', 'fabric', 'arc-memory', 'openclaw'])

type ServiceAnswer = Awaited<ReturnType<Window['electron']['serviceStatus']>>
type MonitorStatus = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['watchdogStatus']>>>['status']>
type MonitorEntry = MonitorStatus['services'][number]

/** Opening the demo with `?demo=unknown`, `degraded` or `failed` shows services in those states. */
const PRESETS: Record<string, { services: Record<string, ServiceAnswer>; monitor: Record<string, Partial<MonitorEntry>> }> = {
  unknown: {
    services: Object.fromEntries(
      ['ollama', 'fabric', 'arc-memory', 'openclaw'].map((name) => [name, { running: null, problem: 'Demo: it did not answer in time' }])
    ),
    monitor: { ollama: { state: 'unknown' }, 'arc-memory': { state: 'unknown' }, openclaw: { state: 'unknown' } },
  },
  degraded: {
    services: {
      fabric: { running: false, needsSetup: true, problem: 'Demo: the fabric command is not installed.' },
      'arc-memory': { running: true, problem: 'Answered with error 503' },
      openclaw: { running: false },
    },
    monitor: { openclaw: { state: 'recovering', recoveryAttempts: 1, hint: 'Demo: restarting OpenClaw.' } },
  },
  failed: {
    services: {
      ollama: { running: false },
      fabric: { running: false, problem: 'Demo: fabric stopped with an error.' },
      'arc-memory': { running: false },
      openclaw: { running: false },
    },
    monitor: {
      ollama: { state: 'failed', consecutiveFailures: 4, recoveryAttempts: 1, hint: 'Check that the ollama binary is in PATH.' },
      'arc-memory': { state: 'failed', consecutiveFailures: 4 },
      openclaw: { state: 'failed', consecutiveFailures: 4 },
    },
  },
}
const presetName = () => new URLSearchParams(globalThis.location?.search).get('demo') ?? ''

function monitorStatus(): MonitorStatus {
  const now = new Date().toISOString()
  const changes = PRESETS[presetName()]?.monitor ?? {}
  const services = [['ollama', 'Ollama'], ['arc-memory', 'ARC-Memory'], ['openclaw', 'OpenClaw']].map(([name, displayName]): MonitorEntry => ({
    name, displayName, probeUrl: '', state: 'healthy', consecutiveFailures: 0, recoveryAttempts: 0, hint: '',
    lastHealthy: null, ...changes[name], lastChecked: changes[name]?.state === 'unknown' ? null : now,
  }))
  return { running: true, lastSweep: now, services }
}

const ok = async () => ({ success: true })
const unavailable = async () => ({ success: false, error: 'Not available in demo mode.' })
const noEvents = () => () => {}
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Sends one event every 15 ms. Stops when nothing listens, which is also how an abort works.
 * Browsers slow timers in a hidden tab, so late events go out together instead of timing out the reply.
 */
async function play(streamId: string, events: StreamEvent[]): Promise<void> {
  let due = Date.now()
  for (const event of events) {
    due += 15
    if (due > Date.now()) await wait(due - Date.now())
    const listener = listeners.get(streamId)
    if (!listener) return
    listener(event)
  }
}

const tokens = (text: string, type: 'token' | 'thinking' = 'token') => text.split(/(?<=\s)/).map((token) => ({ type, token }))

/** The word after `demo:` in a new prompt picks the scenario. The chain appends older prompts below its heading. */
function scenario(prompt: string): string | undefined {
  const [newPrompt] = prompt.split('\n\n## Per-Message Chain Context')
  return /demo:(nofabric|degraded|error)\b/.exec(newPrompt)?.[1]
}

async function streamReply({ streamId, messages }: { streamId: string; messages: Array<{ content: string }> }): Promise<void> {
  const thinking = 'Reading the request and the context from each stage. Choosing a short, structured sample answer. '
  await play(streamId, [
    ...tokens(thinking.repeat(3), 'thinking'),
    ...(scenario(messages[messages.length - 1].content) === 'error'
      ? [...tokens(REPLY).slice(0, 12), { type: 'error' as const, error: 'Demo: the model stream stopped unexpectedly.' }]
      : [...tokens(REPLY), { type: 'done' as const, fullText: REPLY }]),
  ])
}

/** A first visit opens Terminal, Routing and Transparency. A saved workspace, old or new, is kept. */
export function seedWorkspace(): void {
  if (loadWorkspace(localStorage).status !== 'empty') return
  const modules = [
    { id: 'demo-chat', panelId: 'chat' as const, title: 'Terminal 1', conversationId: 'demo-terminal', x: 0, y: 0, w: 12, h: 32 },
    { id: 'demo-routing', panelId: 'routing' as const, x: 12, y: 0, w: 6, h: 32 },
    { id: 'demo-transparency', panelId: 'transparency' as const, x: 18, y: 0, w: 6, h: 32 },
  ]
  const page = { id: 'demo-page', label: 'Page 1', createdAt: 0, layout: { modules } }
  saveWorkspace(localStorage, { version: 3, activePageId: page.id, activeLayoutId: null, pages: [page], savedLayouts: [] })
}

/** Chats reset on reload but the layout does not, so each saved Terminal gets an empty conversation. */
function savedTerminals() {
  const loaded = loadWorkspace(localStorage)
  const pages = loaded.status === 'ok' ? [...loaded.workspace.pages, ...loaded.workspace.savedLayouts] : []
  const ids = pages.flatMap((page) => page.layout.modules.map((module) => module.conversationId)).filter((id): id is string => Boolean(id))
  const now = Date.now()
  return [...new Set(ids)].map((id) => ({
    id, title: 'Terminal', created_at: now, updated_at: now, tags: '[]', total_cost: 0,
  }))
}

type HookEvent = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['hookGetRecent']>>>['events']>[number]
type DiscordStatus = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['discordStatus']>>>['status']>
type DiscordMessage = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['discordChannelHistory']>>>['messages']>[number]

const DEMO_HOOKS = [
  { name: 'session-memory', description: 'Saves session state to the OpenClaw workspace memory files.', subscribedEvents: ['request.accepted', 'model.dispatch.completed'] },
  { name: 'command-logger', description: 'Logs tool and file actions to the OpenClaw command log.', subscribedEvents: ['tool.action', 'file.action'] },
  { name: 'boot-md', description: 'Adds boot-time markdown context to the first request.', subscribedEvents: ['request.accepted'] },
] as const

function hookEvents(): HookEvent[] {
  const event = (id: string, fields: Pick<HookEvent, 'eventType' | 'stage' | 'status' | 'summary'> & Partial<HookEvent>): HookEvent =>
    ({ id, timestamp: new Date(Date.now() - 60_000).toISOString(), requestId: 'demo-request', ...fields })
  const events = [
    event('h1', { eventType: 'request.accepted', stage: 'intake', status: 'completed', summary: 'Request accepted' }),
    event('h2', { eventType: 'fabric.selected', stage: 'fabric', status: 'completed', summary: 'Fabric pattern chosen', selectedFabricPattern: 'summarize' }),
    event('h3', { eventType: 'model.dispatch.completed', stage: 'dispatch', status: 'completed', summary: 'Reply finished', modelTarget: MODEL }),
  ]
  if (presetName() !== 'failed') return events
  return [...events, event('h4', {
    eventType: 'runtime.failed', stage: 'system', status: 'failed', summary: 'Memory did not answer',
    failureClass: 'service_unavailable', recoveryHint: 'Demo: start ARC-Memory in Services.',
  })]
}

const DISCORD_SIGNED_OUT: DiscordStatus = {
  state: 'disconnected', botUserId: null, guilds: [], channels: [], projectMapping: {}, monitoredChannels: [], autoRespond: false, error: null,
}
let discord = DISCORD_SIGNED_OUT
const discordListeners = new Set<(status: DiscordStatus) => void>()
const discordMessageListeners = new Set<(data: { message: DiscordMessage; projectName: string }) => void>()
const setDiscord = (next: DiscordStatus) => {
  discord = next
  discordListeners.forEach((listener) => listener(discord))
}
const discordMessage = (channelId: string, id: string, authorName: string, content: string, isBot = false): DiscordMessage =>
  ({ id, channelId, authorId: authorName, authorName, content, isBot, timestamp: new Date().toISOString() })
const discordFails = () => presetName() === 'failed'

type HestiaMetrics = Awaited<ReturnType<NonNullable<Window['electron']['hestiaSystemMetrics']>>>
const GB = 1024 ** 3

/** Normal: a fresh reading. Unknown: still waiting. Degraded: an old reading without sensors. Failed: the sample failed. */
function hestiaMetrics(): Promise<HestiaMetrics> {
  const preset = presetName()
  if (preset === 'unknown') return new Promise(() => {})
  const sampledAt = Date.now() - (preset === 'degraded' ? 3 * 60_000 : 0)
  const wobble = (base: number) => Math.round(base + Math.random() * 8)
  const reading: HestiaMetrics = {
    success: true, sampledAt, platform: 'darwin', hostname: 'demo-mac', uptimeSeconds: 3 * 86400 + 4 * 3600,
    bootTimeIso: new Date(sampledAt - (3 * 86400 + 4 * 3600) * 1000).toISOString(),
    cpu: { model: 'Demo CPU', coreCount: 8, loadAverage: [2.1, 1.8, 1.6], totalPercent: wobble(22), cores: [38, 30, 25, 18, 12, 9, 6, 4].map((percent, index) => ({ index, percent: wobble(percent) })) },
    memory: { totalBytes: 32 * GB, freeBytes: 18 * GB, usedBytes: 14 * GB, usedPercent: 43.75 },
    disks: [{ filesystem: '/dev/disk3s1', sizeBytes: 500 * GB, usedBytes: 212 * GB, availableBytes: 288 * GB, usedPercent: 42.4, mount: '/' }],
    network: [{ interfaceName: 'en0', address: '192.168.1.20', bytesIn: 2.4 * GB + Date.now() % 1_000_000, bytesOut: 0.6 * GB }],
    topProcesses: [
      { pid: 412, cpuPercent: wobble(18), memoryPercent: 4, command: 'ollama' },
      { pid: 901, cpuPercent: wobble(9), memoryPercent: 2, command: 'node' },
      { pid: 77, cpuPercent: wobble(3), memoryPercent: 1, command: 'Finder' },
    ],
    sensors: { available: true, detail: 'Demo sensor readings.', temperatures: [{ name: 'CPU', valueCelsius: 52 }], fans: [], power: [], current: [], voltage: [], battery: [] },
  }
  if (preset === 'degraded') reading.sensors = { ...reading.sensors, available: false, detail: 'Demo: iSMC is not installed.', temperatures: [] }
  if (preset !== 'failed') return Promise.resolve(reading)
  // As main sends a failed sample: zeros that are not readings.
  return Promise.resolve({
    ...reading, success: false, uptimeSeconds: 0, cpu: { model: 'unknown', coreCount: 0, loadAverage: [], totalPercent: 0, cores: [] },
    memory: { totalBytes: 0, freeBytes: 0, usedBytes: 0, usedPercent: 0 }, disks: [], network: [], topProcesses: [],
    sensors: { ...reading.sensors, available: false, detail: 'Sensor data unavailable.', temperatures: [] }, error: 'Demo: the system sample could not be taken.',
  })
}

type CodingRuntime = NonNullable<Awaited<ReturnType<Window['electron']['codingRuntimeStatus']>>['status']>
type AuditReport = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['auditRead']>>>['report']>
type PlatformUpdates = Awaited<ReturnType<NonNullable<Window['electron']['platformUpdatesCheck']>>>

/** Normal: local changes. Unknown: no repository. Degraded: behind, and the branch is open twice. Failed: git failed. */
function codingRuntime(): CodingRuntime {
  const repo: CodingRuntime = {
    linkedWorkspacePath: '~/.openclaw/workspace', activeRepositoryPath: '~/arcOS', branch: 'feat/visual-screens', headShortSha: '128bada',
    upstream: 'origin/feat/visual-screens', aheadCount: 2, behindCount: 0, worktreeCount: 1, stagedChanges: 1, unstagedChanges: 3,
    untrackedFiles: 1, conflictCount: 0, dirty: true, staleBranch: false, mergeReadiness: 'pending_local_changes', branchCollision: false,
    branchCollisionDetails: [], verificationCommands: ['npm run lint'], openClawControlUrl: null, environment: 'development', gitError: null,
  }
  const preset = presetName()
  if (preset === 'unknown') return { ...repo, activeRepositoryPath: null, branch: null, headShortSha: null, upstream: null, aheadCount: 0, stagedChanges: 0, unstagedChanges: 0, untrackedFiles: 0, dirty: false, mergeReadiness: 'unknown', verificationCommands: [] }
  if (preset === 'failed') return { ...repo, aheadCount: 0, stagedChanges: 0, unstagedChanges: 0, untrackedFiles: 0, dirty: false, mergeReadiness: 'unknown', gitError: 'git status --porcelain=v1: fatal: not a git repository (demo)' }
  if (preset === 'degraded') {
    return { ...repo, behindCount: 3, worktreeCount: 2, staleBranch: true, branchCollision: true, branchCollisionDetails: ['~/arcOS', '~/arcOS-review'] }
  }
  return repo
}

function auditReport(): AuditReport {
  const runAt = new Date(Date.now() - 3 * 3_600_000).toISOString()
  const pass = (name: string, summary: string) => ({ name, status: 'pass' as const, summary })
  const checks: AuditReport['checks'] = [
    pass('workspace_integrity', 'All 6 workspace files present'),
    pass('service_health', 'All 3 services reachable'),
    pass('chain_quality', 'All chain paths are optimal'),
    pass('memory_freshness', 'Memory index 2.0h old (184 docs)'),
    pass('fabric_pattern_coverage', '212 patterns available, required patterns present'),
    pass('log_anomalies', '0 errors in last 24h (40 entries, 2 warnings)'),
    pass('recovery_effectiveness', 'No recovery attempts'),
  ]
  if (presetName() === 'degraded') {
    checks[3] = { name: 'memory_freshness', status: 'warn', summary: 'Memory index 30.0h old', recommendation: 'Trigger a memory ingest to refresh the index.' }
  }
  return { id: 'demo-audit', date: runAt.slice(0, 10), runAt, durationMs: 412, overall: checks.some((check) => check.status === 'warn') ? 'warn' : 'pass', checks }
}

function platformUpdates(): PlatformUpdates {
  const checkedAt = new Date().toISOString()
  const target = (id: PlatformUpdates['targets'][number]['id'], name: string, manual: string): PlatformUpdates['targets'][number] => ({
    id, name, status: 'ok', installed: true, detail: `${name} found.`, manualCheck: `${manual} --version`, manualUpdate: `${manual} update`, lastChecked: checkedAt,
  })
  const targets = [target('openclaw', 'OpenClaw', 'openclaw'), target('fabric', 'Fabric', 'fabric'), target('pai', 'PAI', 'git -C ~/pai')]
  if (presetName() === 'degraded') targets[2] = { ...targets[2], status: 'warning', detail: 'Demo: the path exists, but it is not a Git repository.' }
  if (presetName() === 'failed') return { success: false, checkedAt, policy: 'check-only-manual-approval', targets: [], error: 'Demo: the update check could not run.' }
  if (presetName() === 'unknown') targets[1] = { ...targets[1], status: 'unknown', installed: false, detail: 'Demo: the check timed out. Check again.' }
  return { success: true, checkedAt, policy: 'check-only-manual-approval', targets }
}

export const fakeElectron: Window['electron'] = {
  platform: 'demo',
  getPlatform: async () => 'demo',

  loadArcPrompts: async () => ({ success: true, content: 'You are A.R.C., running in demo mode.', source: 'demo' }),
  openClawContext: async () => ({ success: true, workspacePath: 'demo workspace', files: [] }),
  openClawAnalyze: async ({ prompt }) => {
    await wait(400)
    if (scenario(prompt) === 'degraded') return { success: false, error: 'Demo: OpenClaw returned no usable analysis.' }
    const useFabric = scenario(prompt) !== 'nofabric'
    return {
      success: true,
      raw: '{}',
      analysis: {
        summary: 'Sample analysis: a short request that a local model can answer.',
        intent: 'summarize',
        recommended_tier: 'ollama',
        should_use_fabric: useFabric,
        fabric_pattern: useFabric ? 'summarize' : null,
      },
    }
  },
  chainCaptureSave: ok,

  ollamaListModels: async () => ({ success: true, models: [MODEL] }),
  ollamaListModelDetails: async () => ({ success: true, models: [{ name: MODEL, sizeBytes: 9_300_000_000 }] }),
  ollamaStreamStart: streamReply,
  ollamaPullModel: ({ streamId }) => play(streamId, [{ type: 'error', error: 'Not available in demo mode.' }]),
  ollamaDeleteModel: unavailable,
  claudeStreamStart: streamReply,
  streamAbort: async (streamId) => ({ abortedCount: listeners.delete(streamId) ? 1 : 0 }),
  onStreamEvent: (streamId, callback) => {
    listeners.set(streamId, callback)
    return () => void listeners.delete(streamId)
  },

  apiKeySet: unavailable,
  apiKeyHas: async () => ({ hasKey: presetName() === 'degraded' }),

  serviceStatus: async (name) => PRESETS[presetName()]?.services[name] ?? { running: runningServices.has(name) },
  watchdogStatus: async () => ({ success: true, status: monitorStatus() }),
  watchdogSweep: async () => {
    monitorListeners.forEach((listener) => listener(monitorStatus()))
    return { success: true }
  },
  watchdogSubscribe: ok,
  watchdogOnStatus: (callback) => {
    monitorListeners.add(callback)
    return () => void monitorListeners.delete(callback)
  },
  serviceStart: async (name) => {
    if (presetName() === 'failed') return { success: false, error: 'Demo: the start command failed.' }
    runningServices.add(name)
    return { success: true }
  },
  serviceStop: async (name) => {
    runningServices.delete(name)
    return { success: true }
  },
  codingRuntimeStatus: async () => ({ success: true, status: codingRuntime() }),
  auditList: async () => presetName() === 'failed'
    ? { success: false, error: 'Demo: the audit folder could not be read.' }
    : { success: true, reports: presetName() === 'unknown' ? [] : [{ date: auditReport().date, filePath: 'demo-audit.json', overall: auditReport().overall }] },
  auditRead: async () => ({ success: true, report: auditReport() }),
  auditRun: async () => ({ success: true, report: auditReport() }),
  auditOpenDir: ok,
  platformUpdatesCheck: async () => platformUpdates(),
  hestiaSystemMetrics: hestiaMetrics,
  openExternal: async () => {},
  openPath: unavailable,

  voiceStatus: async () => ({ healthy: false, port: 0 }),
  voiceNotify: unavailable,
  voiceSynthesize: unavailable,

  fabricListPatterns: async () => ({ success: true, patterns: ['summarize', 'extract_wisdom', 'explain_code'] }),
  fabricRunPattern: async ({ streamId, pattern }) => {
    const output = `Sample output from the ${pattern} pattern: three points, one decision, one next step.`
    await play(streamId, [{ type: 'meta', mode: 'cli', stage: 'Fabric' }, ...tokens(output), { type: 'done', fullText: output }])
  },

  saveConversationMd: unavailable,
  layoutExport: unavailable,
  layoutImport: unavailable,
  onMenuEvent: noEvents,
  bugReportSubmit: async () => ({ ...(await unavailable()), method: 'file' }),
  bugReportOpenDir: ok,

  pluginsList: async () => ({ success: true, plugins: [] }),
  pluginsInstallFile: unavailable,
  pluginsOpenDir: ok,
  pluginRunHook: ok,

  logAppend: ok,
  logGetEntries: async () => ({ success: true, entries: [] }),
  logClear: ok,
  logOpenFile: ok,

  routingAppend: async (entry) => {
    routingEntries.push(entry)
    return { success: true }
  },
  routingGetEntries: async () => ({ success: true, entries: routingEntries }),
  routingGetDates: async () => ({ success: true, dates: [] }),

  sessionList: async () => ({ success: true, sessions: [] }),
  sessionRead: async () => ({ ...(await unavailable()), content: '' }),
  sessionWriteSummary: unavailable,
  sessionShouldShowDigest: async () => ({ show: false }),
  learningsSave: unavailable,
  learningsList: async () => ({ success: true, files: [] }),
  learningsRead: async () => ({ ...(await unavailable()), content: '' }),
  learningsOpenDir: ok,
  spendingExportCsv: unavailable,

  memoryQuery: async () => ({ success: true, chunks: [], citations: [], query_time_ms: 0, total_results: 0 }),
  memoryIngest: unavailable,
  memoryStatus: async () => ({ success: true, indexed_docs: 0, indexed_chunks: 0, db_size_mb: 0 }),
  // Reports success: a failure here would mark every demo request as degraded.
  memoryVaultWrite: async () => ({ success: true, filePath: 'Demo mode: no file was written.' }),
  memoryVaultPath: async () => ({ success: true, vaultPath: '' }),
  memoryHygieneScan: async () => ({ success: true, candidates: [] }),
  memoryHygieneDelete: async () => ({ ...(await unavailable()), deleted: [] }),

  db: {
    conversations: {
      list: async () => ({ success: true, data: savedTerminals() }),
      save: ok,
      delete: ok,
    },
    messages: { list: async () => ({ success: true, data: [] }), save: ok },
    spending: { list: async () => ({ success: true, data: [] }), add: ok, clear: ok },
    settings: {
      get: async (key) => ({ success: true, value: settings.get(key) ?? null }),
      set: async (key, value) => {
        settings.set(key, value)
        return { success: true }
      },
    },
  },

  hookGetRegistry: async () => ({ success: true, hooks: DEMO_HOOKS.map((hook) => ({ ...hook, subscribedEvents: [...hook.subscribedEvents], active: true })) }),
  hookGetRecent: async () => ({ success: true, events: hookEvents() }),
  hookGetStats: async () => {
    const events = hookEvents()
    const failures = events.filter((event) => event.status === 'failed').length
    return { success: true, stats: { totalEvents: events.length, byType: {}, byStatus: {}, recentFailures: failures } }
  },
  hookEmit: ok,
  hookOnEvent: noEvents,

  discordStatus: async () => ({ success: true, status: discord }),
  discordConnect: async () => {
    if (presetName() === 'degraded') return { success: false, error: 'Demo: Discord refused the bot token.' }
    setDiscord({
      ...DISCORD_SIGNED_OUT, state: 'connected', botUserId: 'demo-bot',
      guilds: [{ id: 'g1', name: 'Demo Studio' }],
      channels: [{ id: '101', name: 'general', type: 0, guildId: 'g1' }, { id: '102', name: 'builds', type: 0, guildId: 'g1' }],
      projectMapping: { 101: 'arcos' }, monitoredChannels: ['101'],
    })
    return { success: true }
  },
  discordDisconnect: async () => {
    setDiscord(DISCORD_SIGNED_OUT)
    return { success: true }
  },
  discordChannelHistory: async (channelId) => ({
    success: true,
    messages: [discordMessage(channelId, '1', 'sam', 'Is the build green?'), discordMessage(channelId, '2', 'A.R.C.', 'Yes. All checks passed.', true)],
  }),
  discordSend: async (channelId, content) => {
    if (discordFails()) return { success: false, error: 'Demo: the bot may not post in this channel.' }
    const message = discordMessage(channelId, String(Date.now()), 'A.R.C.', content, true)
    discordMessageListeners.forEach((listener) => listener({ message, projectName: discord.projectMapping[channelId] ?? channelId }))
    return { success: true }
  },
  discordSaveConfig: async (config) => {
    if (discordFails()) return { success: false, error: 'Demo: the settings file is read-only.' }
    setDiscord({ ...discord, ...config })
    return { success: true }
  },
  discordSubscribe: ok,
  discordUnsubscribe: ok,
  discordOnStatus: (callback) => {
    discordListeners.add(callback)
    return () => void discordListeners.delete(callback)
  },
  discordOnMessage: (callback) => {
    discordMessageListeners.add(callback)
    return () => void discordMessageListeners.delete(callback)
  },

  mcpCheckHealth: async () => ({ healthy: false, error: 'Not available in demo mode.' }),
  mcpListTools: async () => ({ tools: [] }),
  mcpRegisterServer: ok,
  toolsList: async () => ({ tools: [] }),
}

if (typeof window !== 'undefined') {
  seedWorkspace()
  window.electron = fakeElectron
}
