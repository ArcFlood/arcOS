import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import ServiceCard from '../services/ServiceCard'
import type { ServiceView } from '../../services/serviceState'
import { useServiceStore, useServiceViews } from '../../stores/serviceStore'
import IconButton from '../visual/IconButton'
import { KeyRound, RefreshCw } from '../visual/icons'
import StatusMark, { STATE_NAMES } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'

const MARGIN = 8

const spokenState = (view: ServiceView) => (view.state === 'key-saved' ? view.detail : STATE_NAMES[view.state])

/** The six services in the top bar. Each opens a small popover with its state, the fix and its controls. */
export default function HealthStrip({ onOpenSettings }: { onOpenSettings: () => void }) {
  const views = useServiceViews()
  const services = useServiceStore((s) => s.services)
  const monitor = useServiceStore((s) => s.monitor)
  const checkNow = useServiceStore((s) => s.checkNow)
  const checking = useServiceStore((s) => s.checking)
  const checkError = useServiceStore((s) => s.checkError)
  const [openId, setOpenId] = useState<string | null>(null)
  const rootRef = useRef<HTMLUListElement>(null)
  const popoverRef = useRef<HTMLDivElement>(null)

  const trigger = (id: string) => rootRef.current?.querySelector<HTMLElement>(`[data-service="${id}"]`)
  const close = () => {
    if (openId) trigger(openId)?.focus()
    setOpenId(null)
  }

  useEffect(() => {
    if (!openId) return
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpenId(null)
    }
    // Its place was measured for the old window size.
    const onResize = () => setOpenId(null)
    window.addEventListener('mousedown', onPointerDown)
    window.addEventListener('resize', onResize)
    return () => {
      window.removeEventListener('mousedown', onPointerDown)
      window.removeEventListener('resize', onResize)
    }
  }, [openId])

  // Fixed and kept inside the window, so neither the bar nor the window edge cuts it off.
  useLayoutEffect(() => {
    const popover = popoverRef.current
    const anchor = openId && trigger(openId)?.getBoundingClientRect()
    if (!popover || !anchor) return
    const { width } = popover.getBoundingClientRect()
    popover.style.left = `${Math.max(MARGIN, Math.min(anchor.left, window.innerWidth - width - MARGIN))}px`
    popover.style.top = `${anchor.bottom + MARGIN}px`
  }, [openId])

  return (
    <ul
      ref={rootRef}
      aria-label="Service health"
      className="titlebar-no-drag flex min-w-0 items-center gap-0.5"
      // Tab out of an open popover closes it, as a click outside does.
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenId(null)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !openId) return
        event.stopPropagation()
        close()
      }}
    >
      {views.map((view) => {
        const service = services.find(({ name }) => name === view.id)
        const monitorAt = Date.parse(monitor?.services.find(({ name }) => name === view.id)?.lastChecked ?? '') || 0
        const lastChecked = Math.max(service?.checkedAt ?? 0, monitorAt)
        const checkedAt = lastChecked ? `Checked at ${new Date(lastChecked).toLocaleTimeString()}` : null
        const healthy = view.state === 'working' || view.state === 'key-saved'
        // ServiceCard already writes out the detail of a service that is not healthy.
        const checked = healthy ? [view.detail.replace(/\.$/, ''), checkedAt].filter(Boolean).join('. ') : checkedAt
        const isOpen = openId === view.id
        return (
          <li key={view.id} className="min-w-0">
            <Tooltip text={[`${view.name}: ${view.detail.replace(/\.$/, '')}`, checkedAt].filter(Boolean).join('. ')}>
              <button
                type="button"
                data-service={view.id}
                aria-label={`${view.name}: ${spokenState(view)}`}
                aria-expanded={isOpen}
                aria-controls={isOpen ? `health-${view.id}` : undefined}
                onClick={() => setOpenId(isOpen ? null : view.id)}
                className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 py-1 text-[11px] text-text-muted transition-colors hover:bg-[#171c22] hover:text-text"
              >
                {view.state === 'key-saved' ? <KeyRound size={14} aria-hidden className="shrink-0" /> : <StatusMark state={view.state} label="" />}
                <span className="truncate">{view.name}</span>
              </button>
            </Tooltip>
            {isOpen && (
              <div
                ref={popoverRef}
                id={`health-${view.id}`}
                role="dialog"
                aria-label={view.name}
                className="fixed left-0 top-0 z-50 max-h-[calc(100vh-4.5rem)] w-72 max-w-[calc(100vw-1rem)] space-y-2 overflow-y-auto rounded-xl border border-border bg-[#0f1318] p-2 shadow-xl"
              >
                <ServiceCard
                  view={view}
                  service={service}
                  onOpenSettings={() => {
                    setOpenId(null)
                    onOpenSettings()
                  }}
                />
                <div className="flex items-center justify-between gap-2 px-1">
                  <p className="min-w-0 break-words text-xs text-text-muted">{checked}</p>
                  <IconButton
                    icon={RefreshCw}
                    label="Check now"
                    tooltip="Check all services now. arcRelay also checks every 30 seconds."
                    disabledReason={checking ? 'Already checking' : undefined}
                    onClick={() => void checkNow()}
                  />
                </div>
                {/* Mounted before the error arrives, so it is announced. */}
                <div role="alert">
                  {checkError && (
                    <p className="flex items-start gap-1.5 break-words px-1 text-xs text-danger">
                      <StatusMark state="failed" />
                      <span>{checkError}</span>
                    </p>
                  )}
                </div>
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}
