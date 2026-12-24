import { useCallback, useEffect, useState } from 'react'
import { latestFlowSteps } from '../../services/flowSteps'
import { useConversationStore } from '../../stores/conversationStore'
import { useCostStore } from '../../stores/costStore'
import { useServiceStore, useServiceViews } from '../../stores/serviceStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { useTraceStore } from '../../stores/traceStore'
import type { TaskArea } from '../../stores/types'
import { formatCurrency, formatCurrencyExact } from '../../utils/formatCurrency'
import Gauge from '../visual/Gauge'
import IconButton from '../visual/IconButton'
import { Info, KeyRound, RefreshCw } from '../visual/icons'
import RequestFlow from '../visual/RequestFlow'
import StatusMark, { STATE_NAMES } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type RoutingEntry = Awaited<ReturnType<Window['electron']['routingGetEntries']>>['entries'][number]

const CONNECTIONS = { claude: 'Claude', ollama: 'Ollama', voice: 'ElevenLabs' } as const

const SORTS_PROMPTS = 'arcRelay sorts each prompt as General or Coding, then sends it to the installed Ollama model chosen here.'
const TASK_AREAS: Array<{ id: TaskArea; label: string; description: string }> = [
  { id: 'general', label: 'General', description: `${SORTS_PROMPTS} General: broad chat, planning and light analysis.` },
  { id: 'coding', label: 'Coding', description: `${SORTS_PROMPTS} Coding: code, debugging, refactors and stack traces.` },
]

export default function RoutingPanel() {
  const settings = useSettingsStore((s) => s.settings)
  const updateSettings = useSettingsStore((s) => s.updateSettings)
  const checkApiKey = useSettingsStore((s) => s.checkApiKey)
  const activeConversation = useConversationStore((s) => s.activeConversation())
  const monthSpend = useCostStore((s) => s.getSummary().month)
  const availableModels = useServiceStore((s) => s.availableOllamaModels)
  const fetchOllamaModels = useServiceStore((s) => s.fetchOllamaModels)
  const checkAllServices = useServiceStore((s) => s.checkAllServices)
  const views = useServiceViews().filter((view) => view.id in CONNECTIONS)
  const traceEntries = useTraceStore((s) => s.entries)
  const executionSummary = useTraceStore((s) => s.executionSummary)
  /** null until the first read answers */
  const [entries, setEntries] = useState<RoutingEntry[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const summary = executionSummary(activeConversation?.id ?? null)
  const latestEntry = entries?.find((entry) => !activeConversation?.id || entry.conversationId === activeConversation.id)
  const requestTokens = summary.requestTokens ?? latestEntry?.requestTokens

  const loadEntries = useCallback(async () => {
    const result = await window.electron.routingGetEntries().catch((error: Error) => ({ success: false, entries: [], error: error.message }))
    setLoadError(result.success ? null : result.error ?? 'no reason given')
    if (result.success) setEntries([...result.entries].sort((a, b) => b.timestamp.localeCompare(a.timestamp)))
    else setEntries((current) => current ?? [])
  }, [])

  useEffect(() => {
    void loadEntries()
  }, [loadEntries, activeConversation?.id])

  useEffect(() => {
    checkApiKey().catch(() => {})
    checkAllServices().catch(() => {})
    fetchOllamaModels().catch(() => {})
  }, [checkApiKey, checkAllServices, fetchOllamaModels])

  return (
    <div className="space-y-3 p-3">
      {/* Same chat scope as the token meter: this chat's entries plus those that belong to no chat. */}
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <RequestFlow steps={latestFlowSteps(traceEntries.filter((entry) => !activeConversation || !entry.conversationId || entry.conversationId === activeConversation.id))} />
        </div>
        <IconButton icon={Info} label="About the request path" tooltip="Chain path: the route the latest request took through arcRelay." />
      </div>

      <div className="arcrelay-fit-grid gap-3 [--fit:12rem]">
        <Tooltip text={`Exact: ${formatCurrencyExact(monthSpend)}`}>
          <div role="group" aria-label="30-day spend" tabIndex={0} className="min-w-0">
            <Gauge label="30-day spend" value={monthSpend} limit={settings.monthlyBudgetLimit} format={formatCurrency} />
          </div>
        </Tooltip>
        <Gauge label="Request tokens (estimate)" value={requestTokens?.used} limit={requestTokens?.max} />
      </div>
      <p className="text-xs text-text-muted">Mode <span className="text-text">{settings.routingMode}</span></p>

      <ul aria-label="Connections" className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {views.map(({ id, state, detail }) => {
          const name = CONNECTIONS[id as keyof typeof CONNECTIONS]
          const fine = state === 'working' || state === 'key-saved'
          return (
            <li key={id} className="min-w-0">
              <Tooltip text={detail}>
                <span role="img" tabIndex={0} aria-label={`${name}: ${state === 'key-saved' ? detail : STATE_NAMES[state]}`} className="inline-flex items-center gap-1.5 rounded text-text">
                  {state === 'key-saved' ? <KeyRound size={14} aria-hidden className="shrink-0 text-text-muted" /> : <StatusMark state={state} label="" />}
                  {name}
                </span>
              </Tooltip>
              {!fine && <span className="ml-1.5 break-words text-text-muted">{detail}</span>}
            </li>
          )
        })}
      </ul>

      <div className="arcrelay-fit-grid gap-2 [--fit:11rem]">
        {TASK_AREAS.map(({ id, label, description }) => (
          <label key={id} className="flex min-w-0 flex-col gap-1 text-xs text-text-muted">
            {label}
            <Tooltip text={description}>
              <select
                aria-label={`${label} model`}
                value={settings.modelAssignments[id]}
                onChange={(event) => updateSettings({ modelAssignments: { ...settings.modelAssignments, [id]: event.target.value } })}
                disabled={availableModels.length === 0}
                className="min-w-0 rounded-lg border border-border bg-surface-elevated px-2 py-1.5 text-xs text-text outline-none transition-colors focus:border-accent disabled:cursor-not-allowed disabled:opacity-50"
              >
                {availableModels.length === 0 ? (
                  <option value={settings.modelAssignments[id]}>No local models detected</option>
                ) : (
                  availableModels.map((model) => <option key={model} value={model}>{model}</option>)
                )}
              </select>
            </Tooltip>
          </label>
        ))}
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-text">Recent choices</p>
          <IconButton icon={RefreshCw} label="Refresh recent choices" onClick={() => void loadEntries()} />
        </div>
        {loadError && <p role="alert" className="flex items-start gap-1.5 break-words text-xs text-text"><StatusMark state="failed" label="" /><span>Could not read the routing log: {loadError}</span></p>}
        {!entries && <p className="text-xs text-text-muted">Loading</p>}
        {entries?.length === 0 && !loadError && <p className="text-xs text-text-muted">None yet</p>}
        <ul className="space-y-1.5">
          {(entries ?? []).slice(0, 8).map((entry, index) => (
            <li key={`${entry.timestamp}-${index}`} className="arcrelay-subpanel min-w-0 rounded-lg px-2.5 py-2 text-xs">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <Tooltip text={[entry.reason.replace(/\.$/, ''), entry.estimatedCost !== undefined && `Estimated cost: $${entry.estimatedCost}`].filter(Boolean).join('. ')}>
                  <span tabIndex={0} className="rounded font-medium text-text">{entry.chosenTier}</span>
                </Tooltip>
                {entry.wasOverridden && <span className="text-text-muted">overridden</span>}
                {entry.estimatedCost !== undefined && <span className="tabular-nums text-text-muted">est. {formatCurrency(entry.estimatedCost)}</span>}
                <span className="ml-auto text-text-muted">{new Date(entry.timestamp).toLocaleTimeString()}</span>
              </div>
              <p className="mt-0.5 break-words text-text-muted">{entry.queryPreview}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
