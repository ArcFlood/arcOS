/**
 * HooksPanel.tsx — Automation module: declared hooks and the hook event log.
 */

import { useEffect, useState } from 'react'
import { useHookStore } from '../../stores/hookStore'
import type { HookEvent, HookEventStatus, HookRegistryEntry, HookStage } from '../../stores/hookTypes'
import IconButton from '../visual/IconButton'
import { ChevronDown, ChevronUp, Trash2 } from '../visual/icons'
import StatusMark, { StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type HookLoad = ReturnType<typeof useHookStore.getState>['logLoad']

const STATUS_MARKS: Record<HookEventStatus, StatusState> = { started: 'busy', completed: 'working', skipped: 'skipped', failed: 'failed' }
const STAGES: HookStage[] = ['intake', 'context', 'routing', 'fabric', 'dispatch', 'tool', 'system']
const STATUSES = Object.keys(STATUS_MARKS) as HookEventStatus[]

const tabClass = (on: boolean) => `rounded px-2 py-0.5 transition-colors ${on ? 'arcrelay-tab-active text-text' : 'text-text-muted hover:text-text'}`

export default function HooksPanel() {
  const events = useHookStore((s) => s.events)
  const registeredHooks = useHookStore((s) => s.registeredHooks)
  const stats = useHookStore((s) => s.stats)
  const logLoad = useHookStore((s) => s.logLoad)
  const clearEvents = useHookStore((s) => s.clearEvents)
  const startListening = useHookStore((s) => s.startListening)

  const [stageFilter, setStageFilter] = useState<HookStage | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<HookEventStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [tab, setTab] = useState<'hooks' | 'log'>('hooks')

  useEffect(() => startListening(), [startListening])

  const filtered = events.filter((e) => {
    if (stageFilter !== 'all' && e.stage !== stageFilter) return false
    if (statusFilter !== 'all' && e.status !== statusFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return e.eventType.includes(q) || e.summary.toLowerCase().includes(q) || (e.details?.toLowerCase().includes(q) ?? false)
    }
    return true
  })

  const logTab = logTabText(logLoad, stats.totalEvents)

  return (
    <div className="flex h-full flex-col text-xs text-text">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-3 py-2">
        <Tooltip text="Hooks as arcRelay declares them. arcRelay does not check whether they run.">
          <button type="button" onClick={() => setTab('hooks')} aria-pressed={tab === 'hooks'} className={tabClass(tab === 'hooks')}>Declared</button>
        </Tooltip>
        <Tooltip text={logTab.tip}>
          <button type="button" onClick={() => setTab('log')} aria-pressed={tab === 'log'} aria-label={logTab.label} className={tabClass(tab === 'log')}>
            Log {logLoad.state === 'ok' ? <span className="tabular-nums text-text-muted">{stats.totalEvents}</span> : <StatusMark state={logLoad.state === 'loading' ? 'busy' : 'failed'} label="" />}
          </button>
        </Tooltip>
        {stats.recentFailures > 0 && (
          <span className="inline-flex items-center gap-1"><StatusMark state="failed" label="" />{stats.recentFailures} failed</span>
        )}
      </div>

      {tab === 'hooks' ? (
        <RegistryTab registeredHooks={registeredHooks} />
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-3 py-2">
            <Tooltip text="Show events from one stage">
              <select
                value={stageFilter}
                onChange={(e) => setStageFilter(e.target.value as HookStage | 'all')}
                aria-label="Stage"
                className="rounded border border-border bg-background px-1.5 py-0.5 text-text"
              >
                <option value="all">All stages</option>
                {STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Tooltip>
            <div className="flex gap-0.5">
              {STATUSES.map((st) => (
                <Tooltip key={st} text={`Only ${st} events`}>
                  <button
                    type="button"
                    onClick={() => setStatusFilter(statusFilter === st ? 'all' : st)}
                    aria-pressed={statusFilter === st}
                    aria-label={`Only ${st} events`}
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md ${statusFilter === st ? 'arcrelay-tab-active' : 'arcrelay-action'}`}
                  >
                    <StatusMark state={STATUS_MARKS[st]} label="" />
                  </button>
                </Tooltip>
              ))}
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search events…"
              aria-label="Search events"
              className="min-w-[6rem] flex-1 rounded border border-border bg-background px-2 py-0.5 text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
            />
            <IconButton icon={Trash2} label="Clear events" tooltip="Clear the events on this screen. The hook log files stay." onClick={clearEvents} />
          </div>

          <ol aria-label="Hook events" className="flex-1 space-y-1 overflow-y-auto px-2 py-2">
            {logLoad.state === 'failed' && (
              <li className="flex items-center gap-1.5 text-danger"><StatusMark state="failed" />Could not read the hook log: {logLoad.error}</li>
            )}
            {filtered.length === 0 ? (
              <EmptyLog load={logLoad} filteredOut={events.length > 0} />
            ) : (
              [...filtered].reverse().map((event) => <HookEventRow key={event.id} event={event} />)
            )}
          </ol>
        </>
      )}
    </div>
  )
}

function logTabText(load: HookLoad, total: number) {
  if (load.state === 'ok') return { tip: `Hook events arcRelay recorded: ${total}`, label: `Log, ${total} events` }
  if (load.state === 'loading') return { tip: 'Reading the hook log', label: 'Log, loading' }
  return { tip: `Could not read the hook log: ${load.error}`, label: 'Log, not read' }
}

function EmptyLog({ load, filteredOut }: { load: HookLoad; filteredOut: boolean }) {
  if (filteredOut) return <li className="text-text-muted">No matches</li>
  // The failure line above the list already says why it is empty.
  if (load.state === 'failed') return null
  if (load.state === 'loading') return <li className="flex items-center gap-1.5 text-text-muted"><StatusMark state="busy" label="" />Loading events</li>
  return <li className="text-text-muted"><p>No events yet</p><p>Fire a request to see events.</p></li>
}

function HookEventRow({ event }: { event: HookEvent }) {
  const [open, setOpen] = useState(false)
  // A failure keeps its cause and next step in sight.
  const failed = event.status === 'failed'
  const meta = [
    `stage: ${event.stage}`,
    event.modelTarget && `model: ${event.modelTarget}`,
    event.selectedFabricPattern && `Fabric: ${event.selectedFabricPattern}`,
    event.skipReason && `skip reason: ${event.skipReason}`,
    event.toolName && `tool: ${event.toolName}`,
    event.filePath && `file: ${event.filePath}`,
    `request: ${event.requestId}`,
  ].filter(Boolean).join(' · ')

  return (
    <li className="arcrelay-subpanel rounded px-2 py-1">
      <div className="flex flex-wrap items-center gap-x-2">
        <StatusMark state={STATUS_MARKS[event.status] ?? 'unknown'} label={event.status[0].toUpperCase() + event.status.slice(1)} />
        <span className="font-mono text-text-muted">{event.eventType}</span>
        <span className="min-w-[6rem] flex-1 break-words">{event.summary}</span>
        <span className="tabular-nums text-text-muted">{new Date(event.timestamp).toLocaleTimeString()}</span>
        {!failed && (
          <IconButton
            icon={open ? ChevronUp : ChevronDown}
            label={`${open ? 'Hide' : 'Show'} details of ${event.summary}`}
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="-my-1"
          />
        )}
      </div>
      {(failed || open) && (
        <div className="mt-1 space-y-0.5 break-words text-text-muted">
          {event.details && <p className="whitespace-pre-wrap">{event.details}</p>}
          {event.failureClass && <p className="text-text">Failure: {event.failureClass}</p>}
          {event.recoveryHint && <p className="text-text">Next: {event.recoveryHint}</p>}
          <p className="text-[11px]">{meta}</p>
        </div>
      )}
    </li>
  )
}

function RegistryTab({ registeredHooks }: { registeredHooks: HookRegistryEntry[] }) {
  const load = useHookStore((s) => s.registryLoad)
  if (load.state === 'loading') return <p className="flex items-center gap-1.5 px-3 py-3 text-text-muted"><StatusMark state="busy" label="" />Loading declared hooks</p>
  if (load.state === 'failed') return <p className="flex items-center gap-1.5 px-3 py-3 text-danger"><StatusMark state="failed" />Could not read the declared hooks: {load.error}</p>
  if (registeredHooks.length === 0) return <p className="px-3 py-3 text-text-muted">None declared</p>
  return (
    <ul className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
      {registeredHooks.map((hook) => {
        const tip = [
          hook.description.replace(/\.$/, ''),
          hook.subscribedEvents.length > 0 && `Listens for: ${hook.subscribedEvents.join(', ')}`,
          hook.sourceFile ? `Open ${hook.sourceFile}` : 'No source file declared',
        ].filter(Boolean).join('. ')
        return (
          <li key={hook.name}>
            <Tooltip text={tip}>
              <button
                type="button"
                onClick={() => { if (hook.sourceFile) void window.electron.openPath(hook.sourceFile) }}
                aria-disabled={hook.sourceFile ? undefined : true}
                className="arcrelay-action flex w-full items-center gap-2 rounded px-2 py-1 text-left"
              >
                <StatusMark state={hook.active ? 'unknown' : 'off'} label={hook.active ? 'Declared on. arcRelay does not check whether it runs' : 'Declared off'} />
                <span className="break-all font-mono">{hook.name}</span>
              </button>
            </Tooltip>
          </li>
        )
      })}
    </ul>
  )
}
