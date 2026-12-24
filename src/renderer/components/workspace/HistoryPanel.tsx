import { useEffect, useState } from 'react'
import { formatCurrency } from '../../utils/formatCurrency'
import Gauge from '../visual/Gauge'
import IconButton from '../visual/IconButton'
import { Activity, FolderOpen, LucideIcon, MessageSquare, Sparkles } from '../visual/icons'
import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

type SessionFile = {
  date: string
  path: string
  filename: string
}

type RoutingEntry = Awaited<ReturnType<Window['electron']['routingGetEntries']>>['entries'][number]

type Tab = 'sessions' | 'routing' | 'learnings'

/** `items` is null while loading or after a failure; `error` tells the two apart. */
type Loaded<T> = { items: T[] | null; error?: string }

const TABS: Array<{ id: Tab; label: string; tooltip: string; icon: LucideIcon }> = [
  { id: 'sessions', label: 'Sessions', tooltip: 'Sessions: recorded chat sessions', icon: MessageSquare },
  { id: 'routing', label: 'Routing Logs', tooltip: 'Routing Logs: the record of past routing decisions, not the live routing controls', icon: Activity },
  { id: 'learnings', label: 'Learnings', tooltip: 'Learnings: saved learnings', icon: Sparkles },
]

const newestFirst = <T extends { path: string }>(files: T[]) => [...files].sort((a, b) => b.path.localeCompare(a.path))

async function read<R extends { success: boolean; error?: string }, T>(call: Promise<R> | undefined, pick: (result: R) => T[]): Promise<Loaded<T>> {
  try {
    const result = await call
    if (!result) return { items: null, error: 'not available in this version' }
    return result.success ? { items: pick(result) } : { items: null, error: result.error ?? 'no reason given' }
  } catch (error) {
    return { items: null, error: String(error) }
  }
}

const readRouting = (dateStr: string) => read(window.electron.routingGetEntries?.(dateStr), (result) => [...result.entries].sort((a, b) => b.timestamp.localeCompare(a.timestamp)))

export default function HistoryPanel() {
  const [activeTab, setActiveTab] = useState<Tab>('sessions')
  const [sessions, setSessions] = useState<Loaded<SessionFile>>({ items: null })
  const [selectedSession, setSelectedSession] = useState<string | null>(null)
  const [sessionFile, setSessionFile] = useState<Loaded<string> | null>(null)
  const [routingDates, setRoutingDates] = useState<string[]>([])
  const [selectedRoutingDate, setSelectedRoutingDate] = useState<string>('')
  const [routingEntries, setRoutingEntries] = useState<Loaded<RoutingEntry>>({ items: null })
  const [learnings, setLearnings] = useState<Loaded<SessionFile>>({ items: null })
  const [selectedLearning, setSelectedLearning] = useState<string | null>(null)
  const [learningFile, setLearningFile] = useState<Loaded<string> | null>(null)

  useEffect(() => {
    const load = async () => {
      setSessions(await read(window.electron.sessionList?.(50), (result) => newestFirst(result.sessions)))
      setLearnings(await read(window.electron.learningsList?.(50), (result) => newestFirst(result.files)))

      const dates = await read(window.electron.routingGetDates?.(), (result) => result.dates)
      if (!dates.items) return setRoutingEntries({ items: null, error: dates.error })
      setRoutingDates(dates.items)
      const firstDate = dates.items[0] ?? ''
      setSelectedRoutingDate(firstDate)
      setRoutingEntries(firstDate ? await readRouting(firstDate) : { items: [] })
    }
    load().catch(() => {})
  }, [])

  const openSession = async (filePath: string) => {
    setSelectedSession(filePath)
    setSessionFile({ items: null })
    setSessionFile(await read(window.electron.sessionRead?.(filePath), (result) => [result.content]))
  }

  const loadRoutingDate = async (dateStr: string) => {
    setSelectedRoutingDate(dateStr)
    setRoutingEntries({ items: null })
    setRoutingEntries(await readRouting(dateStr))
  }

  const openLearning = async (filePath: string) => {
    setSelectedLearning(filePath)
    setLearningFile({ items: null })
    setLearningFile(await read(window.electron.learningsRead?.(filePath), (result) => [result.content]))
  }

  return (
    <div className="flex h-full flex-col">
      <div className="arcrelay-panel-head flex flex-wrap items-center gap-1 border-b border-border px-3 py-1.5">
        {TABS.map(({ id, label, tooltip, icon }) => (
          <IconButton
            key={id}
            icon={icon}
            label={label}
            tooltip={tooltip}
            aria-pressed={activeTab === id}
            onClick={() => setActiveTab(id)}
            className={activeTab === id ? 'arcrelay-tab-active text-text' : 'text-text-muted'}
          />
        ))}
        <span className="ml-auto">
          <IconButton icon={FolderOpen} label="Open the learnings folder" onClick={() => window.electron.learningsOpenDir?.()} />
        </span>
      </div>

      {activeTab === 'sessions' ? (
        <FileBrowser item="session" list={sessions} selected={selectedSession} file={sessionFile} onOpen={openSession} />
      ) : activeTab === 'routing' ? (
        <div className="flex min-h-0 flex-1 flex-col">
          {routingDates.length > 0 && (
            <div className="border-b border-border px-3 py-2">
              <Tooltip text="Day of the routing log">
                <select
                  aria-label="Routing log date"
                  value={selectedRoutingDate}
                  onChange={(event) => loadRoutingDate(event.target.value)}
                  className="arcrelay-input rounded-md px-2 py-1 text-xs"
                >
                  {routingDates.map((date) => (
                    <option key={date} value={date}>{date}</option>
                  ))}
                </select>
              </Tooltip>
            </div>
          )}
          <div className="flex-1 space-y-2 overflow-y-auto p-3">
            <ListNote list={routingEntries} what="the routing log" />
            {routingEntries.items?.map((entry, index) => <RoutingEntryCard key={`${entry.timestamp}-${index}`} entry={entry} />)}
          </div>
        </div>
      ) : (
        <FileBrowser item="learning" list={learnings} selected={selectedLearning} file={learningFile} onOpen={openLearning} />
      )}
    </div>
  )
}

function ListNote({ list, what }: { list: Loaded<unknown>; what: string }) {
  if (list.error) {
    return <p className="flex items-start gap-1.5 break-words px-3 py-3 text-xs text-text"><StatusMark state="failed" /><span>Could not read {what}: {list.error}</span></p>
  }
  if (!list.items) return <p className="flex items-center gap-1.5 px-3 py-3 text-xs text-text-muted"><StatusMark state="busy" />Loading</p>
  if (list.items.length === 0) return <p className="px-3 py-3 text-xs text-text-muted">None yet</p>
  return null
}

/** `file` is the opened file: null until one is picked, then loading, failed or its text. */
function FileBrowser({ item, list, selected, file, onOpen }: {
  item: 'session' | 'learning'
  list: Loaded<SessionFile>
  selected: string | null
  file: Loaded<string> | null
  onOpen: (filePath: string) => void
}) {
  return (
    <div className="flex min-h-0 flex-1 overflow-hidden">
      <div className="w-56 max-w-[45%] shrink-0 overflow-y-auto border-r border-border bg-[#14181d]">
        <ListNote list={list} what={`${item}s`} />
        {list.items?.map((entry) => (
          <button
            key={entry.path}
            onClick={() => onOpen(entry.path)}
            aria-pressed={selected === entry.path}
            className={`w-full border-b border-border/60 px-3 py-2.5 text-left transition-colors ${
              selected === entry.path ? 'bg-[#1f252d] text-text' : 'text-text-muted hover:bg-[#1a2027] hover:text-text'
            }`}
          >
            <p className="text-xs font-medium">{entry.date}</p>
            <p className="mt-0.5 break-words text-[11px]">{entry.filename.replace(`_${item}.md`, '').slice(11)}</p>
          </button>
        ))}
      </div>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-[#101318] p-4">
        {file ? (
          <>
            <ListNote list={file} what={`the ${item}`} />
            {file.items?.[0] && <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-text">{file.items[0]}</pre>}
          </>
        ) : (
          list.items?.length ? <div className="flex h-full items-center justify-center text-xs italic text-text-muted">Select a {item}</div> : null
        )}
      </div>
    </div>
  )
}

function RoutingEntryCard({ entry }: { entry: RoutingEntry }) {
  const reason = [entry.reason.replace(/\.$/, ''), entry.estimatedCost !== undefined && `Estimated cost: $${entry.estimatedCost}`].filter(Boolean).join('. ')
  return (
    <div className="arcrelay-subpanel min-w-0 rounded-lg px-2.5 py-2 text-xs">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <Tooltip text={reason}>
          <span tabIndex={0} className="rounded font-medium text-text">{entry.chosenTier}</span>
        </Tooltip>
        {entry.wasOverridden && <span className="text-text-muted">overridden</span>}
        {entry.estimatedCost !== undefined && <span className="tabular-nums text-text-muted">est. {formatCurrency(entry.estimatedCost)}</span>}
        <span className="ml-auto text-text-muted">{new Date(entry.timestamp).toLocaleTimeString()}</span>
      </div>
      <p className="mt-0.5 break-words text-text-muted">{entry.queryPreview}</p>
      {entry.requestTokens && (
        <div className="mt-1.5">
          <Gauge label="Request tokens (estimate)" value={entry.requestTokens.used} limit={entry.requestTokens.max} />
        </div>
      )}
    </div>
  )
}
