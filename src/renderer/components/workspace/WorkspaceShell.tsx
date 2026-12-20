import StatusMark from '../visual/StatusMark'
import { useEffect, useRef } from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { COLUMNS } from '../../workspace/gridGeometry'
import { useGridGesture } from '../../hooks/useGridGesture'
import { confirmResetWorkspace } from '../../workspace/confirmReset'
import GridModule from './GridModule'
import LayoutRecovery from './LayoutRecovery'

interface WorkspaceShellProps {
  onOpenHistory: () => void
  onOpenMemory: () => void
  onOpenLog: () => void
  onOpenSettings: () => void
}

/** Rows that fill the visible height; pages longer than that scroll. */
const VISIBLE_ROWS = 32
const MIN_ROW_PX = 20

const NOTICE_ORDER = { error: 0, warning: 1, info: 2 }
const SHOWN_NOTICES = 3

export function WorkspaceNotices() {
  const notices = useWorkspaceStore((s) => s.notices)
  const clearNotices = useWorkspaceStore((s) => s.clearNotices)
  // Newest first, then worst first, so an error is never pushed out by "Created page".
  const ordered = [...notices].reverse().sort((a, b) => NOTICE_ORDER[a.level] - NOTICE_ORDER[b.level])
  const hidden = ordered.length - SHOWN_NOTICES
  return (
    <div className={notices.length === 0 ? '' : 'flex flex-wrap items-start justify-between gap-3 border-b border-border bg-[#12171d] px-4 py-2'}>
      {/* Always in the page and holding only the notices: a screen reader announces what is added to it. */}
      <div role="status" className="min-w-0 space-y-1 text-xs text-text-muted">
        {ordered.slice(0, SHOWN_NOTICES).map(({ level, text }) => (
          <p key={text} className="flex items-center gap-2">
            {level !== 'info' && <StatusMark state={level === 'error' ? 'failed' : 'warning'} label={level === 'error' ? 'Error' : 'Warning'} />}
            {text}
          </p>
        ))}
        {hidden > 0 && <p>{hidden} more</p>}
      </div>
      {notices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <button onClick={clearNotices} className="arcos-action rounded px-2.5 py-1.5 text-xs">Clear</button>
          {ordered[0].level === 'error' && (
            <button onClick={confirmResetWorkspace} className="arcos-action rounded px-2.5 py-1.5 text-xs">Reset workspace</button>
          )}
        </div>
      )}
    </div>
  )
}

export default function WorkspaceShell(props: WorkspaceShellProps) {
  const modules = useWorkspaceStore((s) => s.layout.modules)
  const unreadable = useWorkspaceStore((s) => s.unreadable !== null)
  const gridRef = useRef<HTMLDivElement>(null)
  const wasUnreadable = useRef(unreadable)
  // The recovery buttons go away once a choice is made; keep keyboard focus in the workspace.
  useEffect(() => {
    if (wasUnreadable.current && !unreadable) gridRef.current?.focus()
    wasUnreadable.current = unreadable
  }, [unreadable])
  const { preview, start } = useGridGesture()
  const docked = modules.filter((entry) => !entry.detached)
  // While dragging, others are drawn where the preview pushes them; the dragged one stays in its start cells and follows the pointer.
  const placed = new Map(preview?.modules.filter((box) => box.id !== preview.id).map((box) => [box.id, box]))
  const landing = preview?.modules.find((box) => box.id === preview.id)
  const bottom = Math.max(...(preview?.modules ?? docked).map((module) => module.y + module.h))
  // A drag gets a screen of room below the last module, so it can scroll on down.
  const rows = Math.max(VISIBLE_ROWS, bottom + (preview ? VISIBLE_ROWS : 0))

  return (
    <div className="arcos-shell flex flex-1 flex-col overflow-hidden">
      <WorkspaceNotices />

      {/* A size container, so rows can be a share of the visible height. */}
      {unreadable ? <LayoutRecovery /> : (
        <div ref={gridRef} tabIndex={-1} aria-label="Workspace grid" className="min-h-0 flex-1 overflow-auto p-0 outline-none" style={{ containerType: 'size' }}>
          <div
            data-arcos-grid-shell="true"
            className="relative grid gap-px bg-[#12161b]"
            style={{
              gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, max(${MIN_ROW_PX}px, calc((100cqh - ${VISIBLE_ROWS - 1}px) / ${VISIBLE_ROWS})))`,
            }}
          >
            {docked.map((module) => {
              const { x, y, w, h } = placed.get(module.id) ?? module
              return <GridModule key={module.id} moduleId={module.id} panelId={module.panelId} x={x} y={y} w={w} h={h} onDragStart={start} {...props} />
            })}
            {landing && (
              <div
                data-grid-outline
                aria-hidden
                className="pointer-events-none z-10 rounded-md border-2 border-dashed border-accent bg-accent/10"
                style={{ gridColumn: `${landing.x + 1} / span ${landing.w}`, gridRow: `${landing.y + 1} / span ${landing.h}` }}
              />
            )}
          </div>
        </div>
      )}
    </div>
  )
}
