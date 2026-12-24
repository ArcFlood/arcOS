import { useCallback, useEffect, useRef, useState } from 'react'
import {
  searchMemory, getMemoryStatus, triggerIngest,
  sourceLabel, sourceColor, formatMemoryRank,
  scanMemoryHygiene, deleteMemoryHygieneCandidates,
  MemoryChunk, MemoryHygieneCandidate, MemoryQueryResult, MemoryStatus,
} from '../../services/memoryService'
import { useTraceStore } from '../../stores/traceStore'
import IconButton from '../visual/IconButton'
import { ExternalLink, X } from '../visual/icons'
import StatusMark, { type StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

export default function MemoryWorkspacePanel() {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<MemoryQueryResult | null>(null)
  const [status, setStatus] = useState<MemoryStatus | null>(null)
  const [searching, setSearching] = useState(false)
  const [ingesting, setIngesting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hygieneCandidates, setHygieneCandidates] = useState<MemoryHygieneCandidate[] | null>(null)
  const [selectedHygienePaths, setSelectedHygienePaths] = useState<string[]>([])
  const [hygieneScanning, setHygieneScanning] = useState(false)
  const [hygieneDeleting, setHygieneDeleting] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const appendTraceEntry = useTraceStore((s) => s.appendEntry)

  const loadStatus = useCallback(async () => {
    const current = await getMemoryStatus()
    setStatus(current)
  }, [])

  useEffect(() => {
    loadStatus().catch(() => {})
    setTimeout(() => inputRef.current?.focus(), 80)
  }, [loadStatus])

  // An index run ends on the server, so poll until it reports done.
  useEffect(() => {
    if (!status?.ingest_running) return
    const timer = setInterval(() => { loadStatus().catch(() => {}) }, 3000)
    return () => clearInterval(timer)
  }, [status?.ingest_running, loadStatus])

  const handleSearch = async () => {
    const nextQuery = query.trim()
    if (!nextQuery || searching) return
    setSearching(true)
    setError(null)
    const res = await searchMemory(nextQuery, { limit: 20 })
    setSearching(false)
    if (!res.success) {
      setResults(null)
      setError(res.error ?? 'Search failed')
      appendTraceEntry({
        source: 'memory',
        level: 'error',
        title: 'Memory search failed',
        detail: res.error ?? 'Search failed',
        relatedPanels: ['memory', 'transparency'],
        entityLabel: nextQuery,
      })
      return
    }
    setResults(res)
    appendTraceEntry({
      source: 'memory',
      level: 'success',
      title: `Memory search: ${nextQuery}`,
      detail: `${res.total_results} results in ${res.query_time_ms}ms.`,
      relatedPanels: ['memory', 'history'],
      entityLabel: nextQuery,
    })
  }

  const handleIngest = async (force: boolean) => {
    setIngesting(true)
    const res = await triggerIngest(force)
    setIngesting(false)
    if (!res.success) {
      setError(res.error ?? 'Ingest failed')
      appendTraceEntry({
        source: 'memory',
        level: 'error',
        title: 'Memory ingest failed',
        detail: res.error ?? 'Ingest failed',
        relatedPanels: ['memory', 'services'],
        entityLabel: 'ingest',
      })
      return
    }
    setTimeout(() => loadStatus(), 1000)
    appendTraceEntry({
      source: 'memory',
      level: 'info',
      title: force ? 'Forced memory ingest requested' : 'Memory re-index requested',
      detail: res.message ?? 'ARC-Memory ingest call completed.',
      relatedPanels: ['memory', 'services'],
      entityLabel: 'ingest',
    })
  }

  const handleHygieneScan = async () => {
    if (hygieneScanning || hygieneDeleting) return
    setHygieneScanning(true)
    setError(null)
    const res = await scanMemoryHygiene()
    setHygieneScanning(false)
    if (!res.success) {
      setError(res.error ?? 'Memory hygiene scan failed')
      return
    }
    setHygieneCandidates(res.candidates)
    setSelectedHygienePaths(res.candidates.map((candidate) => candidate.filePath))
    appendTraceEntry({
      source: 'memory',
      level: 'info',
      title: 'Memory hygiene scan completed',
      detail: `${res.candidates.length} low-value memory candidate${res.candidates.length === 1 ? '' : 's'} found.`,
      relatedPanels: ['memory', 'history'],
      entityLabel: 'hygiene',
    })
  }

  const handleHygieneDelete = async () => {
    if (hygieneDeleting || selectedHygienePaths.length === 0) return
    const confirmed = window.confirm(`Move ${selectedHygienePaths.length} selected low-value memory file${selectedHygienePaths.length === 1 ? '' : 's'} to Trash?`)
    if (!confirmed) return
    setHygieneDeleting(true)
    setError(null)
    const res = await deleteMemoryHygieneCandidates(selectedHygienePaths)
    setHygieneDeleting(false)
    if (!res.success) {
      setError(res.error ?? 'Memory hygiene delete failed')
      return
    }
    setHygieneCandidates((current) => current?.filter((candidate) => !res.deleted.includes(candidate.filePath)) ?? null)
    setSelectedHygienePaths([])
    appendTraceEntry({
      source: 'memory',
      level: 'success',
      title: 'Memory hygiene cleanup completed',
      detail: `${res.deleted.length} low-value memory file${res.deleted.length === 1 ? '' : 's'} moved to Trash. Re-index memory to refresh search results.`,
      relatedPanels: ['memory', 'services'],
      entityLabel: 'hygiene',
    })
  }

  const searchOff = searching ? 'Already running' : !query.trim() ? 'Type a search first' : undefined
  const scanOff = hygieneScanning ? 'Already running' : hygieneDeleting ? 'Wait for the move to Trash to finish' : undefined
  const trashOff = hygieneDeleting ? 'Already running' : selectedHygienePaths.length === 0 ? 'Select files first' : undefined

  return (
    <div className="space-y-4 p-4">
      <section className="arcrelay-subpanel rounded-xl p-3">
        <div className="flex flex-wrap gap-2">
          <Tooltip text="Search prior sessions, solutions and citations">
            <input
              ref={inputRef}
              aria-label="Search memory"
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') handleSearch() }}
              placeholder="Search prior sessions, solutions, and citations..."
              className="arcrelay-input min-w-0 flex-[1_1_10rem] rounded-md px-3 py-2 text-sm"
            />
          </Tooltip>
          <Tooltip text={searchOff ?? 'Search the memory index'}>
            <button
              onClick={handleSearch}
              aria-disabled={searchOff ? true : undefined}
              className={`arcrelay-action-primary rounded-md px-3 py-2 text-xs font-semibold uppercase tracking-wider ${searchOff ? 'cursor-not-allowed opacity-40' : ''}`}
            >
              Search
            </button>
          </Tooltip>
        </div>
        {results && (
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-text-muted">
            <span className="tabular-nums">{results.total_results} results · {results.query_time_ms}ms</span>
            <IconButton icon={X} label="Clear results" tooltip="Clear results and show the index" onClick={() => setResults(null)} />
          </div>
        )}
      </section>

      {error && (
        <p role="alert" className="flex items-start gap-1.5 break-words rounded-xl border border-danger/40 bg-danger/10 px-3 py-3 text-xs text-text">
          <StatusMark state="failed" />
          <span>{error}</span>
        </p>
      )}

      {!results && (
        <MemoryIndex status={status} ingesting={ingesting} onIngest={() => handleIngest(false)} />
      )}

      <div className="space-y-3">
        {searching && (
          <p className="flex items-center gap-1.5 text-xs text-text-muted"><StatusMark state="busy" label="" />Searching</p>
        )}
        {results && results.chunks.length === 0 && !searching && (
          <p className="text-xs text-text-muted">No results for "{query}"</p>
        )}
        {results?.chunks.map((chunk, index) => {
          const citation = results.citations.find((item) => item.source_path === chunk.source_path)
          return (
            <MemoryChunkCard
              key={`${chunk.conversation_id}-${chunk.chunk_index}-${index}`}
              chunk={chunk}
              obsidianUri={citation?.obsidian_uri}
            />
          )
        })}
      </div>

      <section className="arcrelay-subpanel rounded-xl p-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h3 className="arcrelay-kicker">Memory Hygiene</h3>
          <div className="flex flex-wrap gap-2">
            <Tooltip text={scanOff ?? 'Finds empty, under-1KB, duplicate or placeholder memory files'}>
              <button
                onClick={handleHygieneScan}
                aria-disabled={scanOff ? true : undefined}
                className={`arcrelay-action rounded px-2 py-1 text-[10px] uppercase tracking-wider ${scanOff ? 'cursor-not-allowed opacity-40' : ''}`}
              >
                {hygieneScanning ? 'Scanning' : 'Scan'}
              </button>
            </Tooltip>
            <Tooltip text={trashOff ?? 'Moves the selected files to Trash, after you confirm'}>
              <button
                onClick={handleHygieneDelete}
                aria-disabled={trashOff ? true : undefined}
                className={`btn-danger rounded px-2 py-1 text-[10px] uppercase tracking-wider ${trashOff ? 'cursor-not-allowed opacity-40' : ''}`}
              >
                {hygieneDeleting ? 'Moving' : `Move to Trash ${selectedHygienePaths.length || ''}`}
              </button>
            </Tooltip>
          </div>
        </div>
        {hygieneCandidates && (
          <div className="mt-3 space-y-2">
            {hygieneCandidates.length === 0 ? (
              <p className="text-xs text-text-muted">No low-value memory candidates found.</p>
            ) : (
              hygieneCandidates.map((candidate) => {
                const checked = selectedHygienePaths.includes(candidate.filePath)
                return (
                  <label key={candidate.id} className="block rounded-lg border border-border bg-[#12161b] px-3 py-2 text-xs">
                    <div className="flex items-start gap-3">
                      <Tooltip text="Select to move to Trash">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedHygienePaths((current) => checked
                            ? current.filter((entry) => entry !== candidate.filePath)
                            : [...current, candidate.filePath])
                        }}
                        className="mt-1"
                      />
                      </Tooltip>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="break-words font-semibold text-text">{candidate.title}</p>
                          <span className="rounded border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-text-muted">{candidate.source}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-warning">{candidate.reason}</p>
                        <p className="mt-1 break-words text-[11px] leading-5 text-text-muted">{candidate.preview}</p>
                        <p className="mt-1 truncate text-[10px] text-text-muted">{candidate.filePath}</p>
                      </div>
                    </div>
                  </label>
                )
              })
            )}
          </div>
        )}
      </section>
    </div>
  )
}

function MemoryChunkCard({ chunk, obsidianUri }: { chunk: MemoryChunk; obsidianUri?: string }) {
  const [expanded, setExpanded] = useState(false)
  const appendTraceEntry = useTraceStore((s) => s.appendEntry)
  const color = sourceColor(chunk.source_type)
  const label = sourceLabel(chunk.source_type)
  const excerpt = chunk.text.length > 240 ? `${chunk.text.slice(0, 240)}…` : chunk.text

  return (
    <div className="rounded-xl border border-border bg-[#12161b] px-3 py-3">
      <div className="flex items-start gap-2">
        <span
          className="mt-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold"
          style={{ backgroundColor: `${color}20`, color }}
        >
          {label}
        </span>
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-medium text-text">{chunk.title}</p>
          <p className="break-words text-[11px] text-text-muted">{chunk.date} · chunk {chunk.chunk_index + 1}</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-text-muted">{formatMemoryRank(chunk)}</span>
          {obsidianUri && (
            <IconButton
              icon={ExternalLink}
              label={`Open ${chunk.title} in Obsidian`}
              onClick={() => {
                window.electron.openExternal(obsidianUri)
                appendTraceEntry({
                  source: 'memory',
                  level: 'info',
                  title: `Opened citation for ${chunk.title}`,
                  detail: 'Citation opened in Obsidian.',
                  relatedPanels: ['memory', 'history'],
                  entityLabel: chunk.source_path,
                })
              }}
            />
          )}
        </div>
      </div>
      <div className="mt-3 whitespace-pre-wrap break-words text-xs leading-6 text-text-muted">
        {expanded ? chunk.text : excerpt}
      </div>
      {chunk.text.length > 240 && (
        <Tooltip text={expanded ? 'Show the excerpt only' : 'Show the whole passage'}>
          <button
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className="mt-2 text-[11px] text-text-muted hover:text-text"
          >
            {expanded ? 'Show less' : 'Show more'}
          </button>
        </Tooltip>
      )}
    </div>
  )
}

/** Offline, the counts are not known, so they show a dash and never a 0 that reads as an empty index. */
function MemoryIndex({ status, ingesting, onIngest }: { status: MemoryStatus | null; ingesting: boolean; onIngest: () => void }) {
  const known = Boolean(status?.running)
  const { state, note, disabledReason } = memoryIndexView(status, ingesting)
  return (
    <section className="arcrelay-subpanel rounded-xl p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs text-text">
          <StatusMark state={state} />
          {note}
        </p>
        <Tooltip text={disabledReason ?? 'Re-index changed files'}>
          <button
            aria-disabled={disabledReason ? true : undefined}
            onClick={disabledReason ? undefined : onIngest}
            className={`arcrelay-action rounded px-2 py-1 text-[10px] uppercase tracking-wider ${disabledReason ? 'cursor-not-allowed opacity-40' : ''}`}
          >
            Re-index
          </button>
        </Tooltip>
      </div>
      <div className="mt-3 arcrelay-fit-grid gap-3">
        <MemoryStat label="Documents" value={known ? String(status?.indexed_docs) : null} />
        <MemoryStat label="Chunks" value={known ? String(status?.indexed_chunks) : null} />
        <MemoryStat label="DB Size" value={known ? `${status?.db_size_mb} MB` : null} />
      </div>
    </section>
  )
}

function memoryIndexView(status: MemoryStatus | null, ingesting: boolean): { state: StatusState; note: string; disabledReason?: string } {
  if (!status) return { state: 'busy', note: 'Checking', disabledReason: 'Checking the memory service' }
  // Failed or offline wins over busy: a stale ingest flag must not hide them.
  const busy = status.running && (status.ingest_running || ingesting)
  if (status.error) return { state: 'failed', note: `Status check failed: ${status.error}. If ARC-Memory is stopped, start it in Services.`, disabledReason: 'ARC-Memory could not be checked' }
  if (!status.running) return { state: 'off', note: 'Offline. Start it in Services.', disabledReason: 'ARC-Memory is offline' }
  if (busy) return { state: 'busy', note: 'Indexing', disabledReason: 'Indexing now' }
  if (status.last_indexed) return { state: 'working', note: `Indexed ${new Date(status.last_indexed).toLocaleDateString()}` }
  if (status.indexed_docs === 0) return { state: 'setup', note: 'Never indexed' }
  return { state: 'working', note: 'Indexed, date not recorded' }
}

function MemoryStat({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="rounded-lg border border-border bg-[#12161b] px-3 py-2.5">
      <p className="arcrelay-kicker">{label}</p>
      <p className="mt-1 break-words text-sm font-medium tabular-nums text-text">
        {value ?? <><span aria-hidden>—</span><span className="sr-only">Not known</span></>}
      </p>
    </div>
  )
}
