import { useState } from 'react'
import { latestFlowSteps } from '../../services/flowSteps'
import { TraceEntry, useTraceStore } from '../../stores/traceStore'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import { chainPathLabel, lifecycleLabel } from '../../utils/summaryLabels'
import Gauge from '../visual/Gauge'
import IconButton from '../visual/IconButton'
import { ChevronDown, ChevronUp, Info, Trash2 } from '../visual/icons'
import RequestFlow from '../visual/RequestFlow'
import StatusMark, { StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type Verbosity = 'minimal' | 'standard' | 'detailed' | 'debug'

const VERBOSITY: Array<{ value: Verbosity; label: string; description: string }> = [
  { value: 'minimal', label: 'Minimal', description: 'Successes, warnings and errors only' },
  { value: 'standard', label: 'Standard', description: 'Useful checkpoints, less chat noise' },
  { value: 'detailed', label: 'Detailed', description: 'Adds service and orchestration activity' },
  { value: 'debug', label: 'Debug', description: 'Every entry arcRelay keeps in memory' },
]

/** Info has no mark: it reports, it does not judge. */
const LEVEL_STATES: Record<TraceEntry['level'], StatusState | null> = { info: null, success: 'working', warn: 'warning', error: 'failed' }

const shown = (verbosity: Verbosity) => (entry: TraceEntry) => {
  if (verbosity === 'debug') return true
  if (verbosity === 'detailed') return entry.level !== 'info' || entry.source !== 'service'
  if (verbosity === 'standard') return entry.level !== 'info' || entry.source !== 'chat'
  return entry.level !== 'info'
}

export default function TracePanel() {
  const entries = useTraceStore((s) => s.entries)
  const clearEntries = useTraceStore((s) => s.clearEntries)
  const executionSummary = useTraceStore((s) => s.executionSummary)
  const [verbosity, setVerbosity] = useState<Verbosity>('standard')
  const summary = executionSummary()
  const filteredEntries = entries.filter(shown(verbosity))
  const facts = [
    `Lifecycle: ${lifecycleLabel(summary.lifecycleState)}`,
    `Last good checkpoint: ${summary.lastSuccessfulCheckpoint}`,
    `Path: ${chainPathLabel(summary.chainPath)}`,
  ].join('. ')

  return (
    <div className="space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="radiogroup" aria-label="Feed detail" className="inline-flex flex-wrap rounded-md border border-border text-xs">
          {VERBOSITY.map(({ value, label, description }) => (
            <Tooltip key={value} text={description}>
              <label className={`cursor-pointer px-2 py-1 focus-within:outline focus-within:outline-2 focus-within:outline-accent ${verbosity === value ? 'arcrelay-tab-active text-text' : 'text-text-muted'}`}>
                <input type="radio" name="trace-verbosity" value={value} checked={verbosity === value} onChange={() => setVerbosity(value)} aria-description={description} className="sr-only" />
                {label}
              </label>
            </Tooltip>
          ))}
        </div>
        <IconButton
          icon={Trash2}
          label="Clear the feed"
          tooltip="Clear the feed. History, routing logs and saved learnings stay."
          onClick={clearEntries}
        />
      </div>

      <RequestFlow steps={latestFlowSteps(entries)} />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <Tooltip text={facts}>
          <span tabIndex={0} className="rounded text-text">{summary.currentPhase}</span>
        </Tooltip>
        <IconButton
          icon={Info}
          label="About the phase"
          tooltip="Current phase: the stage arcRelay believes the active request is in. Lifecycle: the current state, such as idle, routing, tool running, model dispatch, completed or degraded."
        />
        {summary.degradedMode && (
          <span className="inline-flex items-center gap-1 text-text"><StatusMark state="warning" label="" />Degraded</span>
        )}
      </div>
      {summary.requestTokens && <Gauge label="Request tokens (estimate)" value={summary.requestTokens.used} limit={summary.requestTokens.max} />}

      {entries.length > 0 && filteredEntries.length === 0 ? (
        <p className="text-xs text-text-muted">No events at this detail level</p>
      ) : filteredEntries.length === 0 ? (
        <div className="text-xs text-text-muted">
          <p>No events yet</p>
          <p>Send a message or start/stop a service to populate the feed.</p>
        </div>
      ) : (
        <ol aria-label="Timeline" className="border-l border-border">
          {filteredEntries.map((entry) => <TimelineEntry key={entry.id} entry={entry} />)}
        </ol>
      )}
    </div>
  )
}

function TimelineEntry({ entry }: { entry: TraceEntry }) {
  const showPanel = useWorkspaceStore((s) => s.showPanel)
  const [open, setOpen] = useState(false)
  const state = LEVEL_STATES[entry.level]
  // Errors and warnings keep their detail and next step in sight.
  const problem = entry.level === 'error' || entry.level === 'warn'
  const meta = [
    `source: ${entry.source}`,
    entry.status && `status: ${entry.status}`,
    entry.stage && `stage: ${entry.stage}`,
    entry.executionState && `state: ${lifecycleLabel(entry.executionState)}`,
    entry.failureType && `failure: ${entry.failureType}`,
    entry.chainPath && `path: ${chainPathLabel(entry.chainPath)}`,
    entry.entityLabel,
  ].filter(Boolean).join(' · ')
  const panels = (entry.relatedPanels ?? []).filter((panelId) => panelId !== 'transparency')
  const expanded = problem || open

  return (
    <li className="relative py-1 pl-4 text-xs">
      <span className="absolute -left-[7px] top-2 flex h-3.5 w-3.5 items-center justify-center bg-background">
        {state ? <StatusMark state={state} /> : <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-text-muted" />}
      </span>
      <div className="flex flex-wrap items-start gap-x-2">
        <p className={`min-w-[8rem] flex-1 break-words font-medium leading-5 ${problem ? 'text-text' : 'text-text-muted'}`}>{entry.title}</p>
        <span className="shrink-0 leading-5 tabular-nums text-text-muted">{new Date(entry.timestamp).toLocaleTimeString()}</span>
        {!problem && (
          <IconButton
            icon={open ? ChevronUp : ChevronDown}
            label={`${open ? 'Hide' : 'Show'} details of ${entry.title}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="-my-1"
          />
        )}
      </div>
      {expanded && (
        <div className="mt-0.5 space-y-1 text-text-muted">
          {entry.detail && <p className="whitespace-pre-wrap break-words">{entry.detail}</p>}
          {entry.recoveryAction && <p className="break-words text-text">Next: {entry.recoveryAction}</p>}
          <p className="break-words text-[11px]">{meta}</p>
          {panels.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {panels.map((panelId) => {
                const title = WORKSPACE_PANELS.find((panel) => panel.id === panelId)?.title ?? panelId
                return (
                  <Tooltip key={panelId} text={`Open ${title}`}>
                    <button type="button" onClick={() => showPanel(panelId)} className="arcrelay-action rounded px-1.5 py-0.5 text-[11px]">{title}</button>
                  </Tooltip>
                )
              })}
            </div>
          )}
        </div>
      )}
    </li>
  )
}
