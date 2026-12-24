import { useMemo } from 'react'
import type { WatchdogStatus } from '../electron'
import { create } from 'zustand'
import { ServiceStatus, ServiceName, LocalModelInfo } from './types'
import { useTraceStore } from './traceStore'
import { serviceViews, ServiceView } from '../services/serviceState'
import { filterChatCapableOllamaModels, useSettingsStore } from './settingsStore'

const INITIAL_SERVICES: ServiceStatus[] = [
  { name: 'ollama', displayName: 'Ollama', running: null, port: 11434 },
  { name: 'fabric', displayName: 'Fabric', running: null, manageable: false },
  { name: 'arc-memory', displayName: 'ARC-Memory', running: null, port: 8082 },
  { name: 'openclaw', displayName: 'OpenClaw', running: null, port: 18789, manageable: false },
]

interface ServiceStore {
  services: ServiceStatus[]
  availableOllamaModels: string[]
  availableOllamaModelDetails: LocalModelInfo[]
  /** Set when the last attempt to list models failed, which is not the same as having none */
  modelListError?: string
  monitor: WatchdogStatus | null
  voice: { key: boolean; voiceId: boolean } | null
  /** True while a Check now runs */
  checking: boolean
  /** Why the last Check now, or its monitor sweep, failed */
  checkError?: string
  getService: (name: ServiceName) => ServiceStatus | undefined
  setServiceStatus: (name: ServiceName, updates: Partial<ServiceStatus>) => void
  setMonitor: (monitor: WatchdogStatus) => void
  dismissStopErrors: () => void
  checkAllServices: () => Promise<void>
  /** Check now: clears old stop errors, asks the monitor to sweep and checks every service. */
  checkNow: () => Promise<void>
  startService: (name: ServiceName) => Promise<void>
  stopService: (name: ServiceName) => Promise<void>
  fetchOllamaModels: () => Promise<string[]>
  fetchOllamaModelDetails: () => Promise<LocalModelInfo[]>
}

export const useServiceStore = create<ServiceStore>((set, get) => ({
  services: INITIAL_SERVICES,
  availableOllamaModels: [],
  availableOllamaModelDetails: [],
  monitor: null,
  voice: null,
  checking: false,

  getService: (name) => get().services.find((s) => s.name === name),

  setServiceStatus: (name, updates) =>
    set((s) => ({
      services: s.services.map((svc) => (svc.name === name ? { ...svc, ...updates } : svc)),
    })),

  setMonitor: (monitor) => set({ monitor }),

  dismissStopErrors: () =>
    set((s) => ({ services: s.services.map((each) => (each.failed?.action === 'stop' ? { ...each, failed: undefined } : each)) })),

  fetchOllamaModels: async () => {
    let problem = 'no answer'
    try {
      const result = await window.electron.ollamaListModels()
      if (result.success) {
        const chatModels = filterChatCapableOllamaModels(result.models)
        set({ availableOllamaModels: chatModels, modelListError: undefined })
        useSettingsStore.getState().autoFixOllamaModel(chatModels)
        return chatModels
      }
      problem = result.error ?? problem
    } catch (error) {
      problem = String(error)
    }
    set({ availableOllamaModels: [], modelListError: problem })
    return []
  },

  fetchOllamaModelDetails: async () => {
    try {
      const result = await window.electron.ollamaListModelDetails()
      if (result.success) {
        const chatCapableNames = new Set(filterChatCapableOllamaModels(result.models.map((model) => model.name)))
        const filtered = result.models.filter((model) => chatCapableNames.has(model.name))
        set({ availableOllamaModelDetails: filtered })
        return filtered
      }
    } catch {
      // Fall back to an empty detail list if Ollama is unavailable.
    }
    set({ availableOllamaModelDetails: [] })
    return []
  },

  checkAllServices: async () => {
    const voice = window.electron.voiceStatus?.()
      .then(({ apiKeyConfigured, defaultVoiceId }) => set({ voice: { key: Boolean(apiKeyConfigured), voiceId: Boolean(defaultVoiceId) } }))
      .catch(() => {})
    // A service with a start or stop under way is checked by that action alone, so a routine check cannot overtake it.
    await Promise.all([voice, ...get().services.filter((service) => !service.action).map((service) => checkService(service.name))])
  },

  checkNow: async () => {
    if (get().checking) return
    set({ checking: true, checkError: undefined })
    try {
      get().dismissStopErrors()
      const [sweep, check] = await Promise.allSettled([window.electron?.watchdogSweep?.(), get().checkAllServices()])
      const problems: string[] = []
      if (sweep.status === 'rejected') problems.push(`Monitor sweep failed: ${String(sweep.reason)}`)
      else if (sweep.value && !sweep.value.success) problems.push(`Monitor sweep failed: ${sweep.value.error ?? 'no reason given'}`)
      if (check.status === 'rejected') problems.push(`Check failed: ${String(check.reason)}`)
      set({ checkError: problems.length ? problems.join('. ') : undefined })
    } finally {
      set({ checking: false })
    }
  },

  startService: async (name) => {
    if (get().getService(name)?.action) return
    const action = beginAction(name, 'starting')
    let error: string | undefined
    try {
      const result = await window.electron.serviceStart(name)
      error = result.success ? await waitUntilRunning(name, action) : result.error ?? 'arcRelay could not start it.'
    } catch (reason) {
      error = String(reason)
    }
    finishAction(name, action, 'start', error)
  },

  stopService: async (name) => {
    if (get().getService(name)?.action) return
    const action = beginAction(name, 'stopping')
    let error: string | undefined
    try {
      const result = await window.electron.serviceStop(name)
      if (!result.success) error = result.error ?? 'It did not stop.'
    } catch (reason) {
      error = String(reason)
    }
    await checkService(name)
    finishAction(name, action, 'stop', error)
  },
}))

const START_CHECKS = 15

async function waitUntilRunning(name: ServiceName, action: number): Promise<string | undefined> {
  for (let check = 0; check < START_CHECKS; check++) {
    await new Promise((resolve) => setTimeout(resolve, 1000))
    // A newer action owns the service now, and finishAction will ignore this start.
    if (latestAction.get(name) !== action) return undefined
    await checkService(name)
    if (useServiceStore.getState().getService(name)?.running) return undefined
  }
  return `It was started, but did not respond within ${START_CHECKS} seconds.`
}

/** Each start or stop gets a number, so one that a newer action replaced does not report. */
const latestAction = new Map<ServiceName, number>()

function beginAction(name: ServiceName, action: 'starting' | 'stopping'): number {
  const number = supersedeChecks(name)
  latestAction.set(name, number)
  useServiceStore.getState().setServiceStatus(name, { action, failed: undefined })
  return number
}

function finishAction(name: ServiceName, number: number, action: 'start' | 'stop', error?: string) {
  if (latestAction.get(name) !== number) return
  const { setServiceStatus, getService } = useServiceStore.getState()
  setServiceStatus(name, { action: undefined, failed: error ? { action, error } : undefined })
  useTraceStore.getState().appendEntry({
    source: 'service',
    level: error ? 'error' : 'success',
    title: `${getService(name)?.displayName} ${error ? `did not ${action}` : action === 'start' ? 'started' : 'stopped'}`,
    detail: error,
    relatedPanels: ['services'],
    entityLabel: name,
  })
}

const stateOf = (name: ServiceName) => {
  const { services, availableOllamaModels, modelListError, monitor, voice } = useServiceStore.getState()
  return serviceViews({ services, chatModels: availableOllamaModels.length, modelListError, monitor, claudeKey: null, voice }).find((view) => view.id === name)!
}

/** Each check or action gets a number. A check answers only if nothing started after it, so a slow answer never undoes a newer one. */
const latestCheck = new Map<ServiceName, number>()
let checkCount = 0
function supersedeChecks(name: ServiceName): number {
  checkCount += 1
  latestCheck.set(name, checkCount)
  return checkCount
}

async function checkService(name: ServiceName): Promise<void> {
  const store = useServiceStore.getState()
  const check = supersedeChecks(name)
  const startedAt = Date.now()
  // Taken before the models are listed, so a change in models alone still counts as a change.
  const before = stateOf(name).state
  const result = await window.electron.serviceStatus(name).catch((error) => ({ running: null, problem: String(error) }) as Awaited<ReturnType<Window['electron']['serviceStatus']>>)
  // Models first, so a running Ollama is never briefly shown without any.
  if (name === 'ollama' && result.running) {
    await store.fetchOllamaModels()
    await store.fetchOllamaModelDetails()
  }
  if (latestCheck.get(name) !== check) return
  const current = useServiceStore.getState().getService(name)
  const achieved = current?.failed && result.running === (current.failed.action === 'start')
  store.setServiceStatus(name, {
    running: result.running,
    problem: result.problem,
    needsSetup: result.needsSetup,
    checkedAt: startedAt,
    pid: result.pid,
    port: result.port ?? current?.port,
    displayName: result.displayName ?? current?.displayName,
    manageable: result.manageable ?? current?.manageable,
    managementNote: result.managementNote,
    detailLines: result.detailLines,
    links: result.links,
    ...(achieved ? { failed: undefined } : {}),
  })

  const after = stateOf(name)
  if (after.state === before || after.state === 'busy' || before === 'busy' || (before === 'unknown' && after.state === 'working')) return
  useTraceStore.getState().appendEntry({
    source: 'service',
    level: after.state === 'working' ? 'success' : after.state === 'failed' ? 'error' : 'warn',
    title: `${after.name}: ${after.detail}`,
    relatedPanels: ['services'],
    entityLabel: name,
  })
}

/** Every service with the state arcRelay may claim for it. */
export function useServiceViews(): ServiceView[] {
  const { services, availableOllamaModels, modelListError, monitor, voice } = useServiceStore()
  const claudeKey = useSettingsStore((s) => s.hasApiKey)
  return useMemo(
    () => serviceViews({ services, chatModels: availableOllamaModels.length, modelListError, monitor, claudeKey, voice }),
    [services, availableOllamaModels, modelListError, monitor, claudeKey, voice]
  )
}
