/**
 * ErrorLogPanel.tsx — In-app error/debug log viewer.
 *
 * Shows structured log entries from both main and renderer processes.
 * Accessible via Help menu → "Error Log" or keyboard shortcut Cmd+Shift+L.
 */

import { useEffect, useState, useCallback, useRef } from 'react'
import { scrollBehavior } from '../../utils/motion'
import IconButton from '../visual/IconButton'
import { Bug, Check, Copy, FileText, Info, RefreshCw, X } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

const LOG_FILE = '~/.noah-ai-hub/logs/arcrelay.log'

type LogCategory =
  | 'prompt_delivery' | 'trust_gate' | 'compile' | 'plugin_startup'
  | 'mcp_startup' | 'mcp_handshake' | 'tool_runtime' | 'infra'

interface LogEntry {
  id: string
  level: 'info' | 'warn' | 'error'
  source: 'main' | 'renderer'
  message: string
  detail?: string
  timestamp: number
  category?: LogCategory
}

const CATEGORY_LABELS: Record<LogCategory, string> = {
  prompt_delivery: 'Prompt',
  trust_gate:      'Trust',
  compile:         'Compile',
  plugin_startup:  'Plugin',
  mcp_startup:     'MCP Boot',
  mcp_handshake:   'MCP Hand.',
  tool_runtime:    'Tool',
  infra:           'Infra',
}

const CATEGORY_RECOVERY: Record<LogCategory, string> = {
  prompt_delivery: 'Check the active model tier and API key. Try resending or switching to a local model.',
  trust_gate:      'Review budget limits in Settings or confirm the API key has adequate permissions.',
  compile:         'A schema or build error. Check recent plugin/manifest changes or restart arcRelay.',
  plugin_startup:  'Check the plugin JSON for invalid fields. Reinstall from the Tools panel.',
  mcp_startup:     'The MCP server process failed to start. Check its config and logs, then retry from Services.',
  mcp_handshake:   'The MCP server started but tool negotiation failed. Verify server version compatibility.',
  tool_runtime:    'A tool execution failed mid-call. Check argument types and service availability.',
  infra:           'Disk, network, or OS error. Check free space, file permissions, or restart the process.',
}

interface Props {
  open?: boolean
  onClose?: () => void
  onOpenBugReport?: () => void
  embedded?: boolean
}

const LEVEL_STYLES: Record<LogEntry['level'], string> = {
  error: 'text-red-400 bg-red-950/30 border-red-800/40',
  warn:  'text-yellow-400 bg-yellow-950/30 border-yellow-800/40',
  info:  'text-slate-300 bg-slate-900/40 border-slate-700/30',
}

/** The level marks are the level filter too, so each shows its count. */
const LEVELS = [
  { level: 'error', name: 'Errors', row: 'Error' },
  { level: 'warn', name: 'Warnings', row: 'Warning' },
  { level: 'info', name: 'Info', row: 'Info' },
] as const

function LevelMark({ level, label }: { level: LogEntry['level']; label: string }) {
  if (level === 'info') return <Info size={14} className="shrink-0 text-text-muted" {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })} />
  return <StatusMark state={level === 'error' ? 'failed' : 'warning'} label={label} />
}

/** What the empty list says: why nothing is shown yet, or that the filter hides everything. */
function emptyMessage(loaded: boolean, problem: string | null, total: number): string {
  if (!loaded) return problem ? 'The log has not been read.' : 'Loading the log…'
  return total === 0 ? 'No log entries yet.' : 'No entries match the current filter.'
}

const SOURCE_BADGE: Record<LogEntry['source'], string> = {
  main:     'bg-violet-700 text-white',
  renderer: 'bg-sky-700 text-white',
}

export default function ErrorLogPanel({ open = true, onClose, onOpenBugReport, embedded = false }: Props) {
  const [entries, setEntries] = useState<LogEntry[]>([])
  const [loaded, setLoaded] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'error' | 'warn' | 'info'>('all')
  const [categoryFilter, setCategoryFilter] = useState<LogCategory | 'all'>('all')
  const [search, setSearch] = useState('')
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [copying, setCopying] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const fetchEntries = useCallback(async () => {
    try {
      const result = await window.electron.logGetEntries()
      if (!result.success) throw new Error('the main process did not return it')
      setEntries(result.entries as LogEntry[])
      setLoaded(true)
      setProblem(null)
    } catch (error) {
      // Keep the entries already shown, and say the refresh failed.
      setProblem(`Could not read the log: ${error instanceof Error ? error.message : String(error)}`)
    }
  }, [])

  // Initial fetch + auto-refresh every 2s when panel is open
  useEffect(() => {
    if (!open) return
    fetchEntries()
    if (autoRefresh) {
      intervalRef.current = setInterval(fetchEntries, 2000)
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [open, autoRefresh, fetchEntries])

  // Scroll to bottom on new entries
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: scrollBehavior() })
  }, [entries.length])

  const handleClear = async () => {
    if (!window.confirm('Clear the log? This empties the log file. Security entries are kept.')) return
    let failure: string | null = null
    try {
      const result = await window.electron.logClear()
      if (!result?.success) failure = 'Could not clear the log.'
    } catch (error) {
      failure = `Could not clear the log: ${error instanceof Error ? error.message : String(error)}`
    }
    // Security entries survive a clear, so show what the main process kept.
    await fetchEntries()
    // Set after the read, which clears the problem when it succeeds.
    if (failure) setProblem(failure)
  }

  const handleOpenFile = () => {
    window.electron.logOpenFile()
  }

  const handleCopyAll = async () => {
    const text = filtered
      .map((e) => {
        const ts = new Date(e.timestamp).toISOString()
        const detail = e.detail ? `\n  ${e.detail}` : ''
        return `[${ts}] [${e.level.toUpperCase()}] [${e.source}] ${e.message}${detail}`
      })
      .join('\n')
    await navigator.clipboard.writeText(text)
    setCopying(true)
    setTimeout(() => setCopying(false), 1500)
  }

  const filtered = entries.filter((e) => {
    if (filter !== 'all' && e.level !== filter) return false
    if (categoryFilter !== 'all' && e.category !== categoryFilter) return false
    if (search) {
      const q = search.toLowerCase()
      return (
        e.message.toLowerCase().includes(q) ||
        (e.detail?.toLowerCase().includes(q) ?? false) ||
        (e.category?.toLowerCase().includes(q) ?? false)
      )
    }
    return true
  })

  // Recovery hints: unique categories present in the current filtered error/warn entries
  const activeErrorCategories = Array.from(
    new Set(filtered.filter((e) => e.level !== 'info' && e.category).map((e) => e.category!))
  )

  const counts = {
    error: entries.filter((e) => e.level === 'error').length,
    warn:  entries.filter((e) => e.level === 'warn').length,
    info:  entries.filter((e) => e.level === 'info').length,
  }

  if (!open && !embedded) return null

  const panel = (
    <div className={`relative flex flex-col ${embedded ? 'h-[520px] bg-transparent' : 'bg-[#111318] shadow-2xl'} border border-slate-700/60 rounded-xl w-full`}>

      {/* Header */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-b border-slate-700/50 shrink-0">
        <span className="text-base font-semibold text-slate-100">Error Log</span>
        <div role="group" aria-label="Level" className="flex gap-1">
          {LEVELS.map(({ level, name }) => (
            <Tooltip key={level} text={filter === level ? `Showing only ${name.toLowerCase()}. Press again to show every level.` : `Show only ${name.toLowerCase()}`}>
              <button
                type="button"
                onClick={() => setFilter(filter === level ? 'all' : level)}
                aria-pressed={filter === level}
                aria-label={`${name}: ${counts[level]}`}
                className={`inline-flex h-7 items-center gap-1 rounded-md px-2 text-xs ${filter === level ? 'arcrelay-action-primary' : 'arcrelay-action'}`}
              >
                <LevelMark level={level} label="" />
                {counts[level]}
              </button>
            </Tooltip>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-1">
          <IconButton
            icon={RefreshCw}
            label="Live updates"
            aria-pressed={autoRefresh}
            tooltip={autoRefresh ? 'Live updates every 2 seconds are on. Press to pause.' : 'Live updates are paused. Press to resume.'}
            onClick={() => setAutoRefresh((v) => !v)}
            className={autoRefresh ? 'arcrelay-action-primary' : ''}
          />
          <IconButton icon={copying ? Check : Copy} label={copying ? 'Copied' : 'Copy shown entries'} onClick={handleCopyAll} />
          <IconButton icon={FileText} label="Open log file" tooltip={`Open log file: ${LOG_FILE}`} onClick={handleOpenFile} />
          {onOpenBugReport && <IconButton icon={Bug} label="Report a bug" onClick={onOpenBugReport} />}
          <Tooltip text="Empty the log file. Asks first. Security entries are kept.">
            <button
              type="button"
              onClick={handleClear}
              className="h-7 rounded-md border border-red-800/50 bg-red-950/30 px-2 text-xs text-red-400 hover:text-red-200 transition-colors"
            >
              Clear
            </button>
          </Tooltip>
          {!embedded && onClose && <IconButton icon={X} label="Close" onClick={onClose} />}
        </div>
      </div>

      {/* Filter bar: search and category */}
      <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-700/40 shrink-0">
        <div role="group" aria-label="Category" className="flex flex-wrap gap-1.5">
          {(['all', 'prompt_delivery', 'trust_gate', 'compile', 'plugin_startup', 'mcp_startup', 'mcp_handshake', 'tool_runtime', 'infra'] as const).map((cat) => (
            <Tooltip key={cat} text={cat === 'all' ? 'Show every category' : `Show only ${CATEGORY_LABELS[cat]} entries`}>
              <button
                type="button"
                onClick={() => setCategoryFilter(cat)}
                aria-pressed={categoryFilter === cat}
                className={`text-[10px] px-2 py-0.5 rounded border transition-colors ${
                  categoryFilter === cat
                    ? 'arcrelay-action-primary'
                    : 'bg-slate-800 border-slate-700 text-text-muted hover:text-slate-300'
                }`}
              >
                {cat === 'all' ? 'All' : CATEGORY_LABELS[cat]}
              </button>
            </Tooltip>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {filtered.length !== entries.length && (
            <span className="text-xs text-text-muted" aria-label={`Showing ${filtered.length} of ${entries.length}`}>{filtered.length}/{entries.length}</span>
          )}
          <Tooltip text="Search messages, details and categories">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search…"
              aria-label="Search log messages"
              className="min-w-0 w-40 text-xs bg-slate-800 border border-slate-600 rounded px-2 py-1 text-slate-200 placeholder:text-text-muted focus:outline-none focus:border-accent"
            />
          </Tooltip>
        </div>
      </div>

      {problem && (
        <p role="alert" className="flex items-center gap-2 px-4 py-2 border-b border-slate-700/30 text-xs text-danger">
          <StatusMark state="failed" label="" />
          {problem}
        </p>
      )}

      {/* Recovery hints */}
      {activeErrorCategories.length > 0 && (
        <div className="px-4 py-2 border-b border-slate-700/30 shrink-0 space-y-1">
          {activeErrorCategories.map((cat) => (
            <div key={cat} className="flex items-start gap-2 text-[11px]">
              <span className="shrink-0 px-1.5 py-0 rounded bg-amber-900/40 border border-amber-700/40 text-amber-400 font-medium">
                {CATEGORY_LABELS[cat]}
              </span>
              <span className="text-slate-400">{CATEGORY_RECOVERY[cat]}</span>
            </div>
          ))}
        </div>
      )}

      {/* Log entries */}
      <div className="flex-1 overflow-y-auto font-mono text-xs px-2 py-2 space-y-1">
        {filtered.length === 0 ? (
          <div className="flex items-center justify-center h-full text-text-muted">
            {emptyMessage(loaded, problem, entries.length)}
          </div>
        ) : (
          filtered.map((entry) => (
            <div
              key={entry.id}
              className={`flex flex-col gap-0.5 rounded px-2.5 py-1.5 border ${LEVEL_STYLES[entry.level]}`}
            >
              <div className="flex items-center gap-2 flex-wrap">
                <LevelMark level={entry.level} label={LEVELS.find(({ level }) => level === entry.level)!.row} />
                <span className="text-text-muted shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString()}
                </span>
                <span className={`px-1.5 py-0 rounded text-[10px] font-medium shrink-0 ${SOURCE_BADGE[entry.source]}`}>
                  {entry.source}
                </span>
                {entry.category && (
                  <span className="px-1.5 py-0 rounded text-[10px] font-medium shrink-0 bg-slate-700/60 text-slate-400 border border-slate-600/40">
                    {CATEGORY_LABELS[entry.category]}
                  </span>
                )}
                <span className="text-slate-200 break-all">{entry.message}</span>
              </div>
              {entry.detail && (
                <div className="ml-6 text-slate-400 break-all whitespace-pre-wrap">
                  {entry.detail}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  )

  if (embedded) return panel

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="h-[600px] max-h-[90vh] w-[760px] max-w-[95vw]">
        {panel}
      </div>
    </div>
  )
}
