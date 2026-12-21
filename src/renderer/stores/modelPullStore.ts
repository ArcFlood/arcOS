import { create } from 'zustand'
import { useServiceStore } from './serviceStore'
import { useSettingsStore } from './settingsStore'

export interface PullState {
  name: string
  status: string
  total?: number
  completed?: number
  /** Set when Ollama refused or the download ended before Ollama said it succeeded. */
  error?: string
  /** Set only when Ollama confirms success. */
  done: boolean
}

interface ModelPullStore {
  pull: PullState | null
  /** Cancels the running download in main; set only while one runs. */
  cancel: (() => void) | null
  start: (name: string) => Promise<void>
  dismiss: () => void
}

/**
 * One Ollama download at a time. It lives here, not in ModelManager, so leaving
 * the Models tab keeps it running and coming back shows its progress again.
 */
export const useModelPullStore = create<ModelPullStore>((set, get) => ({
  pull: null,
  cancel: null,
  dismiss: () => set({ pull: null }),

  start: async (name) => {
    if (get().cancel) return
    const streamId = crypto.randomUUID()
    const setPull = (pull: PullState | null) => set({ pull })
    const finish = (pull: PullState | null) => {
      unsubscribe()
      set({ pull, cancel: null })
    }

    setPull({ name, status: 'Starting download', done: false })
    const unsubscribe = window.electron.onStreamEvent(streamId, (raw: unknown) => {
      const data = raw as { type: string; status?: string; total?: number; completed?: number; error?: string }
      if (data.type === 'progress') {
        setPull({ name, status: data.status ?? '', total: data.total, completed: data.completed, done: false })
      } else if (data.type === 'done') {
        // Main sends done only after Ollama's own success line.
        finish({ name, status: '', done: true })
        const services = useServiceStore.getState()
        services.fetchOllamaModels().then((models) => {
          if (models.length > 0) useSettingsStore.getState().autoFixOllamaModel(models)
        })
        services.fetchOllamaModelDetails().catch(() => {})
        setTimeout(() => {
          const current = get().pull
          if (current?.done && current.name === name) setPull(null)
        }, 2000)
      } else if (data.type === 'error') {
        finish({ name, status: '', error: data.error ?? 'Pull failed', done: false })
      }
    })
    set({
      cancel: () => {
        finish(null)
        window.electron.streamAbort(streamId)
      },
    })

    try {
      await window.electron.ollamaPullModel({ streamId, modelName: name })
    } catch (e) {
      if (get().cancel) finish({ name, status: '', error: String(e), done: false })
    }
  },
}))
