import { create } from 'zustand'
import { AppSettings, PermissionPolicy, RoutingMode, RoutingAggressiveness } from './types'

const DEFAULT_SETTINGS: AppSettings = {
  ollamaModel: 'qwen3:14b',          // PRD v2: Qwen 3 14B replaces llama3.1 as primary
  dailyBudgetLimit: 3.0,             // PRD v2: $15-20/month target → ~$3/day
  monthlyBudgetLimit: 15.0,          // PRD v2: updated from $5 to $15
  budgetWarnLimit: 10.0,             // PRD v2: warn at $10/month
  autoStartOllama: false,
  routingMode: 'ollama',
  routingAggressiveness: 'balanced',
  extendedThinking: false,
  showRoutingReasons: true,
  appearanceTheme: 'default',
  appearanceFont: 'IBM Plex Sans',
  appearanceTextColor: '#e6edf5',
  appearanceAccentColor: '#8fa1b3',
  appearanceAccentSecondaryColor: '#d4a25a',
  responseTunerIdentity: '',
  responseTunerStyle: '',
  responseTunerInstructions: '',
  voiceReadSections: ['RESULTS', 'NEXT'],
  modelAssignments: {
    general: 'qwen3:14b',
    coding: 'qwen3:14b',
  },
  permissionPolicy: 'workspace-only',
  moduleShortcuts: {},
}

interface SettingsStore {
  settings: AppSettings
  settingsPanelOpen: boolean
  /** null until ARCOS has looked */
  hasApiKey: boolean | null
  checkApiKey: () => Promise<void>
  setApiKey: (key: string) => Promise<boolean>   // write-only — never stored in renderer state
  updateSettings: (updates: Partial<AppSettings>) => void
  setOllamaModel: (model: string) => void
  setRoutingMode: (mode: RoutingMode) => void
  setRoutingAggressiveness: (a: RoutingAggressiveness) => void
  toggleExtendedThinking: () => void
  openSettingsPanel: () => void
  closeSettingsPanel: () => void
  resetToDefaults: () => void
  autoFixOllamaModel: (availableModels: string[]) => void
  loadFromDb: () => Promise<void>
}

const DB_KEY = 'app-settings'

const NON_CHAT_MODEL_PATTERNS = [
  /embed/i,
  /embedding/i,
  /nomic-embed/i,
  /mxbai-embed/i,
  /snowflake-arctic-embed/i,
  /all-minilm/i,
  /bge-/i,
  /\be5-/i,
]

export function isChatCapableOllamaModel(model: string): boolean {
  return !NON_CHAT_MODEL_PATTERNS.some((pattern) => pattern.test(model))
}

export function filterChatCapableOllamaModels(models: string[]): string[] {
  return models.filter(isChatCapableOllamaModel)
}

function pickPreferredChatModel(models: string[]): string | null {
  if (models.length === 0) return null
  const preferredOrder = ['qwen3:14b', 'qwen3:7b', 'qwen2.5-coder:14b', 'deepseek-r1:14b']
  for (const preferred of preferredOrder) {
    if (models.includes(preferred)) return preferred
  }
  return models[0]
}

// The main process decides the policy: the user can decline a looser one, and corrupt settings mean readonly.
function adoptPolicy(permissionPolicy?: PermissionPolicy): void {
  if (!permissionPolicy || permissionPolicy === useSettingsStore.getState().settings.permissionPolicy) return
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, permissionPolicy } }))
}

function persistSettings(settings: AppSettings): void {
  window.electron.db.settings
    .set(DB_KEY, JSON.stringify(settings))
    .then(({ success, permissionPolicy, error }) => {
      // Without these, the UI would show a policy that is not enforced.
      if (success) return adoptPolicy(permissionPolicy)
      console.error('[SettingsStore] Save failed:', error)
      return useSettingsStore.getState().loadFromDb()
    })
    .catch(console.error)
}

export const useSettingsStore = create<SettingsStore>((set, get) => ({
  settings: { ...DEFAULT_SETTINGS },
  settingsPanelOpen: false,
  hasApiKey: null,

  loadFromDb: async () => {
    try {
      const result = await window.electron.db.settings.get(DB_KEY)
      adoptPolicy(result.permissionPolicy)
      if (result.success && result.value) {
        const saved = JSON.parse(result.value) as Partial<AppSettings>
        // Strip any legacy claudeApiKey that may have been stored in the blob.
        const rest = { ...(saved as Partial<AppSettings> & { claudeApiKey?: string }) }
        delete rest.claudeApiKey
        set({
          settings: {
            ...DEFAULT_SETTINGS,
            ...rest,
            permissionPolicy: result.permissionPolicy ?? rest.permissionPolicy ?? DEFAULT_SETTINGS.permissionPolicy,
            modelAssignments: {
              ...DEFAULT_SETTINGS.modelAssignments,
              ...(rest.modelAssignments ?? {}),
            },
            moduleShortcuts: {
              ...DEFAULT_SETTINGS.moduleShortcuts,
              ...(rest.moduleShortcuts ?? {}),
            },
          },
        })
      }
    } catch (e) {
      console.error('[SettingsStore] DB load failed:', e)
    }
    // Outside the try, so a broken settings blob does not leave the key unchecked.
    // A failed check leaves the key Not checked yet, because ARCOS does not know.
    await get().checkApiKey().catch((error) => console.error('[SettingsStore] API key check failed:', error))
  },

  checkApiKey: async () => {
    const result = await window.electron.apiKeyHas?.()
    set({ hasApiKey: result?.hasKey ?? false })
  },

  // Sends key to main process for secure storage — raw key never stored in renderer
  setApiKey: async (key: string) => {
    try {
      const trimmed = key.trim()
      const result = await window.electron.apiKeySet?.(trimmed)
      const writeSuccess = result?.success ?? false
      if (!writeSuccess) return false

      const check = await window.electron.apiKeyHas?.()
      const hasKey = check?.hasKey ?? false
      const success = trimmed.length === 0 ? !hasKey : hasKey
      set({ hasApiKey: hasKey })
      return success
    } catch (error) {
      console.error('[SettingsStore] API key save failed:', error)
      return false
    }
  },

  updateSettings: (updates) => {
    set((s) => {
      const settings = { ...s.settings, ...updates }
      persistSettings(settings)
      return { settings }
    })
  },

  setOllamaModel: (ollamaModel) => {
    set((s) => {
      const settings = { ...s.settings, ollamaModel }
      persistSettings(settings)
      return { settings }
    })
  },

  setRoutingMode: (routingMode) => {
    set((s) => {
      const settings = { ...s.settings, routingMode }
      persistSettings(settings)
      return { settings }
    })
  },

  setRoutingAggressiveness: (routingAggressiveness) => {
    set((s) => {
      const settings = { ...s.settings, routingAggressiveness }
      persistSettings(settings)
      return { settings }
    })
  },

  toggleExtendedThinking: () => {
    set((s) => {
      const settings = { ...s.settings, extendedThinking: !s.settings.extendedThinking }
      persistSettings(settings)
      return { settings }
    })
  },

  openSettingsPanel: () => set({ settingsPanelOpen: true }),
  closeSettingsPanel: () => set({ settingsPanelOpen: false }),

  resetToDefaults: () => {
    set({ settings: { ...DEFAULT_SETTINGS } })
    persistSettings({ ...DEFAULT_SETTINGS })
  },

  autoFixOllamaModel: (availableModels) => {
    const chatModels = filterChatCapableOllamaModels(availableModels)
    if (chatModels.length === 0) return
    const picked = pickPreferredChatModel(chatModels)
    if (!picked) return

    set((s) => {
      const nextOllamaModel = chatModels.includes(s.settings.ollamaModel) ? s.settings.ollamaModel : picked
      const nextAssignments = {
        general: chatModels.includes(s.settings.modelAssignments.general) ? s.settings.modelAssignments.general : nextOllamaModel,
        coding: chatModels.includes(s.settings.modelAssignments.coding) ? s.settings.modelAssignments.coding : nextOllamaModel,
      }
      if (
        nextOllamaModel === s.settings.ollamaModel &&
        nextAssignments.general === s.settings.modelAssignments.general &&
        nextAssignments.coding === s.settings.modelAssignments.coding
      ) {
        return s
      }
      if (nextOllamaModel !== s.settings.ollamaModel) {
        console.log(`[Settings] Model "${s.settings.ollamaModel}" not found — auto-selecting "${nextOllamaModel}"`)
      }
      const settings = {
        ...s.settings,
        ollamaModel: nextOllamaModel,
        modelAssignments: nextAssignments,
      }
      persistSettings(settings)
      return { settings }
    })
  },
}))
