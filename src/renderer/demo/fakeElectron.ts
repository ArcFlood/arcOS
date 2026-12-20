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
        confidence: 0.9,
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
  codingRuntimeStatus: async () => ({
    success: true,
    status: {
      linkedWorkspacePath: 'demo workspace', activeRepositoryPath: null, branch: 'demo', headShortSha: null, upstream: null,
      aheadCount: 0, behindCount: 0, worktreeCount: 0, stagedChanges: 0, unstagedChanges: 0, untrackedFiles: 0, conflictCount: 0,
      dirty: false, staleBranch: false, mergeReadiness: 'ready', branchCollision: false, branchCollisionDetails: [],
      verificationCommands: [], openClawControlUrl: null, environment: 'development',
    },
  }),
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

  mcpCheckHealth: async () => ({ healthy: false, error: 'Not available in demo mode.' }),
  mcpListTools: async () => ({ tools: [] }),
  mcpRegisterServer: ok,
  toolsList: async () => ({ tools: [] }),
}

if (typeof window !== 'undefined') {
  seedWorkspace()
  window.electron = fakeElectron
}
