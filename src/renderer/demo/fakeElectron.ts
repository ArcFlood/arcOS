// Demo mode (`npm run demo`): stands in for the Electron preload API with in-memory sample data.
// vite.config.ts loads this file before the app. Nothing in the app may import it.

const LAYOUT_KEY = 'arcos-workspace-v2'
const MODEL = 'qwen3:14b'

const settings = new Map<string, string>()
const runningServices = new Set(['ollama', 'fabric', 'arc-memory', 'openclaw'])

const ok = async () => ({ success: true })
const unavailable = async () => ({ success: false, error: 'Not available in demo mode.' })
const noEvents = () => () => {}

export function seedWorkspace(): void {
  if (localStorage.getItem(LAYOUT_KEY)) return
  const layout = {
    rows: 2,
    columns: 4,
    modules: [
      { id: 'demo-chat', panelId: 'chat', title: 'Terminal 1', conversationId: 'demo-terminal', column: 1, row: 1, width: 2, height: 2 },
      { id: 'demo-routing', panelId: 'routing', column: 3, row: 1, width: 1, height: 2 },
      { id: 'demo-transparency', panelId: 'transparency', column: 4, row: 1, width: 1, height: 2 },
    ],
  }
  localStorage.setItem(LAYOUT_KEY, JSON.stringify({ activeLayoutId: null, layout, savedLayouts: [] }))
}

/** Chats reset on reload but the layout does not, so each saved Terminal gets an empty conversation. */
function savedTerminals() {
  const ids = (localStorage.getItem(LAYOUT_KEY) ?? '').matchAll(/"conversationId":"([^"]+)"/g)
  const now = Date.now()
  return [...new Set([...ids].map((match) => match[1]))].map((id) => ({
    id, title: 'Terminal', created_at: now, updated_at: now, tags: '[]', total_cost: 0,
  }))
}

export const fakeElectron: Window['electron'] = {
  platform: 'demo',
  getPlatform: async () => 'demo',

  loadArcPrompts: async () => ({ success: true, content: 'You are A.R.C., running in demo mode.', source: 'demo' }),
  openClawContext: async () => ({ success: true, workspacePath: 'demo workspace', files: [] }),
  openClawAnalyze: unavailable,
  chainCaptureSave: ok,

  ollamaListModels: async () => ({ success: true, models: [MODEL] }),
  ollamaListModelDetails: async () => ({ success: true, models: [{ name: MODEL, sizeBytes: 9_300_000_000 }] }),
  ollamaStreamStart: async () => {},
  ollamaPullModel: async () => {},
  ollamaDeleteModel: unavailable,
  claudeStreamStart: async () => {},
  streamAbort: async () => ({ abortedCount: 0 }),
  onStreamEvent: noEvents,

  apiKeySet: unavailable,
  apiKeyHas: async () => ({ hasKey: false }),

  serviceStatus: async (name) => ({ running: runningServices.has(name) }),
  serviceStart: async (name) => {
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
  fabricRunPattern: async () => {},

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

  routingAppend: ok,
  routingGetEntries: async () => ({ success: true, entries: [] }),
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
