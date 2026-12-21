import { useEffect, useMemo, useRef, useState } from 'react'
import { useServiceStore, useServiceViews } from '../../stores/serviceStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { LocalModelInfo } from '../../stores/types'
import Gauge from '../visual/Gauge'
import IconButton from '../visual/IconButton'
import { CircleCheck, Download, X } from '../visual/icons'
import StatusMark, { type StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

interface PullState {
  name: string
  status: string
  total?: number
  completed?: number
  /** Set when Ollama refused or the download ended before Ollama said it succeeded. */
  error?: string
  /** Set only when Ollama confirms success. */
  done: boolean
}

// Recommended models per PRD v2 — Qwen 3 family is the 2026 standard
const SUGGESTED_MODELS = [
  { name: 'qwen3:14b', desc: 'Primary — best quality/speed balance. HumanEval ~85%.', badge: 'RECOMMENDED', ram: '16GB' },
  { name: 'qwen3:7b', desc: 'Fast — 76.0% HumanEval, best sub-8B model. Low RAM.', badge: 'FAST', ram: '8GB' },
  { name: 'qwen2.5-coder:14b', desc: 'Coding — fine-tuned for code. Best local coding model.', badge: 'CODING', ram: '16GB' },
  { name: 'deepseek-r1:14b', desc: 'Reasoning — chain-of-thought visible. Math + logic.', badge: 'REASONING', ram: '16GB' },
  { name: 'mistral:7b', desc: '7B — solid general purpose alternative.', badge: null, ram: '8GB' },
]

export default function ModelManager() {
  const ollama = useServiceViews().find((view) => view.id === 'ollama')
  // Working and warning both mean Ollama answers, so its models can be managed.
  const ollamaRunning = ollama?.state === 'working' || ollama?.state === 'warning'
  const availableModels = useServiceStore((s) => s.availableOllamaModels)
  const availableModelDetails = useServiceStore((s) => s.availableOllamaModelDetails)
  const fetchOllamaModels = useServiceStore((s) => s.fetchOllamaModels)
  const fetchOllamaModelDetails = useServiceStore((s) => s.fetchOllamaModelDetails)
  const autoFixOllamaModel = useSettingsStore((s) => s.autoFixOllamaModel)
  const selectedModel = useSettingsStore((s) => s.settings.ollamaModel)

  const [pullInput, setPullInput] = useState('')
  const [pullState, setPullState] = useState<PullState | null>(null)
  const [deletingModel, setDeletingModel] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const pulling = pullState && !pullState.done && !pullState.error ? pullState.name : null

  useEffect(() => {
    if (!ollamaRunning) return
    fetchOllamaModelDetails().catch(() => {})
  }, [fetchOllamaModelDetails, ollamaRunning])

  const modelDetailsByName = useMemo(
    () => new Map(availableModelDetails.map((model) => [model.name, model])),
    [availableModelDetails]
  )

  const totalInstalledSizeBytes = useMemo(
    () => availableModelDetails.reduce((sum, model) => sum + model.sizeBytes, 0),
    [availableModelDetails]
  )

  // ── Pull a model ─────────────────────────────────────────────────
  const handlePull = async (modelName: string) => {
    if (!ollamaRunning || pulling) return
    const name = modelName.trim()
    if (!name) return

    setError(null)
    setPullState({ name, status: 'Starting download', done: false })
    setPullInput('')

    const streamId = crypto.randomUUID()
    abortRef.current = new AbortController()
    const fail = (reason: string) => {
      cleanup()
      setPullState({ name, status: '', error: reason, done: false })
    }

    const cleanup = window.electron.onStreamEvent(streamId, (raw: unknown) => {
      const data = raw as { type: string; status?: string; total?: number; completed?: number; error?: string }

      if (data.type === 'progress') {
        setPullState({ name, status: data.status ?? '', total: data.total, completed: data.completed, done: false })
      } else if (data.type === 'done') {
        // Main sends done only after Ollama's own success line.
        cleanup()
        setPullState({ name, status: '', done: true })
        fetchOllamaModels().then((models) => {
          if (models.length > 0) autoFixOllamaModel(models)
        })
        fetchOllamaModelDetails().catch(() => {})
        setTimeout(() => setPullState((current) => (current?.done && current.name === name ? null : current)), 2000)
      } else if (data.type === 'error') {
        fail(data.error ?? 'Pull failed')
      }
    })

    abortRef.current.signal.addEventListener('abort', () => {
      cleanup()
      window.electron.streamAbort(streamId)
      setPullState(null)
    })

    try {
      await window.electron.ollamaPullModel({ streamId, modelName: name })
    } catch (e) {
      fail(String(e))
    }
  }

  // ── Delete a model ────────────────────────────────────────────────
  const handleDelete = async (modelName: string) => {
    if (deletingModel) return
    if (!window.confirm(`Delete ${modelName}? It is removed from this computer. To use it again, download it again.`)) return
    setError(null)
    setDeletingModel(modelName)
    try {
      const result = await window.electron.ollamaDeleteModel(modelName)
      if (result.success) {
        await fetchOllamaModels()
        await fetchOllamaModelDetails()
      } else {
        setError(result.error ?? 'Delete failed')
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setDeletingModel(null)
    }
  }

  if (!ollamaRunning) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-lg bg-surface-elevated px-4 py-3 text-xs text-text-muted">
        <StatusMark state={ollama?.state === 'key-saved' ? 'unknown' : ollama?.state ?? 'unknown'} />
        <span>
          Ollama: {(ollama?.detail ?? 'Not checked yet').replace(/\.$/, '')}.
          {ollama?.state === 'off' ? ' Start Ollama to manage local models.' : ollama?.state === 'unknown' || !ollama ? ' Check it from the top bar.' : ''}
        </span>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* Installed models */}
      <div>
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-text-muted">
          Installed ({availableModels.length})
          {availableModelDetails.length > 0 && <span className="ml-2 font-normal normal-case tracking-normal">{formatSize(totalInstalledSizeBytes)} on disk</span>}
        </p>
        {availableModels.length === 0 ? (
          <p className="text-xs italic text-text-muted">No models installed</p>
        ) : (
          <div className="space-y-1">
            {availableModels.map((m) => (
              <InstalledModelCard
                key={m}
                modelName={m}
                selected={selectedModel === m}
                details={modelDetailsByName.get(m)}
                deleting={deletingModel === m}
                disableActions={pulling !== null}
                onDelete={() => handleDelete(m)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Pull progress, kept on screen when it fails so the reason can be read */}
      {pullState && (
        <div className="space-y-1.5 rounded-lg border border-border bg-surface-elevated px-3 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex min-w-0 items-center gap-2 text-xs font-medium text-text">
              <StatusMark {...pullMark(pullState)} />
              <span className="truncate">{pullState.name}</span>
              {pullState.done && <span className="font-normal text-text-muted">Downloaded</span>}
            </span>
            {!pullState.done && (
              <IconButton
                icon={X}
                label={pullState.error ? 'Dismiss' : `Cancel ${pullState.name} download`}
                onClick={() => (pullState.error ? setPullState(null) : abortRef.current?.abort())}
              />
            )}
          </div>
          {pullState.error ? (
            <p role="alert" className="break-words text-xs text-danger">{pullState.error}</p>
          ) : !pullState.done && (
            pullState.total
              ? <Gauge label={pullState.status} value={pullState.completed ?? 0} limit={pullState.total} format={formatSize} />
              : <p className="text-xs text-text-muted">{pullState.status}</p>
          )}
        </div>
      )}

      {/* Error */}
      {error && (
        <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger">{error}</p>
      )}

      {/* Pull new model */}
      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-text-muted">Pull New Model</p>
        <div className="flex gap-2">
          <Tooltip text="A model name from the Ollama library, with an optional :tag such as a size">
            <input
              type="text"
              aria-label="Model to download"
              value={pullInput}
              onChange={(e) => setPullInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handlePull(pullInput)}
              placeholder="e.g. llama3.2:3b"
              disabled={!!pulling}
              className="input-base flex-1 text-xs font-mono"
            />
          </Tooltip>
          <Tooltip text="Download this model with Ollama">
            <button
              onClick={() => handlePull(pullInput)}
              disabled={!pullInput.trim() || !!pulling}
              className="btn-primary text-xs px-3 disabled:opacity-40"
            >
              Pull
            </button>
          </Tooltip>
        </div>

        <div className="space-y-1">
          <p className="text-xs text-text-muted">Recommended</p>
          <div className="grid grid-cols-1 gap-1">
            {SUGGESTED_MODELS.filter((s) => !availableModels.includes(s.name)).map((s) => (
              <Tooltip key={s.name} text={s.desc}>
                <button
                  aria-label={`Pull ${s.name}`}
                  onClick={() => handlePull(s.name)}
                  disabled={!!pulling}
                  className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-2 text-left hover:border-accent/50 hover:bg-surface-elevated disabled:opacity-40"
                >
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    <span className="font-mono text-xs text-text">{s.name}</span>
                    {s.badge && <span className="rounded bg-accent/20 px-1 text-[10px] font-semibold text-accent">{s.badge}</span>}
                    <span className="text-[10px] text-text-muted">{s.ram} RAM</span>
                  </span>
                  <Download size={14} aria-hidden className="shrink-0 text-accent" />
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

function pullMark(pull: PullState): { state: StatusState; label: string } {
  if (pull.error) return { state: 'failed', label: `${pull.name} download failed` }
  if (pull.done) return { state: 'working', label: `${pull.name} downloaded` }
  return { state: 'busy', label: `Downloading ${pull.name}` }
}

function InstalledModelCard({
  modelName,
  details,
  selected,
  deleting,
  disableActions,
  onDelete,
}: {
  modelName: string
  details?: LocalModelInfo
  selected: boolean
  deleting: boolean
  disableActions: boolean
  onDelete: () => void
}) {
  const recommendation = SUGGESTED_MODELS.find((model) => model.name === modelName)
  const name = <span className="truncate font-mono text-sm text-text">{modelName}</span>

  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            {selected && (
              <Tooltip text="In use: the local model ARCOS chats with">
                <span role="img" tabIndex={0} aria-label="In use" className="inline-flex rounded text-success">
                  <CircleCheck size={14} aria-hidden />
                </span>
              </Tooltip>
            )}
            {recommendation ? (
              <Tooltip text={recommendation.desc}>
                <span tabIndex={0} className="min-w-0 rounded">{name}</span>
              </Tooltip>
            ) : name}
          </div>
          <p className="mt-1 text-[11px] text-text-muted">
            {[
              details?.parameterSize,
              details?.quantizationLevel,
              details?.family,
              details ? formatSize(details.sizeBytes) : null,
            ].filter(Boolean).join(' · ') || 'Model metadata unavailable'}
          </p>
        </div>
        <Tooltip text={`Delete ${modelName} from this computer. Asks first.`}>
          <button
            aria-label={`Delete ${modelName}`}
            onClick={onDelete}
            disabled={deleting || disableActions}
            className="shrink-0 text-xs text-danger hover:text-danger/80 disabled:opacity-30"
          >
            {deleting ? 'Deleting' : 'Delete'}
          </button>
        </Tooltip>
      </div>
    </div>
  )
}

function formatSize(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const value = bytes / 1024 ** exponent
  return `${value >= 10 || exponent === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[exponent]}`
}
