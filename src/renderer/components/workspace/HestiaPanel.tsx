import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Box } from '../../workspace/gridGeometry'
import { drag, swap, type Side } from '../../workspace/gridGeometry'
import { ARROW_STEPS, DRAG_AFTER_PX, reannounce, RESIZE_HANDLES, type Handle } from '../../hooks/useGridGesture'
import Gauge from '../visual/Gauge'
import IconButton from '../visual/IconButton'
import { ArrowDown, ArrowUp, Info, SlidersHorizontal } from '../visual/icons'
import StatusMark, { type StatusState } from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'
import ArrangeToolbar from './ArrangeToolbar'
import {
  HESTIA_COLUMNS,
  HESTIA_GRID,
  HESTIA_ROW_PX,
  loadHestiaSettings,
  saveHestiaSettings,
  visibleBoxes,
  withBoxes,
  type HestiaSettings,
  type HestiaWidgetId,
} from '../../workspace/hestiaLayout'

type LocalHestiaSystemMetrics = Awaited<ReturnType<NonNullable<typeof window.electron.hestiaSystemMetrics>>>
type HestiaSensorReading = { id: string; label: string; value: string; type: 'temperature' | 'fan' | 'power' | 'current' | 'voltage' | 'battery'; numericValue?: number; max?: number; suffix?: string }

type HestiaHistoryPoint = {
  sampledAt: number
  cpu: number
  memory: number
  disk: number
  networkIn: number
  networkOut: number
  topProcessCpu: number
}

type HestiaWidgetDefinition = {
  id: HestiaWidgetId
  title: string
  description: string
  render: (reading: LocalHestiaSystemMetrics) => ReactNode
}

const POLL_MS = 2500
/** Four missed polls: the numbers on screen no longer describe now. */
const OLD_AFTER_MS = 4 * POLL_MS

export default function HestiaPanel() {
  const [systemMetrics, setSystemMetrics] = useState<LocalHestiaSystemMetrics | null>(null)
  const [metricsError, setMetricsError] = useState<string | null>(null)
  /** Ticks with every poll, so the age of the reading on screen grows even when no new reading arrives. */
  const [now, setNow] = useState(() => Date.now())
  const [settings, setSettings] = useState<HestiaSettings>(() => loadHestiaSettings(localStorage))
  const [history, setHistory] = useState<HestiaHistoryPoint[]>([])
  const [preview, setPreview] = useState<Box[] | null>(null)
  const stopGesture = useRef<() => void>()
  const keyMove = useRef<{ id: HestiaWidgetId; start: Box[] } | null>(null)
  const [announcement, setAnnouncement] = useState('')
  /** The widget showing arrange buttons, after a click on its move button. */
  const [buttonsFor, setButtonsFor] = useState<HestiaWidgetId | null>(null)
  /** The last press became a drag, so the click that follows it must not start arranging. */
  const dragged = useRef(false)
  const say = (text: string) => setAnnouncement((previous) => reannounce(previous, text))
  const [sensorConfigOpen, setSensorConfigOpen] = useState(false)
  const previousNetworkTotalRef = useRef<number | null>(null)
  const gridRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    let active = true
    // A sample can outlast the poll (iSMC may take 5 s), so a tick never starts a second one.
    let inFlight = false
    const loadMetrics = async () => {
      setNow(Date.now())
      if (inFlight) return
      inFlight = true
      try {
        const next = await window.electron.hestiaSystemMetrics?.()
        if (!active || !next) return
        // A failed sample carries zeros, not readings, so the last good reading stays, with its age.
        if (next.success) setSystemMetrics(next)
        const rootDisk = next.disks.find((disk) => disk.mount === '/') ?? next.disks[0]
        const networkIn = next.network.reduce((sum, network) => sum + (network.bytesIn ?? 0), 0)
        const networkOut = next.network.reduce((sum, network) => sum + (network.bytesOut ?? 0), 0)
        const networkTotal = networkIn + networkOut
        if (next.success) {
          const previousNetworkTotal = previousNetworkTotalRef.current
          previousNetworkTotalRef.current = networkTotal
          const networkDelta = previousNetworkTotal === null ? 0 : Math.max(0, networkTotal - previousNetworkTotal)
          const topProcessCpu = next.topProcesses[0]?.cpuPercent ?? 0
          setHistory((current) => [
            ...current,
            {
              sampledAt: next.sampledAt,
              cpu: next.cpu.totalPercent,
              memory: next.memory.usedPercent,
              disk: rootDisk?.usedPercent ?? 0,
              networkIn: networkDelta,
              networkOut: 0,
              topProcessCpu,
            },
          ].slice(-32))
        }
        setMetricsError(next.success ? null : next.error ?? 'System metrics unavailable.')
      } catch (error) {
        if (active) setMetricsError(String(error))
      } finally {
        inFlight = false
      }
    }

    void loadMetrics()
    const intervalId = window.setInterval(() => void loadMetrics(), POLL_MS)
    return () => {
      active = false
      window.clearInterval(intervalId)
    }
  }, [])

  useEffect(() => {
    saveHestiaSettings(localStorage, settings)
  }, [settings])

  useEffect(() => () => stopGesture.current?.(), [])

  const rootDisk = systemMetrics?.disks.find((disk) => disk.mount === '/') ?? systemMetrics?.disks[0]
  const ageMs = systemMetrics ? Math.max(0, now - systemMetrics.sampledAt) : null
  // A later sample that failed also makes the reading on screen old.
  const old = ageMs !== null && (ageMs > OLD_AFTER_MS || metricsError !== null)
  const readingStatus = readingStatusOf(ageMs, old, metricsError)
  const trend = history.length > 1 ? ` Trend from ${formatChartTime(history[0].sampledAt)} to ${formatChartTime(history[history.length - 1].sampledAt)}.` : ''

  const sensorReadings = useMemo(() => buildSensorReadings(systemMetrics), [systemMetrics])

  const visibleSensorIds = settings.visibleSensorIds.length > 0
    ? settings.visibleSensorIds
    : sensorReadings.map((reading) => reading.id)
  const visibleSensorIdSet = useMemo(() => new Set(visibleSensorIds), [visibleSensorIds])

  const toggleSensorReading = useCallback((id: string) => {
    setSettings((current) => {
      const seed = current.visibleSensorIds.length > 0 ? current.visibleSensorIds : sensorReadings.map((reading) => reading.id)
      const visibleSensorIds = seed.includes(id)
        ? seed.filter((entry) => entry !== id)
        : [...seed, id]
      return { ...current, visibleSensorIds }
    })
  }, [sensorReadings])

  const m = systemMetrics
  // Each widget's details beyond its gauge live in its title's tooltip. render runs only with a good reading.
  const definitions = useMemo<HestiaWidgetDefinition[]>(() => [
    {
      id: 'cpu',
      title: 'CPU',
      description: `Total local CPU use.${m ? ` ${m.cpu.model}, ${m.cpu.coreCount} cores.` : ''}${trend}`,
      render: (r) => (
        <>
          <Gauge label="Total" value={r.cpu.totalPercent} limit={100} format={formatPercent} />
          <Sparkline values={history.map((point) => point.cpu)} />
        </>
      ),
    },
    {
      id: 'memory',
      title: 'Memory',
      description: `Local RAM in use.${m ? ` ${formatPercent(m.memory.usedPercent)} used.` : ''}${trend}`,
      render: (r) => (
        <>
          <Gauge label="Used" value={r.memory.usedBytes} limit={r.memory.totalBytes} format={formatBytes} />
          <Sparkline values={history.map((point) => point.memory)} />
        </>
      ),
    },
    {
      id: 'disk',
      title: 'Disk',
      description: `Primary disk usage.${rootDisk ? ` ${formatPercent(rootDisk.usedPercent)} used.` : ''}${trend}`,
      render: () => rootDisk ? (
        <>
          <Gauge label={rootDisk.mount} value={rootDisk.usedBytes} limit={rootDisk.sizeBytes} format={formatBytes} />
          <Sparkline values={history.map((point) => point.disk)} />
        </>
      ) : <p className="text-xs text-text-muted">No disk sample available.</p>,
    },
    {
      id: 'uptime',
      title: 'Uptime / Boot',
      description: `Local OS uptime.${m ? ` ${m.hostname}, ${m.platform}. Booted ${new Date(m.bootTimeIso).toLocaleString()}.` : ''}`,
      render: (r) => <p className="text-lg font-semibold text-text">{formatDuration(r.uptimeSeconds)}</p>,
    },
    {
      id: 'cpu-cores',
      title: 'CPU Cores',
      description: `Per-core use.${m ? ` ${m.cpu.cores.slice(0, 12).map((core) => `Core ${core.index + 1} ${formatPercent(core.percent)}`).join(', ')}.` : ''}`,
      render: (r) => r.cpu.cores.length > 0 ? (
        <div className="flex h-16 items-stretch gap-0.5">
          {r.cpu.cores.slice(0, 12).map((core) => (
            <CoreBar key={core.index} index={core.index} percent={core.percent} />
          ))}
        </div>
      ) : <p className="text-xs text-text-muted">No core readings.</p>,
    },
    {
      id: 'network',
      title: 'Network',
      description: `Active network interfaces, addresses, and bytes in and out since boot.${trend}`,
      render: (r) => (
        <div className="space-y-2">
          <Sparkline
            values={history.map((point) => point.networkIn + point.networkOut)}
            height={44}
            max={Math.max(1, ...history.map((point) => point.networkIn + point.networkOut))}
          />
          {r.network.map((network) => (
            <div key={`${network.interfaceName}-${network.address ?? 'unknown'}`} className="hestia-signal text-[11px]">
              <div className="flex items-center justify-between gap-3">
                <p className="font-semibold text-text">{network.interfaceName}</p>
                <span className="text-[10px] text-text-muted">{network.address ?? 'no address'}</span>
              </div>
              <p className="mt-1 flex items-center gap-1 text-text-muted">
                <ArrowDown size={11} role="img" aria-label="In" />{formatBytes(network.bytesIn)}
                <ArrowUp size={11} role="img" aria-label="Out" className="ml-2" />{formatBytes(network.bytesOut)}
              </p>
            </div>
          ))}
          {r.network.length === 0 && <p className="text-xs text-text-muted">No active local network interface found.</p>}
        </div>
      ),
    },
    {
      id: 'disk-usage',
      title: 'Disk Usage',
      description: `Mounted filesystems.${m ? ` ${m.disks.slice(0, 1).map((disk) => `${disk.filesystem} on ${disk.mount}`).join(', ')}.` : ''}`,
      render: (r) => (
        <div className="space-y-2">
          {r.disks.slice(0, 1).map((disk) => (
            <div key={`${disk.filesystem}-${disk.mount}`}>
              <Gauge label={disk.mount} value={disk.usedBytes} limit={disk.sizeBytes} format={formatBytes} />
              <p className="mt-1 text-[10px] text-text-muted">{formatBytes(disk.availableBytes)} free</p>
            </div>
          ))}
          {r.disks.length === 0 && <p className="text-xs text-text-muted">No disk sample available.</p>}
        </div>
      ),
    },
    {
      id: 'top-processes',
      title: 'Top Processes',
      description: `Highest CPU processes, longest bar busiest.${m ? ` ${m.topProcesses.slice(0, 6).map((p) => `${p.command} pid ${p.pid}`).join(', ')}.` : ''}`,
      render: (r) => r.topProcesses.length > 0
        ? <ProcessGraphList processes={r.topProcesses} />
        : <p className="text-xs text-text-muted">No process sample available.</p>,
    },
    {
      id: 'sensors',
      title: 'Sensors',
      description: `Temperature and other sensor readings, if a local backend exists.${m?.sensors.available ? ` ${m.sensors.detail}` : ''}`,
      render: (r) => (
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            {r.sensors.available ? <span /> : (
              <p className={`flex min-w-0 items-start gap-1 text-[11px] ${r.sensors.reason === 'missing' ? 'text-text-muted' : 'text-danger'}`}>
                {r.sensors.reason === 'missing'
                  ? <StatusMark state="setup" label="Sensors need setup" />
                  : <StatusMark state="failed" label="Sensors failed" />}
                {r.sensors.detail}
              </p>
            )}
            <IconButton
              icon={SlidersHorizontal}
              label="Choose sensors"
              tooltip="Choose which sensor readings show"
              aria-expanded={sensorConfigOpen}
              onClick={() => setSensorConfigOpen((current) => !current)}
            />
          </div>
          {sensorConfigOpen && (
            <div className="max-h-40 space-y-1 overflow-auto border border-border bg-[#0b0f14] p-1">
              {sensorReadings.map((reading) => (
                <label key={reading.id} className="flex items-center justify-between gap-2 text-[9px] uppercase tracking-wider text-text-muted">
                  <span className="flex min-w-0 items-center gap-1">
                    <input
                      type="checkbox"
                      checked={visibleSensorIdSet.has(reading.id)}
                      onChange={() => toggleSensorReading(reading.id)}
                    />
                    <span className="truncate">{reading.label}</span>
                  </span>
                  <span className="shrink-0 text-text-muted">{reading.type}</span>
                </label>
              ))}
              {sensorReadings.length === 0 && <p className="text-[10px] text-text-muted">No iSMC readings available yet.</p>}
            </div>
          )}
          <div className="hestia-sensor-grid">
            {sensorReadings.filter((reading) => visibleSensorIdSet.has(reading.id)).map((reading) => (
              <MetricLine key={reading.id} label={reading.label} value={reading.value} />
            ))}
          </div>
        </div>
      ),
    },
  ], [history, m, rootDisk, sensorConfigOpen, sensorReadings, toggleSensorReading, trend, visibleSensorIdSet])

  const definitionsById = useMemo(() => new Map(definitions.map((definition) => [definition.id, definition])), [definitions])
  const boxes = preview ?? visibleBoxes(settings)
  const gridRows = Math.max(1, ...boxes.map((box) => box.y + box.h))

  // Moves (sides 0, 0) or resizes a widget by whole cells; the store changes once, on drop. A move onto another
  // widget's title, as it was at the start, swaps the two. Escape or losing the window cancels it.
  const startGesture = (event: React.MouseEvent<HTMLElement>, id: HestiaWidgetId, sideX: Side, sideY: Side) => {
    const grid = gridRef.current
    dragged.current = false
    const target = event.target as HTMLElement
    // A press on the move button of the widget being arranged is a click to come, not a drag that cancels the moves.
    if (event.button !== 0 || !grid || target.closest('button:not([data-move]), input') || (keyMove.current?.id === id && target.closest('[data-move]'))) return
    event.preventDefault()
    stopGesture.current?.()
    keyMove.current = null
    setButtonsFor(null)
    const start = visibleBoxes(settings)
    const head = event.currentTarget.closest('section')?.querySelector('header')?.getBoundingClientRect().height ?? 0
    // The grid does not move or resize during a drag, so it is read once.
    const gridRect = grid.getBoundingClientRect()
    const cellX = gridRect.width / HESTIA_COLUMNS
    // The rect is read once; scrolling the surface mid-drag moves the grid by the scroll distance.
    const surface = grid.closest('.hestia-surface')
    const scroll0 = surface?.scrollTop ?? 0
    const top = () => gridRect.top - ((surface?.scrollTop ?? 0) - scroll0)
    const [startX, startY] = [event.clientX, event.clientY - gridRect.top]
    const result = (pointer: MouseEvent) => {
      const [x, y] = [pointer.clientX - gridRect.left, pointer.clientY - top()]
      const target = sideX === 0 && sideY === 0
        ? start.find((b) => b.id !== id && x >= b.x * cellX && x < (b.x + b.w) * cellX && y >= b.y * HESTIA_ROW_PX && y < b.y * HESTIA_ROW_PX + head)
        : undefined
      return target ? swap(start, id, target.id) : drag(start, id, sideX, sideY, (pointer.clientX - startX) / cellX, (y - startY) / HESTIA_ROW_PX, HESTIA_GRID)
    }
    let dragging = false
    let shown = ''
    const moved = (pointer: MouseEvent) => (dragging ||= Math.hypot(pointer.clientX - startX, pointer.clientY - top() - startY) >= DRAG_AFTER_PX)
    // Redraws only when the cells change, not on every pixel of the pointer.
    const show = (next: Box[]) => {
      const key = JSON.stringify(next)
      if (key === shown) return
      shown = key
      setPreview(next)
    }
    const onMove = (pointer: MouseEvent) => (!(pointer.buttons & 1) ? end() : moved(pointer) && show(result(pointer)))
    const onUp = (pointer: MouseEvent) => {
      dragged.current = moved(pointer)
      const next = dragged.current ? result(pointer) : start
      end()
      keep(start, next)
    }
    const onKey = (key: KeyboardEvent) => {
      if (key.key !== 'Escape') return
      key.stopImmediatePropagation()
      key.preventDefault()
      end()
    }
    const end = () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', end)
      setPreview(null)
      stopGesture.current = undefined
    }
    stopGesture.current = end
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', end)
  }

  // Saves only a real change, so a click or an empty move writes nothing.
  const keep = (start: Box[], next: Box[]) => {
    if (JSON.stringify(next) !== JSON.stringify(start)) setSettings((current) => withBoxes(current, next))
  }

  // The title's move button: Enter or a click starts, Enter keeps, arrows move, Shift+arrows resize, Escape or leaving
  // it cancels. The arrange buttons press the same keys. Returns whether the key did something.
  const arrangeByKey = (key: string, shift: boolean, id: HestiaWidgetId, title: string) => {
    const arranging = keyMove.current?.id === id ? keyMove.current : null
    const current = preview ?? visibleBoxes(settings)
    const stop = (message: string) => {
      keyMove.current = null
      setPreview(null)
      setButtonsFor(null)
      say(message)
    }
    if (key === 'Enter') {
      if (arranging) {
        keep(arranging.start, current)
        stop(`${title} placed`)
      } else startArranging(id, title, false)
      return true
    }
    if (!arranging) return false
    if (key === 'Escape') {
      stop(`${title} move cancelled`)
      return true
    }
    const step = ARROW_STEPS[key]
    if (!step) return false
    const side = shift ? 1 : 0
    const box = current.find((b) => b.id === id)!
    // From the start layout with only this widget changed, so widgets it no longer covers go back.
    const next = drag(arranging.start.map((b) => (b.id === id ? box : b)), id, side, side, step[0], step[1], HESTIA_GRID)
    const placed = next.find((b) => b.id === id)!
    if (placed.x === box.x && placed.y === box.y && placed.w === box.w && placed.h === box.h) say(`${title} cannot go further`)
    else {
      setPreview(next)
      say(`${title}: column ${placed.x + 1}, row ${placed.y + 1}, ${placed.w} by ${placed.h}`)
    }
    return true
  }
  const startArranging = (id: HestiaWidgetId, title: string, withButtons: boolean) => {
    // Activating the move button again mid-arrange only shows the buttons, so the moves so far are kept.
    if (keyMove.current?.id === id) return setButtonsFor(id)
    stopGesture.current?.()
    keyMove.current = { id, start: preview ?? visibleBoxes(settings) }
    setButtonsFor(withButtons ? id : null)
    say(`Arranging ${title}. Arrows move, Shift+arrows resize, Enter keeps, Escape cancels.`)
  }
  const cancelByKey = (id: HestiaWidgetId, title: string) => {
    if (keyMove.current?.id !== id) return
    keyMove.current = null
    setPreview(null)
    setButtonsFor(null)
    say(`${title} move cancelled`)
  }

  return (
    <div className="hestia-surface h-full overflow-auto p-3">
      <p role="status" className="sr-only">{announcement}</p>
      <header className="hestia-header">
        <p className="flex items-center gap-1.5 text-xs text-text-muted">
          <StatusMark state={readingStatus.state} label={readingStatus.label} />{readingStatus.text}
        </p>
        <IconButton
          icon={Info}
          label="About Hestia"
          tooltip="Local tracking only: CPU, memory, disk, network interfaces, top processes, uptime, and sensors when available. arcRelay chain, routing, and service state live in their own modules. Source: the local MIT-licensed hestia-core dashboard."
        />
      </header>

      {metricsError && (
        <p className="mt-3 flex items-start gap-1.5 rounded border border-danger/40 bg-danger/10 p-2 text-xs text-danger">
          <StatusMark state="failed" label="Reading failed" />
          {metricsError}
        </p>
      )}

      <div
        ref={gridRef}
        className="hestia-grid mt-3"
        style={{ minHeight: `${gridRows * HESTIA_ROW_PX}px` }}
      >
        {boxes.map((box) => {
          const definition = definitionsById.get(box.id as HestiaWidgetId)
          return definition && (
            <WidgetShell
              key={box.id}
              definition={definition}
              rect={box}
              onGestureStart={(event, sideX, sideY) => startGesture(event, definition.id, sideX, sideY)}
              showButtons={buttonsFor === definition.id}
              onArrangeKey={(key, shift) => arrangeByKey(key, shift, definition.id, definition.title)}
              onMoveClick={() => {
                if (!dragged.current) startArranging(definition.id, definition.title, true)
                dragged.current = false
              }}
              onMoveBlur={() => cancelByKey(definition.id, definition.title)}
            >
              {systemMetrics ? definition.render(systemMetrics) : <NoReading error={metricsError} />}
            </WidgetShell>
          )
        })}
      </div>
    </div>
  )
}

function WidgetShell({
  definition,
  rect,
  onGestureStart,
  showButtons,
  onArrangeKey,
  onMoveClick,
  onMoveBlur,
  children,
}: {
  definition: HestiaWidgetDefinition
  rect: Box
  onGestureStart: (event: React.MouseEvent<HTMLElement>, sideX: Side, sideY: Side) => void
  showButtons: boolean
  onArrangeKey: (key: string, shift: boolean) => boolean
  onMoveClick: () => void
  onMoveBlur: () => void
  children: ReactNode
}) {
  const moveRef = useRef<HTMLButtonElement>(null)
  // Done, Cancel or Escape ends arranging and the buttons go away, so focus goes back to the move button.
  const arrangeKey = (key: string, shift: boolean) => {
    const used = onArrangeKey(key, shift)
    if (used && (key === 'Enter' || key === 'Escape')) moveRef.current?.focus()
    return used
  }
  return (
    <section
      className="hestia-card hestia-widget group"
      data-hestia-widget={definition.id}
      style={{
        left: `${(rect.x / HESTIA_COLUMNS) * 100}%`,
        top: `${rect.y * HESTIA_ROW_PX}px`,
        width: `${(rect.w / HESTIA_COLUMNS) * 100}%`,
        height: `${rect.h * HESTIA_ROW_PX}px`,
      }}
    >
      {/* Before the content, so a positioned control in it is drawn over them. */}
      {RESIZE_HANDLES.map(([handle, sideX, sideY]) => (
        <div
          key={handle}
          aria-hidden
          data-resize={handle}
          onMouseDown={(event) => onGestureStart(event, sideX, sideY)}
          className={`absolute transition-opacity hover:bg-[#93a5b8]/25 group-hover:opacity-100 ${HANDLE_CLASS[handle]}`}
        />
      ))}
      <header
        className="hestia-widget-header relative cursor-move"
        onMouseDown={(event) => onGestureStart(event, 0, 0)}
        // The move button and the arrange buttons: keys on either arrange, except Enter on an arrange button, which clicks it.
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey || (event.key === 'Enter' && event.target !== moveRef.current)) return
          if (!arrangeKey(event.key, event.shiftKey)) return
          // Arrows also move focus app-wide; not while arranging.
          event.preventDefault()
          event.stopPropagation()
        }}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) onMoveBlur()
        }}
      >
        <div className="min-w-0">
          <Tooltip text={`${definition.description} Move or resize: click for buttons, or press Enter, then arrows move and Shift+arrows resize`}>
            <button ref={moveRef} type="button" data-move onClick={() => { moveRef.current?.focus(); onMoveClick() }} className="arcrelay-kicker inline-flex min-h-6 cursor-move items-center rounded-sm">
              {definition.title}
            </button>
          </Tooltip>
        </div>
        {showButtons && <ArrangeToolbar title={definition.title} onKey={arrangeKey} />}
      </header>
      <div className="hestia-widget-body mt-2">{children}</div>
    </section>
  )
}

/** As on modules: edges are 8 px and corners 24 px, and the bottom-right corner always shows its grip. */
const HANDLE_CLASS: Record<Handle, string> = {
  left: 'inset-y-6 left-0 w-2 cursor-ew-resize opacity-0',
  right: 'inset-y-6 right-0 w-2 cursor-ew-resize opacity-0',
  top: 'inset-x-6 top-0 h-2 cursor-ns-resize opacity-0',
  bottom: 'inset-x-6 bottom-0 h-2 cursor-ns-resize opacity-0',
  top_left: 'left-0 top-0 h-6 w-6 cursor-nwse-resize opacity-0',
  top_right: 'right-0 top-0 h-6 w-6 cursor-nesw-resize opacity-0',
  bottom_left: 'bottom-0 left-0 h-6 w-6 cursor-nesw-resize opacity-0',
  bottom_right: 'bottom-0 right-0 h-6 w-6 cursor-nwse-resize border-b-2 border-r-2 border-[#8fa1b3]',
}

/** Loading and failed look different, and neither draws a number. The reason is in the error above the widgets. */
function NoReading({ error }: { error: string | null }) {
  return error ? (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-danger"><StatusMark state="failed" label={`Failed: ${error}`} />Failed</p>
  ) : (
    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-text-muted"><StatusMark state="busy" label="Waiting for the first reading" />Waiting</p>
  )
}

function Sparkline({
  values,
  height = 52,
  max = 100,
}: {
  values: number[]
  height?: number
  max?: number
}) {
  if (values.length < 2) {
    return <div className="mt-2 h-[42px] border border-border bg-[#0b0f14]" />
  }
  const width = 160
  const ceiling = Math.max(1, max)
  const latest = values[values.length - 1] ?? 0
  const latestPercent = (latest / ceiling) * 100
  const stroke = latestPercent >= 90
    ? 'var(--arcrelay-danger)'
    : latestPercent >= 50
      ? 'var(--arcrelay-warning)'
      : 'var(--arcrelay-success)'
  const fill = latestPercent >= 90
    ? 'rgba(221, 92, 92, 0.16)'
    : latestPercent >= 50
      ? 'rgba(221, 170, 72, 0.16)'
      : 'rgba(90, 167, 115, 0.16)'
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width
    const y = height - (Math.max(0, Math.min(ceiling, value)) / ceiling) * height
    return `${x.toFixed(2)},${y.toFixed(2)}`
  }).join(' ')
  const area = `0,${height} ${points} ${width},${height}`
  return (
    <svg className="mt-2 h-[42px] w-full border border-border bg-[#0b0f14]" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Recent trend">
      <line x1="0" y1={height * 0.5} x2={width} y2={height * 0.5} stroke="rgba(143, 161, 179, 0.18)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      <polyline points={area} fill={fill} stroke="none" />
      <polyline points={points} fill="none" stroke={stroke} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

/** One core out of 100%. The exact numbers are in the widget title's tooltip and in each bar's name. */
function CoreBar({ index, percent }: { index: number; percent: number }) {
  const safe = Math.max(0, Math.min(100, percent))
  return (
    <div
      role="meter"
      aria-label={`Core ${index + 1}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(safe)}
      aria-valuetext={formatPercent(percent)}
      className="flex flex-1 flex-col justify-end border border-border bg-background"
    >
      <div className="bg-accent" style={{ height: `${safe}%` }} />
    </div>
  )
}

function ProcessGraphList({
  processes,
}: {
  processes: NonNullable<LocalHestiaSystemMetrics>['topProcesses']
}) {
  const visible = processes.slice(0, 6)
  const maxCpu = Math.max(1, ...visible.map((processInfo) => processInfo.cpuPercent))
  return (
    <ol className="space-y-1">
      {visible.map((processInfo) => {
        const percent = Math.max(2, (processInfo.cpuPercent / maxCpu) * 100)
        const color = processInfo.cpuPercent >= 90
          ? 'var(--arcrelay-danger)'
          : processInfo.cpuPercent >= 50
            ? 'var(--arcrelay-warning)'
            : 'var(--arcrelay-success)'
        return (
          <li key={`${processInfo.pid}-${processInfo.command}`} className="text-[10px]">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate font-semibold text-text">{processInfo.command}</span>
              <span className="shrink-0 text-text-muted">{formatPercent(processInfo.cpuPercent)}</span>
            </div>
            <div className="mt-1 h-2 bg-[#0b0f14]">
              <div className="h-full" style={{ width: `${percent}%`, background: color }} />
            </div>
          </li>
        )
      })}
    </ol>
  )
}

function MetricLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border border-border bg-[#0b0f14] px-2 py-0.5">
      <p className="truncate text-[11px] font-semibold text-text">{label}</p>
      <span className="shrink-0 text-[10px] text-text-muted">{value}</span>
    </div>
  )
}

function buildSensorReadings(metrics: LocalHestiaSystemMetrics | null): HestiaSensorReading[] {
  const sensors = metrics?.sensors
  if (!sensors) return []
  return [
    ...sensors.temperatures.map((sensor) => ({
      id: `temperature:${sensor.name}`,
      label: formatSensorLabel(sensor.name),
      value: `${Math.round(sensor.valueCelsius)}C`,
      type: 'temperature' as const,
      numericValue: sensor.valueCelsius,
      max: 110,
      suffix: 'C',
    })),
    ...sensors.fans.map((fan) => ({
      id: `fan:${fan.name}`,
      label: formatSensorLabel(fan.name),
      value: `${Math.round(fan.rpm)} rpm`,
      type: 'fan' as const,
    })),
    ...sensors.power.map((power) => ({
      id: `power:${power.name}`,
      label: formatSensorLabel(power.name),
      value: `${power.watts.toFixed(1)} W`,
      type: 'power' as const,
    })),
    ...sensors.current.map((current) => ({
      id: `current:${current.name}`,
      label: formatSensorLabel(current.name),
      value: `${current.amps.toFixed(2)} A`,
      type: 'current' as const,
    })),
    ...sensors.voltage.map((voltage) => ({
      id: `voltage:${voltage.name}`,
      label: formatSensorLabel(voltage.name),
      value: `${voltage.volts.toFixed(2)} V`,
      type: 'voltage' as const,
    })),
    ...sensors.battery.map((battery) => ({
      id: `battery:${battery.name}`,
      label: formatSensorLabel(battery.name),
      value: battery.value,
      type: 'battery' as const,
    })),
  ]
}

function formatSensorLabel(label: string): string {
  return label
    .replace(/\bCPU Efficiency Core\b/gi, 'E. Core')
    .replace(/\bCPU Performance Core\b/gi, 'CPU P. Core')
}

function formatPercent(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'waiting'
  return `${Math.round(value)}%`
}

function formatBytes(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'unknown'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let amount = value
  let unitIndex = 0
  while (amount >= 1024 && unitIndex < units.length - 1) {
    amount /= 1024
    unitIndex += 1
  }
  return `${amount >= 10 || unitIndex === 0 ? amount.toFixed(0) : amount.toFixed(1)} ${units[unitIndex]}`
}

function formatDuration(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  if (days > 0) return `${days}d ${hours}h`
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function readingStatusOf(ageMs: number | null, old: boolean, error: string | null): { state: StatusState; label: string; text: string } {
  if (ageMs !== null) return old ? { state: 'warning', label: 'Old reading', text: formatAge(ageMs) } : { state: 'working', label: 'Current reading', text: formatAge(ageMs) }
  return error ? { state: 'failed', label: 'No reading', text: 'No reading' } : { state: 'busy', label: 'Waiting for the first reading', text: 'Waiting' }
}

function formatAge(ms: number): string {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s old`
  const minutes = Math.round(seconds / 60)
  return minutes < 60 ? `${minutes} min old` : `${Math.round(minutes / 60)} h old`
}

function formatChartTime(value: number): string {
  return new Date(value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })
}
