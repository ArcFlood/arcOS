import { useState } from 'react'
import { ServiceStatus } from '../../stores/types'
import { useServiceStore, useServiceViews } from '../../stores/serviceStore'
import StatusMark from '../visual/StatusMark'
import ServiceButton from './ServiceButton'

export default function ServiceCard({ service }: { service: ServiceStatus }) {
  const [logsOpen, setLogsOpen] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [copied, setCopied] = useState(false)
  const startService = useServiceStore((s) => s.startService)
  const stopService = useServiceStore((s) => s.stopService)
  const view = useServiceViews().find((each) => each.id === service.name)!
  const busy = view.state === 'busy' || restarting
  const running = service.running === true

  const handleRestart = async () => {
    setRestarting(true)
    await stopService(service.name)
    // Starting while the old one still runs would report a restart that never happened.
    if (!useServiceStore.getState().getService(service.name)?.failed) await startService(service.name)
    setRestarting(false)
  }

  const openLink = async (target: string, kind: 'url' | 'path') => {
    if (kind === 'url') {
      await window.electron.openExternal(target)
      return
    }
    await window.electron.openPath(target)
  }

  const canManagePower = service.name !== 'ollama' && service.manageable !== false
  const logLines = [
    view.detail,
    running && service.port ? `Listening on port ${service.port}` : null,
    service.name === 'ollama' ? `API: http://localhost:${service.port}/api` : null,
    ...(service.detailLines ?? []),
  ].filter((line): line is string => Boolean(line))

  const handleCopyLogs = async () => {
    await navigator.clipboard.writeText(logLines.join('\n'))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div
      className={`rounded-xl border p-3 space-y-3 transition-colors duration-300 ${
        running
          ? 'arcos-subpanel border-success/35'
          : 'arcos-subpanel'
      }`}
    >
      {/* Header row */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {view.state !== 'key-saved' && <StatusMark state={view.state} label="" />}
          <span className="text-sm font-medium text-text">{service.displayName}</span>
          <span className="text-[11px] text-text-muted">:{service.port}</span>
        </div>
        <span className="text-[11px] text-text-muted">{restarting ? 'Restarting' : view.detail}</span>
      </div>

      {/* Controls */}
      <div className="flex items-center gap-1.5">
        {service.manageable === false ? (
          <p className="text-[11px] text-text-muted">{service.managementNote ?? 'Managed outside ARCOS'}</p>
        ) : (
          <>
            {!canManagePower ? (
              <p className="text-[11px] text-text-muted">
                Ollama is managed outside ARCOS. Restarting it here can disconnect loaded models from the runtime.
              </p>
            ) : !running ? (
              <ServiceButton
                label="Start"
                variant="start"
                disabled={busy}
                onClick={() => startService(service.name)}
              />
            ) : (
              <ServiceButton
                label="Stop"
                variant="stop"
                disabled={busy}
                onClick={() => stopService(service.name)}
              />
            )}
            {canManagePower && (
              <ServiceButton
                label={restarting ? 'Restarting...' : 'Restart'}
                variant="restart"
                disabled={busy}
                onClick={handleRestart}
              />
            )}
          </>
        )}
        <button
          onClick={() => setLogsOpen((v) => !v)}
          className="ml-auto text-[11px] text-text-muted hover:text-text transition-colors"
        >
          Logs {logsOpen ? '▾' : '▸'}
        </button>
      </div>

      {/* Error */}
      {service.failed && (
        <p className="text-xs text-danger bg-danger/10 rounded-lg px-2 py-1.5">{service.failed.error}</p>
      )}

      {service.name === 'arc-memory' && (
        <div className="rounded-lg border border-border bg-[#11151a] px-2.5 py-2 text-[11px] text-text-muted">
          Stopping ARC-Memory disables retrieval, indexing, and vault synchronization. Restart it after vault-path changes, ingestion issues, or when the memory service becomes unresponsive.
        </div>
      )}

      {/* Logs panel */}
      {logsOpen && (
        <div className="rounded-lg border border-border bg-[#11151a] p-2 text-xs font-mono min-h-[40px] space-y-1">
          <div className="mb-2 flex items-center justify-end">
            <button
              onClick={() => void handleCopyLogs()}
              className="rounded border border-border px-2 py-1 text-[10px] uppercase tracking-wider text-text-muted transition-colors hover:border-[#93a5b8]/35 hover:text-text"
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          {logLines.map((line) => <p key={line} className="text-text-muted">{line}</p>)}
          {service.links && service.links.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {service.links.map((link) => (
                <button
                  key={`${service.name}-${link.label}`}
                  onClick={() => openLink(link.target, link.kind)}
                  className="rounded border border-border px-2 py-1 text-[10px] uppercase tracking-wider text-text-muted transition-colors hover:border-[#93a5b8]/35 hover:text-text"
                >
                  {link.label}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
