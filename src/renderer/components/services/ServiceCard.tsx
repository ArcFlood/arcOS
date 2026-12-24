import { useEffect, useRef, useState } from 'react'
import type { ServiceView } from '../../services/serviceState'
import { useServiceStore } from '../../stores/serviceStore'
import type { ServiceStatus } from '../../stores/types'
import IconButton from '../visual/IconButton'
import { ChevronDown, ChevronUp, Copy, KeyRound, Play, RotateCw, Settings, Square } from '../visual/icons'
import StatusMark, { STATE_NAMES } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

const STOP_EFFECT: Partial<Record<string, string>> = {
  'arc-memory': 'Search, indexing and vault sync stop too.',
}

interface Props {
  view: ServiceView
  /** Missing for Claude and Voice, which arcRelay does not run. */
  service?: ServiceStatus
  onOpenSettings: () => void
}

export default function ServiceCard({ view, service, onOpenSettings }: Props) {
  const [open, setOpen] = useState(false)
  const [restarting, setRestarting] = useState(false)
  const [copied, setCopied] = useState(false)
  const startService = useServiceStore((s) => s.startService)
  const stopService = useServiceStore((s) => s.stopService)

  const { name } = view
  const state = restarting ? 'busy' : view.state
  const detail = restarting ? 'Restarting' : view.detail
  const healthy = state === 'working' || state === 'key-saved'
  const checkedAt = service?.checkedAt ? `Checked at ${new Date(service.checkedAt).toLocaleTimeString()}` : null
  const isOllama = view.id === 'ollama'
  const canManagePower = service && !isOllama && service.manageable !== false
  const disabledReason = state === 'busy' ? detail : undefined

  // Announce only actions the person started, so the routine checks stay quiet.
  const acting = restarting || Boolean(service?.action)
  const wasActing = useRef(acting)
  const [announcement, setAnnouncement] = useState('')
  useEffect(() => {
    if (acting === wasActing.current) return
    wasActing.current = acting
    setAnnouncement(acting ? `${detail} ${name}` : [`${name}: ${state === 'key-saved' ? detail : STATE_NAMES[state]}`, healthy ? null : detail].filter(Boolean).join('. '))
  }, [acting, detail, healthy, name, state])

  // When the service is already off, a restart simply starts it.
  const restart = async () => {
    if (!service) return
    setRestarting(true)
    if (service.running) await stopService(service.name)
    // Starting while the old one still runs would report a restart that never happened.
    if (!useServiceStore.getState().getService(service.name)?.failed) await startService(service.name)
    setRestarting(false)
  }

  const ollamaHint = isOllama && state === 'off' && !/start it.*outside arcRelay/i.test(detail) ? 'Start it outside arcRelay.' : null
  const managementHint = service?.manageable === false && state === 'off' ? service.managementNote : null
  const hints = [ollamaHint, managementHint].filter(Boolean)
  const summary = hints.length ? [detail.replace(/\.$/, ''), ...hints].join('. ') : detail

  const lines = [
    detail,
    checkedAt,
    service?.port ? `Port ${service.port}` : null,
    isOllama && service?.port ? `API: http://localhost:${service.port}/api` : null,
    isOllama ? 'Managed outside arcRelay, because a restart here can disconnect loaded models.' : null,
    service?.managementNote,
    ...(service?.detailLines ?? []),
  ].filter((line): line is string => Boolean(line))

  const copyDetails = async () => {
    await navigator.clipboard.writeText([name, ...lines].join('\n'))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div className="arcrelay-subpanel min-w-0 space-y-2 rounded-xl p-2.5">
      <span role="status" className="sr-only">{announcement}</span>
      {/* Its own region, so the action above is not read again when Copied clears. */}
      <span role="status" className="sr-only">{copied ? 'Copied' : ''}</span>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tooltip text={[detail.replace(/\.$/, ''), checkedAt].filter(Boolean).join('. ')}>
          <span
            role="img"
            tabIndex={0}
            aria-label={`${name}: ${state === 'key-saved' ? detail : STATE_NAMES[state]}`}
            className="inline-flex min-w-0 items-center gap-2 rounded text-sm font-medium text-text"
          >
            {state === 'key-saved' ? <KeyRound size={14} aria-hidden className="shrink-0 text-text-muted" /> : <StatusMark state={state} label="" />}
            <span className="truncate">{name}</span>
          </span>
        </Tooltip>
        <div className="flex gap-1">
          {canManagePower && service.running !== null && (
            // One slot, so the focused button stays in place when Start becomes Stop.
            <IconButton
              icon={service.running ? Square : Play}
              label={`${service.running ? 'Stop' : 'Start'} ${name}`}
              tooltip={service.running ? [`Stop ${name}.`, STOP_EFFECT[service.name]].filter(Boolean).join(' ') : undefined}
              disabledReason={disabledReason}
              onClick={() => void (service.running ? stopService(service.name) : startService(service.name))}
            />
          )}
          {/* Stays when a restart leaves the service off, so focus is not lost. */}
          {canManagePower && service.running !== null && (
            <IconButton icon={RotateCw} label={`Restart ${name}`} disabledReason={disabledReason} onClick={() => void restart()} />
          )}
          {service ? (
            <IconButton
              icon={open ? ChevronUp : ChevronDown}
              label={`${open ? 'Hide' : 'Show'} ${name} details`}
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            />
          ) : (
            <IconButton icon={Settings} label={`Open ${name} settings`} onClick={onOpenSettings} />
          )}
        </div>
      </div>

      {!healthy && !open && (
        <p className={`break-words text-xs ${state === 'failed' ? 'text-danger' : 'text-text-muted'}`}>
          {summary}
        </p>
      )}

      {open && (
        <div className="space-y-1 break-words font-mono text-xs text-text-muted">
          {lines.map((line) => <p key={line}>{line}</p>)}
          <div className="flex flex-wrap gap-1.5 pt-1">
            {service?.links?.map((link) => (
              <button
                key={link.label}
                onClick={() => void (link.kind === 'url' ? window.electron.openExternal(link.target) : window.electron.openPath(link.target))}
                className="arcrelay-action rounded px-2 py-1 text-xs"
              >
                {link.label}
              </button>
            ))}
            <IconButton icon={Copy} label={`Copy ${name} details`} tooltip={copied ? 'Copied' : undefined} onClick={() => void copyDetails()} />
          </div>
        </div>
      )}
    </div>
  )
}
