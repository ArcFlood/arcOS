import StatusMark from '../visual/StatusMark'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { placementBlocker, useWorkspaceStore } from '../../stores/workspaceStore'
import { useConversationStore } from '../../stores/conversationStore'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import { confirmResetWorkspace } from '../../workspace/confirmReset'
import { WorkspacePanelId } from '../../workspace/types'
import PanelErrorBoundary from './PanelErrorBoundary'
import WorkspacePanelContent from './WorkspacePanelContent'
import { archiveConversationToMemory } from '../../utils/exportConversation'
import { useMessageQueueStore } from '../../stores/messageQueueStore'

const DETACH_ICON_URL = new URL('../../../../detach_icon.png', import.meta.url).href

interface WorkspaceShellProps {
  onOpenHistory: () => void
  onOpenMemory: () => void
  onOpenLog: () => void
  onOpenSettings: () => void
}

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
  const layout = useWorkspaceStore((s) => s.layout)
  const beginPlacement = useWorkspaceStore((s) => s.beginPlacement)
  const pendingPlacement = useWorkspaceStore((s) => s.pendingPlacement)
  const cancelPlacement = useWorkspaceStore((s) => s.cancelPlacement)
  const addPanelAtPending = useWorkspaceStore((s) => s.addPanelAtPending)

  const occupiedCells = useMemo(() => {
    const cells = new Set<string>()
    for (const module of layout.modules.filter((entry) => !entry.detached)) {
      for (let row = module.row; row < module.row + module.height; row += 1) {
        for (let column = module.column; column < module.column + module.width; column += 1) {
          cells.add(`${column}:${row}`)
        }
      }
    }
    return cells
  }, [layout.modules])

  // The picker covers its own button, so closing it must hand focus back.
  const closePicker = (cell: Element | null) => {
    cancelPlacement()
    cell?.querySelector('button')?.focus()
  }

  return (
    <div className="arcos-shell flex-1 overflow-hidden">
      <WorkspaceNotices />

      <div className="h-full overflow-auto p-0">
        <div
          data-arcos-grid-shell="true"
          className="grid h-full min-h-[640px] gap-px bg-[rgba(70,81,94,0.58)]"
          style={{
            gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
            gridTemplateRows: `repeat(${layout.rows}, minmax(160px, 1fr))`,
          }}
        >
          {Array.from({ length: layout.rows * layout.columns }, (_, index) => {
            const column = (index % layout.columns) + 1
            const row = Math.floor(index / layout.columns) + 1
            const cellKey = `${column}:${row}`
            if (occupiedCells.has(cellKey)) return null

            const isPickerOpen = pendingPlacement?.column === column && pendingPlacement?.row === row
            return (
              <div
                key={cellKey}
                data-grid-cell
                className="relative bg-[#12161b]"
                style={{ gridColumn: `${column} / span 1`, gridRow: `${row} / span 1` }}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape' || !isPickerOpen) return
                  event.stopPropagation()
                  closePicker(event.currentTarget)
                }}
              >
                <button
                  onClick={() => isPickerOpen ? cancelPlacement() : beginPlacement(column, row)}
                  className="flex h-full w-full items-center justify-center text-xs text-text-muted transition-colors hover:bg-[#151a21] hover:text-text focus-visible:-outline-offset-2"
                  aria-expanded={isPickerOpen}
                >
                  + Add module
                </button>

                {isPickerOpen && (
                  <div
                    className="absolute left-0 z-20 w-full overflow-auto border border-border bg-[#0f1318] p-2 shadow-xl"
                    style={{
                      height: 'calc(200% + 1px)',
                      top: row < layout.rows ? 0 : 'auto',
                      bottom: row < layout.rows ? 'auto' : 0,
                    }}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <p className="arcos-kicker">Add Module</p>
                      <button autoFocus onClick={(event) => closePicker(event.currentTarget.closest('[data-grid-cell]'))} className="arcos-action rounded px-2 py-1 text-[10px] uppercase tracking-wider">
                        Close
                      </button>
                    </div>
                    <div className="space-y-2">
                      {WORKSPACE_PANELS.map((panel) => {
                        const blocker = placementBlocker(layout, panel.id, column, row)
                        return (
                          <button
                            key={panel.id}
                            onClick={() => {
                              addPanelAtPending(panel.id)
                              // A new terminal focuses its own message box.
                              if (panel.id === 'chat') return
                              requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-panel-id="${panel.id}"]`)?.focus())
                            }}
                            disabled={blocker !== null}
                            className="w-full border border-border bg-[#12161b] px-2 py-2 text-left transition-colors enabled:hover:border-[#8fa1b3]/30 enabled:hover:bg-[#171c22] disabled:cursor-not-allowed"
                          >
                            <p className={`text-sm font-medium ${blocker ? 'text-text-muted' : 'text-text'}`}>{panel.title}</p>
                            <p className="mt-1 text-xs leading-5 text-text-muted">{blocker ?? panel.description}</p>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                )}
              </div>
            )
          })}

          {layout.modules.filter((entry) => !entry.detached).map((module) => (
            <GridModule key={module.id} moduleId={module.id} panelId={module.panelId} {...props} />
          ))}
        </div>
      </div>
    </div>
  )
}

function GridModule({
  moduleId,
  panelId,
  onOpenHistory,
  onOpenMemory,
  onOpenLog,
  onOpenSettings,
}: WorkspaceShellProps & { moduleId: string; panelId: WorkspacePanelId }) {
  const [closePromptOpen, setClosePromptOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState<string | null>(null)
  const module = useWorkspaceStore((s) => s.layout.modules.find((entry) => entry.id === moduleId))
  const removeModule = useWorkspaceStore((s) => s.removeModule)
  const moveModule = useWorkspaceStore((s) => s.moveModule)
  const resizeModule = useWorkspaceStore((s) => s.resizeModule)
  const detachPanel = useWorkspaceStore((s) => s.detachPanel)
  const recordPanelFailure = useWorkspaceStore((s) => s.recordPanelFailure)
  const activeConversationId = useConversationStore((s) => s.activeConversationId)
  const setActiveConversation = useConversationStore((s) => s.setActiveConversation)
  const conversations = useConversationStore((s) => s.conversations)
  const closeConversation = useConversationStore((s) => s.closeConversation)
  const deleteConversation = useConversationStore((s) => s.deleteConversation)
  const activeQueuedMessage = useMessageQueueStore((s) => s.active)
  const queuedMessages = useMessageQueueStore((s) => s.queued)
  const removeQueuedMessagesForConversation = useMessageQueueStore((s) => s.removeForConversation)
  const removeQueuedMessagesForModule = useMessageQueueStore((s) => s.removeForModule)
  const frameRef = useRef<HTMLElement | null>(null)
  const closeMenuRef = useRef<HTMLDivElement | null>(null)
  const closeMenuItemsRef = useRef<Array<HTMLButtonElement | null>>([])
  const panel = WORKSPACE_PANELS.find((entry) => entry.id === panelId)
  const isTerminal = panelId === 'chat'
  const selectedSession = conversations.find((entry) => entry.id === module?.conversationId) ?? null
  const isActiveTerminal = Boolean(isTerminal && module?.conversationId && activeConversationId === module.conversationId)
  const terminalBusyStatuses = ['queued', 'spawning', 'ready', 'sending', 'streaming', 'running']
  const terminalHasQueueWork = Boolean(
    isTerminal &&
    module &&
    (
      (activeQueuedMessage?.moduleId && activeQueuedMessage.moduleId === module.id) ||
      (module.conversationId && activeQueuedMessage?.conversationId === module.conversationId) ||
      queuedMessages.some((message) => message.moduleId === module.id || message.conversationId === module.conversationId)
    )
  )
  const terminalIsGenerating = Boolean(
    isTerminal &&
    selectedSession?.status &&
    terminalBusyStatuses.includes(selectedSession.status)
  )
  const terminalCloseLocked = terminalHasQueueWork || terminalIsGenerating || closing
  const terminalTitle = isTerminal
    ? (module?.title?.trim().replace(/^Terminal:\s*/i, 'Terminal ') || 'Terminal')
    : (panel?.title ?? panelId)
  const handleTerminalClose = useCallback(async (action: 'save' | 'archive' | 'discard') => {
    if (!module || !selectedSession) {
      if (module) removeModule(module.id)
      setClosePromptOpen(false)
      return
    }
    setClosing(true)
    setCloseError(null)
    let closeSucceeded = false
    try {
      if (action === 'archive') {
        const result = await archiveConversationToMemory(selectedSession)
        if (!result.success) {
          throw new Error(result.error ?? 'Archive failed')
        }
        // The archive is saved, so a refused delete still closes the terminal and keeps the chat in history.
        const deleted = await deleteConversation(selectedSession.id)
        if (!deleted.success) closeConversation(selectedSession.id)
        removeQueuedMessagesForConversation(selectedSession.id)
        if (module.id) removeQueuedMessagesForModule(module.id)
      } else if (action === 'discard') {
        const deleted = await deleteConversation(selectedSession.id)
        if (!deleted.success) throw new Error(deleted.error ?? 'Delete failed')
        removeQueuedMessagesForConversation(selectedSession.id)
        if (module.id) removeQueuedMessagesForModule(module.id)
      } else {
        removeQueuedMessagesForConversation(selectedSession.id)
        if (module.id) removeQueuedMessagesForModule(module.id)
        closeConversation(selectedSession.id)
      }
      removeModule(module.id)
      closeSucceeded = true
    } catch (error) {
      setCloseError(error instanceof Error ? error.message : String(error))
    } finally {
      setClosing(false)
      if (closeSucceeded) setClosePromptOpen(false)
    }
  }, [module, selectedSession, removeModule, deleteConversation, closeConversation, removeQueuedMessagesForConversation, removeQueuedMessagesForModule])

  useEffect(() => {
    if (!closePromptOpen) return
    const handlePointerDown = (event: MouseEvent) => {
      if (closeMenuRef.current && !closeMenuRef.current.contains(event.target as Node)) {
        setClosePromptOpen(false)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    return () => window.removeEventListener('mousedown', handlePointerDown)
  }, [closePromptOpen])

  useEffect(() => {
    if (!closePromptOpen) return
    window.setTimeout(() => closeMenuItemsRef.current[0]?.focus(), 0)
  }, [closePromptOpen])

  useEffect(() => {
    if (!closePromptOpen || !isTerminal) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        const currentIndex = closeMenuItemsRef.current.findIndex((entry) => entry === document.activeElement)
        const next = Math.min(currentIndex + 1, 2)
        closeMenuItemsRef.current[next]?.focus()
        return
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault()
        const currentIndex = closeMenuItemsRef.current.findIndex((entry) => entry === document.activeElement)
        const next = Math.max(currentIndex - 1, 0)
        closeMenuItemsRef.current[next]?.focus()
        return
      }
      const meta = event.metaKey || event.ctrlKey
      if (!meta) return
      if (event.key.toLowerCase() === 's') {
        event.preventDefault()
        void handleTerminalClose('save')
        return
      }
      if (event.key === 'Enter') {
        event.preventDefault()
        void handleTerminalClose('archive')
        return
      }
      if (event.key === 'Backspace' || event.key === 'Delete') {
        event.preventDefault()
        void handleTerminalClose('discard')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closePromptOpen, isTerminal, handleTerminalClose])

  if (!module) return null

  if (!panel) return null

  return (
    <section
      ref={frameRef}
      data-panel-id={panelId}
      tabIndex={-1}
      className={`arcos-panel group relative flex min-h-0 flex-col outline-none overflow-hidden transition-all duration-150 ease-out ${isTerminal ? 'ring-1 ring-inset' : ''} ${
        isTerminal
          ? isActiveTerminal
            ? 'ring-accent/80 shadow-[inset_0_0_0_1px_rgba(143,161,179,0.32)]'
            : 'ring-border/80'
          : ''
      }`}
      style={{
        gridColumn: `${module.column} / span ${module.width}`,
        gridRow: `${module.row} / span ${module.height}`,
      }}
      onMouseDown={() => {
        if (isTerminal && module.conversationId) {
          setActiveConversation(module.conversationId)
        }
      }}
    >
      <header
        className="titlebar-no-drag arcos-panel-head flex cursor-move items-center justify-between border-b px-2 py-1.5"
        onMouseDown={(event) => startMove(event, module, frameRef.current, moveModule)}
      >
        <div className="min-w-0">
          <h2 className={`truncate text-sm font-semibold ${isTerminal && !isActiveTerminal ? 'text-text-muted' : 'text-text'}`}>{terminalTitle}</h2>
        </div>
        <div className="ml-3 flex items-center gap-1">
          <button
            onClick={() => detachPanel(module.id)}
            className="arcos-action rounded px-1.5 py-1 text-[10px] uppercase tracking-wider"
            title="Detach module"
          >
            <img src={DETACH_ICON_URL} alt="" className="h-3.5 w-3.5 rounded-[2px] object-contain" />
          </button>
          <div className="relative" ref={closeMenuRef}>
            <button
              onClick={() => {
                setCloseError(null)
                if (isTerminal) {
                  if (terminalCloseLocked) {
                    setCloseError('Terminal is generating. Wait for the response to finish before closing it.')
                    setClosePromptOpen(true)
                    return
                  }
                  if (!selectedSession || selectedSession.messages.length === 0) {
                    if (selectedSession) {
                      const id = selectedSession.id
                      removeQueuedMessagesForConversation(id)
                      // A refused delete keeps the empty chat in history but must not reopen it.
                      void deleteConversation(id).then(
                        (result) => { if (!result.success) closeConversation(id) },
                        () => closeConversation(id),
                      )
                    }
                    if (module.id) removeQueuedMessagesForModule(module.id)
                    removeModule(module.id)
                    return
                  }
                  setClosePromptOpen((current) => !current)
                } else {
                  removeModule(module.id)
                }
              }}
              className="arcos-action rounded px-1.5 py-1 text-[10px] uppercase tracking-wider"
              title={isTerminal ? 'Close terminal' : 'Remove module'}
              aria-label={isTerminal ? 'Close terminal' : 'Remove module'}
            >
              ×
            </button>
            {isTerminal && closePromptOpen && (
              <div data-keyboard-menu="true" className="absolute right-0 top-full z-20 mt-1 w-44 rounded-md border border-border bg-[#10151b] p-1 shadow-xl">
                {!terminalCloseLocked && (
                  <>
                    <ActionMenuButton
                      ref={(element) => { closeMenuItemsRef.current[0] = element }}
                      label="Save"
                      detail="Keep this Terminal for later."
                      shortcut="⌘S"
                      disabled={closing}
                      onClick={() => void handleTerminalClose('save')}
                    />
                    <ActionMenuButton
                      ref={(element) => { closeMenuItemsRef.current[1] = element }}
                      label="Archive"
                      detail="Commit to memory and sessions."
                      shortcut="⌘↩"
                      disabled={closing}
                      onClick={() => void handleTerminalClose('archive')}
                    />
                    <ActionMenuButton
                      ref={(element) => { closeMenuItemsRef.current[2] = element }}
                      label="Don't Save"
                      detail="Delete this Terminal."
                      shortcut="⌘⌫"
                      disabled={closing}
                      onClick={() => void handleTerminalClose('discard')}
                    />
                  </>
                )}
                {closeError && (
                  <div className="mt-1 rounded border border-danger/30 bg-danger/10 px-2 py-1.5 text-[11px] leading-4 text-danger">
                    {closeError}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-auto">
        <PanelErrorBoundary
          panelId={panel.id}
          onError={recordPanelFailure}
          onRecoverWorkspace={confirmResetWorkspace}
        >
          <WorkspacePanelContent
            moduleId={module.id}
            panelId={panel.id}
            onOpenHistory={onOpenHistory}
            onOpenMemory={onOpenMemory}
            onOpenLog={onOpenLog}
            onOpenSettings={onOpenSettings}
          />
        </PanelErrorBoundary>
      </div>
      <ResizeHandle
        orientation="left"
        onResizeStart={(event) => startResize(event, 'left', module, frameRef.current, resizeModule)}
      />
      <ResizeHandle
        orientation="right"
        onResizeStart={(event) => startResize(event, 'right', module, frameRef.current, resizeModule)}
      />
      <ResizeHandle
        orientation="top"
        onResizeStart={(event) => startResize(event, 'top', module, frameRef.current, resizeModule)}
      />
      <ResizeHandle
        orientation="bottom"
        onResizeStart={(event) => startResize(event, 'bottom', module, frameRef.current, resizeModule)}
      />
      <ResizeHandle
        orientation="top_left"
        onResizeStart={(event) => startResize(event, 'top_left', module, frameRef.current, resizeModule)}
      />
      <ResizeHandle
        orientation="corner"
        onResizeStart={(event) => startResize(event, 'corner', module, frameRef.current, resizeModule)}
      />
    </section>
  )
}

interface ActionMenuButtonProps {
  label: string
  detail: string
  shortcut?: string
  disabled: boolean
  onClick: () => void
}

const ActionMenuButton = React.forwardRef<HTMLButtonElement, ActionMenuButtonProps>(({
  label,
  detail,
  shortcut,
  disabled,
  onClick,
}, ref) => {
  return (
    <button
      ref={ref}
      onClick={onClick}
      disabled={disabled}
      className="block w-full rounded px-2 py-2 text-left transition-colors hover:bg-[#18202a] disabled:opacity-50"
    >
      <span className="flex items-center justify-between gap-3 text-xs font-medium text-text">
        <span>{label}</span>
        {shortcut && <span className="text-[10px] text-text-muted">{shortcut}</span>}
      </span>
      <span className="mt-0.5 block text-[11px] text-text-muted">{detail}</span>
    </button>
  )
})
ActionMenuButton.displayName = 'ActionMenuButton'

function ResizeHandle({
  orientation,
  onResizeStart,
}: {
  orientation: 'left' | 'right' | 'top' | 'bottom' | 'top_left' | 'corner'
  onResizeStart: (event: React.MouseEvent<HTMLDivElement>) => void
}) {
  const shared = 'absolute titlebar-no-drag z-10 bg-[#93a5b8]/22 opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[#93a5b8]/45'

  if (orientation === 'left') {
    return (
      <div
        onMouseDown={onResizeStart}
        className={`${shared} inset-y-0 left-0 w-2 cursor-ew-resize`}
        title="Resize width"
      />
    )
  }

  if (orientation === 'right') {
    return (
      <div
        onMouseDown={onResizeStart}
        className={`${shared} inset-y-0 right-0 w-2 cursor-ew-resize`}
        title="Resize width"
      />
    )
  }

  if (orientation === 'top') {
    return (
      <div
        onMouseDown={onResizeStart}
        className={`${shared} inset-x-0 top-0 h-2 cursor-ns-resize`}
        title="Resize height"
      />
    )
  }

  if (orientation === 'bottom') {
    return (
      <div
        onMouseDown={onResizeStart}
        className={`${shared} inset-x-0 bottom-0 h-2 cursor-ns-resize`}
        title="Resize height"
      />
    )
  }

  if (orientation === 'top_left') {
    return (
      <div
        onMouseDown={onResizeStart}
        className={`${shared} left-0 top-0 h-4 w-4 cursor-nwse-resize`}
        title="Resize module"
      />
    )
  }

  return (
    <div
      onMouseDown={onResizeStart}
      className={`${shared} bottom-0 right-0 h-4 w-4 cursor-nwse-resize`}
      title="Resize module"
    />
  )
}

function startResize(
  event: React.MouseEvent<HTMLDivElement>,
  orientation: 'left' | 'right' | 'top' | 'bottom' | 'top_left' | 'corner',
  module: { id: string; column: number; row: number; width: number; height: number },
  frame: HTMLElement | null,
  resizeModule: (moduleId: string, column: number, row: number, width: number, height: number) => void
) {
  event.preventDefault()
  event.stopPropagation()
  if (!frame) return

  const gridShell = frame.parentElement
  if (!gridShell || gridShell.getAttribute('data-arcos-grid-shell') !== 'true') return

  const gridStyles = window.getComputedStyle(gridShell)
  const columnGap = parseFloat(gridStyles.columnGap || gridStyles.gap || '0')
  const rowGap = parseFloat(gridStyles.rowGap || gridStyles.gap || '0')
  const columns = gridStyles.gridTemplateColumns.split(' ').length
  const rows = gridStyles.gridTemplateRows.split(' ').length
  const rect = gridShell.getBoundingClientRect()
  const cellWidth = (rect.width - columnGap * Math.max(columns - 1, 0)) / columns
  const cellHeight = (rect.height - rowGap * Math.max(rows - 1, 0)) / rows
  const originLeft = rect.left + (module.column - 1) * (cellWidth + columnGap)
  const originTop = rect.top + (module.row - 1) * (cellHeight + rowGap)
  const farRight = originLeft + module.width * cellWidth + (module.width - 1) * columnGap
  const farBottom = originTop + module.height * cellHeight + (module.height - 1) * rowGap

  const onMove = (moveEvent: MouseEvent) => {
    let nextColumn = module.column
    let nextRow = module.row
    let nextWidth = module.width
    let nextHeight = module.height

    if (orientation === 'right' || orientation === 'corner') {
      nextWidth = Math.max(1, Math.round((moveEvent.clientX - originLeft + columnGap) / (cellWidth + columnGap)))
    }

    if (orientation === 'bottom' || orientation === 'corner') {
      nextHeight = Math.max(1, Math.round((moveEvent.clientY - originTop + rowGap) / (cellHeight + rowGap)))
    }

    if (orientation === 'left' || orientation === 'top_left') {
      const newLeftSpan = Math.round((farRight - moveEvent.clientX + columnGap) / (cellWidth + columnGap))
      nextWidth = Math.max(1, newLeftSpan)
      nextColumn = module.column + module.width - nextWidth
    }

    if (orientation === 'top' || orientation === 'top_left') {
      const newTopSpan = Math.round((farBottom - moveEvent.clientY + rowGap) / (cellHeight + rowGap))
      nextHeight = Math.max(1, newTopSpan)
      nextRow = module.row + module.height - nextHeight
    }

    window.requestAnimationFrame(() => {
      resizeModule(module.id, nextColumn, nextRow, nextWidth, nextHeight)
    })
  }

  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function startMove(
  event: React.MouseEvent<HTMLElement>,
  module: { id: string; column: number; row: number; width: number; height: number },
  frame: HTMLElement | null,
  moveModule: (moduleId: string, column: number, row: number) => void
) {
  const target = event.target as HTMLElement
  if (target.closest('button')) return
  event.preventDefault()
  event.stopPropagation()
  if (!frame) return

  const gridShell = frame.parentElement
  if (!gridShell || gridShell.getAttribute('data-arcos-grid-shell') !== 'true') return

  const gridStyles = window.getComputedStyle(gridShell)
  const columnGap = parseFloat(gridStyles.columnGap || gridStyles.gap || '0')
  const rowGap = parseFloat(gridStyles.rowGap || gridStyles.gap || '0')
  const columns = gridStyles.gridTemplateColumns.split(' ').length
  const rows = gridStyles.gridTemplateRows.split(' ').length
  const rect = gridShell.getBoundingClientRect()
  const cellWidth = (rect.width - columnGap * Math.max(columns - 1, 0)) / columns
  const cellHeight = (rect.height - rowGap * Math.max(rows - 1, 0)) / rows
  const startX = event.clientX
  const startY = event.clientY
  const startColumn = module.column
  const startRow = module.row

  const onMove = (moveEvent: MouseEvent) => {
    const liveModule = useWorkspaceStore.getState().layout.modules.find((entry) => entry.id === module.id) ?? module
    const deltaColumns = Math.trunc(((moveEvent.clientX - startX) / Math.max(1, cellWidth + columnGap)) + (moveEvent.clientX >= startX ? 0.35 : -0.35))
    const deltaRows = Math.trunc(((moveEvent.clientY - startY) / Math.max(1, cellHeight + rowGap)) + (moveEvent.clientY >= startY ? 0.35 : -0.35))
    const nextColumn = Math.max(1, Math.min(columns - liveModule.width + 1, startColumn + deltaColumns))
    const nextRow = Math.max(1, Math.min(rows - liveModule.height + 1, startRow + deltaRows))
    window.requestAnimationFrame(() => {
      moveModule(module.id, nextColumn, nextRow)
    })
  }

  const onUp = () => {
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }

  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}
