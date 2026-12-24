import React, { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { useConversationStore } from '../../stores/conversationStore'
import { useMessageQueueStore } from '../../stores/messageQueueStore'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import { confirmResetWorkspace } from '../../workspace/confirmReset'
import { WorkspacePanelId } from '../../workspace/types'
import { archiveConversationToMemory } from '../../utils/exportConversation'
import { RESIZE_HANDLES, type Handle, type StartGesture } from '../../hooks/useGridGesture'
import Tooltip from '../visual/Tooltip'
import { Move } from '../visual/icons'
import ArrangeToolbar from './ArrangeToolbar'
import PanelErrorBoundary from './PanelErrorBoundary'
import WorkspacePanelContent from './WorkspacePanelContent'

const DETACH_ICON_URL = new URL('../../../../detach_icon.png', import.meta.url).href

interface GridModuleProps {
  moduleId: string
  panelId: WorkspacePanelId
  /** Cells to draw it in: the drag preview's while another module is dragged, the store's otherwise. */
  x: number
  y: number
  w: number
  h: number
  onDragStart: StartGesture
  /** Shows the arrange buttons, after a click on the move button. */
  arranging: boolean
  onArrangeKey: (key: string, shift: boolean) => void
  onOpenHistory: () => void
  onOpenMemory: () => void
  onOpenLog: () => void
  onOpenSettings: () => void
}

/** Kept by its id through every move and resize, so a Terminal keeps its draft, scroll and running reply. */
export default memo(function GridModule({
  moduleId,
  panelId,
  x,
  y,
  w,
  h,
  onDragStart,
  arranging,
  onArrangeKey,
  onOpenHistory,
  onOpenMemory,
  onOpenLog,
  onOpenSettings,
}: GridModuleProps) {
  const [closePromptOpen, setClosePromptOpen] = useState(false)
  const [closing, setClosing] = useState(false)
  const [closeError, setCloseError] = useState<string | null>(null)
  const module = useWorkspaceStore((s) => s.layout.modules.find((entry) => entry.id === moduleId))
  const removeModule = useWorkspaceStore((s) => s.removeModule)
  const revealModuleId = useWorkspaceStore((s) => s.revealModuleId)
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
  const moveRef = useRef<HTMLButtonElement | null>(null)
  const place = useRef({ x, y })
  place.current = { x, y }
  const closeMenuRef = useRef<HTMLDivElement | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement | null>(null)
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

  // A module just added may be below the fold. It takes focus, unless its content, such as a Terminal's draft, already did.
  useEffect(() => {
    if (revealModuleId !== moduleId) return
    frameRef.current?.scrollIntoView?.({ block: 'nearest' })
    if (!frameRef.current?.contains(document.activeElement)) moveRef.current?.focus()
    // Once only: a page switch or redock mounts the module again and must not take focus.
    useWorkspaceStore.setState({ revealModuleId: null })
  }, [revealModuleId, moduleId])

  // Runs before the module leaves the page, so focus inside it can go to the nearest module left instead of being lost.
  useLayoutEffect(() => () => {
    if (!frameRef.current?.contains(document.activeElement)) return
    const { x: fromX, y: fromY } = place.current
    const nearest = useWorkspaceStore.getState().layout.modules
      .filter((entry) => !entry.detached && entry.id !== moduleId)
      .sort((p, q) => Math.hypot(p.x - fromX, p.y - fromY) - Math.hypot(q.x - fromX, q.y - fromY))[0]
    if (nearest) document.querySelector<HTMLElement>(`[data-grid-module="${nearest.id}"] [data-move]`)?.focus()
  }, [moduleId])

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
      if (event.key === 'Escape') {
        event.preventDefault()
        setClosePromptOpen(false)
        closeButtonRef.current?.focus()
        return
      }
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
      className={`arcrelay-panel group relative flex min-h-0 flex-col outline-none overflow-hidden transition-all duration-150 ease-out ${isTerminal ? 'ring-1 ring-inset' : ''} ${
        isTerminal
          ? isActiveTerminal
            ? 'ring-accent/80 shadow-[inset_0_0_0_1px_rgba(143,161,179,0.32)]'
            : 'ring-border/80'
          : ''
      }`}
      data-grid-module={moduleId}
      style={{ gridColumn: `${x + 1} / span ${w}`, gridRow: `${y + 1} / span ${h}` }}
      onMouseDown={() => {
        if (isTerminal && module.conversationId) {
          setActiveConversation(module.conversationId)
        }
      }}
    >
      {/* Before everything else, so the content, which is positioned, is drawn over the side and bottom edges. */}
      {RESIZE_HANDLES.map(([handle, sideX, sideY]) => (
        <ResizeHandle key={handle} handle={handle} onResizeStart={(event) => onDragStart(event, moduleId, sideX, sideY)} />
      ))}
      <header
        className="titlebar-no-drag arcrelay-panel-head relative flex cursor-move items-center justify-between border-b px-2 py-1.5"
        onMouseDown={(event) => onDragStart(event, moduleId, 0, 0)}
      >
        <div className="min-w-0">
          {/* Not truncated itself: its overflow would clip the move button's focus ring. */}
          <h2 className={`min-w-0 text-sm font-semibold ${isTerminal && !isActiveTerminal ? 'text-text-muted' : 'text-text'}`}>
            <Tooltip text="Move or resize: click for buttons, or press Enter, then arrows move and Shift+arrows resize">
              <button
                ref={moveRef}
                type="button"
                data-move
                onKeyDown={(event) => onDragStart(event, moduleId, 0, 0)}
                onClick={(event) => onDragStart(event, moduleId, 0, 0)}
                className="relative z-20 flex min-h-6 min-w-6 max-w-full cursor-move items-center gap-1.5 rounded-sm"
              >
                <Move aria-hidden className="h-3.5 w-3.5 shrink-0 opacity-60" />
                <span className="truncate">{terminalTitle}</span>
              </button>
            </Tooltip>
          </h2>
          <span role="status" className="sr-only" />
        </div>
        {arranging && <ArrangeToolbar title={terminalTitle} onKey={onArrangeKey} />}
        <div className="relative z-20 ml-3 flex items-center gap-1">
          <Tooltip text="Detach module">
            <button
              onClick={() => detachPanel(module.id)}
              className="arcrelay-action rounded px-1.5 py-1 text-[10px] uppercase tracking-wider"
              aria-label="Detach module"
            >
              <img src={DETACH_ICON_URL} alt="" className="h-3.5 w-3.5 rounded-[2px] object-contain" />
            </button>
          </Tooltip>
          <div className="relative" ref={closeMenuRef}>
            <Tooltip text={isTerminal ? 'Close terminal' : 'Remove module'}>
            <button
              ref={closeButtonRef}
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
              className="arcrelay-action min-h-6 min-w-6 rounded px-1.5 py-1 text-[10px] uppercase tracking-wider"
              aria-label={isTerminal ? 'Close terminal' : 'Remove module'}
            >
              ×
            </button>
            </Tooltip>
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

      {/* Inset by the edge handles' width, so they never cover a scroll bar. */}
      <div className="relative mx-2 mb-2 min-h-0 flex-1 overflow-auto">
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
    </section>
  )
})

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

/**
 * Edges are 8 px. The top edge and the 24 px top corners sit above the title bar but under its buttons. Bottom corners
 * are 16 px and sit above the content, so they reach past its 8 px inset and cover only the square at the end of its
 * scroll bar. The bottom-right grip always shows.
 */
const HANDLE_CLASS: Record<Handle, string> = {
  left: 'inset-y-6 left-0 w-2 cursor-ew-resize opacity-0',
  right: 'inset-y-6 right-0 w-2 cursor-ew-resize opacity-0',
  top: 'z-10 inset-x-6 top-0 h-2 cursor-ns-resize opacity-0',
  bottom: 'inset-x-6 bottom-0 h-2 cursor-ns-resize opacity-0',
  top_left: 'z-10 left-0 top-0 h-6 w-6 cursor-nwse-resize opacity-0',
  top_right: 'z-10 right-0 top-0 h-6 w-6 cursor-nesw-resize opacity-0',
  bottom_left: 'z-10 bottom-0 left-0 h-4 w-4 cursor-nesw-resize opacity-0',
  bottom_right: 'z-10 bottom-0 right-0 h-4 w-4 cursor-nwse-resize rounded-br border-b-2 border-r-2 border-[#8fa1b3]',
}

// Pointer targets only: keyboard arranging starts from the title bar's move button.
function ResizeHandle({ handle, onResizeStart }: { handle: Handle; onResizeStart: (event: React.MouseEvent<HTMLDivElement>) => void }) {
  return (
    <div
      aria-hidden
      data-resize={handle}
      onMouseDown={onResizeStart}
      className={`titlebar-no-drag absolute transition-opacity hover:bg-[#93a5b8]/25 group-hover:opacity-100 ${HANDLE_CLASS[handle]}`}
    />
  )
}
