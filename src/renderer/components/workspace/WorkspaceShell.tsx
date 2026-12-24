import StatusMark from '../visual/StatusMark'
import Tooltip from '../visual/Tooltip'
import { MouseEvent, useEffect, useRef, useState } from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { COLUMNS } from '../../workspace/gridGeometry'
import { useGridGesture } from '../../hooks/useGridGesture'
import { confirmResetWorkspace } from '../../workspace/confirmReset'
import AddModuleMenu from './AddModuleMenu'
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
          <button onClick={clearNotices} className="arcrelay-action rounded px-2.5 py-1.5 text-xs">Clear</button>
          {ordered[0].level === 'error' && (
            <button onClick={confirmResetWorkspace} className="arcrelay-action rounded px-2.5 py-1.5 text-xs">Reset workspace</button>
          )}
        </div>
      )}
    </div>
  )
}

/** Focus somewhere a keyboard user can act from: the first module's move button, or the top bar's Add on an empty page. */
const focusWorkspace = () =>
  (document.querySelector<HTMLElement>('[data-grid-module] [data-move]') ?? document.querySelector<HTMLElement>('[data-workspace-add]'))?.focus()

export default function WorkspaceShell(props: WorkspaceShellProps) {
  const modules = useWorkspaceStore((s) => s.layout.modules)
  const unreadable = useWorkspaceStore((s) => s.unreadable !== null)
  const wasUnreadable = useRef(unreadable)
  // The recovery buttons go away once a choice is made; keep keyboard focus in the workspace.
  useEffect(() => {
    if (wasUnreadable.current && !unreadable) focusWorkspace()
    wasUnreadable.current = unreadable
  }, [unreadable])
  const { preview, start, arranging, arrangeKey } = useGridGesture()
  const showPanel = useWorkspaceStore((s) => s.showPanel)
  /** The empty cell under the pointer, which shows "+". */
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null)
  /** The cell whose Add list is open. */
  const [adding, setAdding] = useState<{ x: number; y: number } | null>(null)
  const docked = modules.filter((entry) => !entry.detached)
  const activePageId = useWorkspaceStore((s) => s.activePageId)
  // Undo, Tidy or a page switch can cover the "+" cell or move the open list to another page, so both start over.
  const placesKey = `${activePageId}|${docked.map(({ id, x, y, w, h }) => `${id}:${x},${y},${w},${h}`).join(';')}`
  const [shownFor, setShownFor] = useState(placesKey)
  if (shownFor !== placesKey) {
    setShownFor(placesKey)
    setHover(null)
    setAdding(null)
  }
  // While dragging, others are drawn where the preview pushes them; the dragged one stays in its start cells and follows the pointer.
  const placed = new Map(preview?.modules.filter((box) => box.id !== preview.id).map((box) => [box.id, box]))
  const landing = preview?.modules.find((box) => box.id === preview.id)
  const bottom = Math.max(...(preview?.modules ?? docked).map((module) => module.y + module.h))
  // A drag gets a screen of room below the last module, so it can scroll on down.
  const rows = Math.max(VISIBLE_ROWS, bottom + (preview ? VISIBLE_ROWS : 0))

  const trackEmptyCell = (event: MouseEvent<HTMLDivElement>) => {
    const grid = event.currentTarget.getBoundingClientRect()
    const x = Math.floor((event.clientX - grid.left) * COLUMNS / grid.width)
    const y = Math.floor((event.clientY - grid.top) * rows / grid.height)
    const empty = x >= 0 && x < COLUMNS && y >= 0 && !docked.some((m) => x >= m.x && x < m.x + m.w && y >= m.y && y < m.y + m.h)
    // Only a new cell re-renders the grid, so moving the pointer stays cheap.
    setHover((cell) => {
      if (!empty) return null
      return cell?.x === x && cell.y === y ? cell : { x, y }
    })
  }
  const closeAdding = () => {
    setAdding(null)
    focusWorkspace()
  }

  return (
    <div className="arcrelay-shell flex flex-1 flex-col overflow-hidden">
      <WorkspaceNotices />

      {/* A size container, so rows can be a share of the visible height. */}
      {unreadable ? <LayoutRecovery /> : (
        <main aria-label="Workspace grid" className="min-h-0 flex-1 overflow-auto p-0" style={{ containerType: 'size' }}>
          <div
            data-arcrelay-grid-shell="true"
            className="relative grid gap-px bg-[#12161b]"
            onMouseMove={preview ? undefined : trackEmptyCell}
            onMouseLeave={() => setHover(null)}
            style={{
              gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, max(${MIN_ROW_PX}px, calc((100cqh - ${VISIBLE_ROWS - 1}px) / ${VISIBLE_ROWS})))`,
            }}
          >
            {docked.map((module) => {
              const { x, y, w, h } = placed.get(module.id) ?? module
              return <GridModule key={module.id} moduleId={module.id} panelId={module.panelId} x={x} y={y} w={w} h={h} onDragStart={start} arranging={arranging === module.id} onArrangeKey={arrangeKey} {...props} />
            })}
            {hover && !adding && !preview && (
              <Tooltip text="Add a module here">
                <button
                  type="button"
                  aria-label="Add a module here"
                  onClick={() => setAdding(hover)}
                  className="arcrelay-action flex items-center justify-center rounded-md text-sm leading-none"
                  style={{ gridColumn: `${hover.x + 1} / span 1`, gridRow: `${hover.y + 1} / span 1` }}
                >
                  +
                </button>
              </Tooltip>
            )}
            {adding && (
              <div
                className="relative"
                style={{ gridColumn: `${adding.x + 1} / span 1`, gridRow: `${adding.y + 1} / span 1` }}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return
                  event.stopPropagation()
                  closeAdding()
                }}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setAdding(null)
                }}
              >
                {/* Opens away from the nearer side, so it stays inside the grid. */}
                <div className={`absolute top-0 z-50 max-h-80 w-[280px] overflow-y-auto rounded-xl border border-border bg-[#0f1318] p-2 shadow-xl ${adding.x < COLUMNS / 2 ? 'left-0' : 'right-0'}`}>
                  <AddModuleMenu
                    onPick={(panelId) => {
                      // The new module takes focus, so focus does not go back to the grid.
                      setAdding(null)
                      showPanel(panelId, adding)
                    }}
                  />
                </div>
              </div>
            )}
            {landing && (
              <div
                data-grid-outline
                aria-hidden
                className="pointer-events-none z-10 rounded-md border-2 border-dashed border-accent bg-accent/10"
                style={{ gridColumn: `${landing.x + 1} / span ${landing.w}`, gridRow: `${landing.y + 1} / span ${landing.h}` }}
              />
            )}
          </div>
        </main>
      )}
    </div>
  )
}
