import StatusMark from '../visual/StatusMark'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { COLUMNS } from '../../workspace/gridGeometry'
import { startDrag, type Side } from './startDrag'
import { useConversationStore } from '../../stores/conversationStore'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import { confirmResetWorkspace } from '../../workspace/confirmReset'
import { WorkspacePanelId } from '../../workspace/types'
import PanelErrorBoundary from './PanelErrorBoundary'
import LayoutRecovery from './LayoutRecovery'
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

/** Rows that fill the visible height; pages longer than that scroll. */
const VISIBLE_ROWS = 32
const MIN_ROW_PX = 20
const RESIZE_SIDES: Array<[ResizeOrientation, Side, Side]> = [
  ['left', -1, 0], ['right', 1, 0], ['top', 0, -1], ['bottom', 0, 1], ['top_left', -1, -1], ['corner', 1, 1],
]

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
  const docked = modules.filter((entry) => !entry.detached)
  const rows = Math.max(VISIBLE_ROWS, ...docked.map((module) => module.y + module.h))

  return (
    <div className="arcos-shell flex flex-1 flex-col overflow-hidden">
      <WorkspaceNotices />

      {/* A size container, so rows can be a share of the visible height. */}
      {unreadable ? <LayoutRecovery /> : (
        <div ref={gridRef} tabIndex={-1} aria-label="Workspace grid" className="min-h-0 flex-1 overflow-auto p-0 outline-none" style={{ containerType: 'size' }}>
          <div
            data-arcos-grid-shell="true"
            className="grid gap-px bg-[#12161b]"
            style={{
              gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`,
              gridTemplateRows: `repeat(${rows}, max(${MIN_ROW_PX}px, calc((100cqh - ${VISIBLE_ROWS - 1}px) / ${VISIBLE_ROWS})))`,
            }}
          >
            {docked.map((module) => (
              <GridModule key={module.id} moduleId={module.id} panelId={module.panelId} {...props} />
            ))}
          </div>
        </div>
      )}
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

  // A module just added may be below the fold.
  useEffect(() => {
    if (revealModuleId === moduleId) frameRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [revealModuleId, moduleId])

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
        gridColumn: `${module.x + 1} / span ${module.w}`,
        gridRow: `${module.y + 1} / span ${module.h}`,
      }}
      onMouseDown={() => {
        if (isTerminal && module.conversationId) {
          setActiveConversation(module.conversationId)
        }
      }}
    >
      <header
        className="titlebar-no-drag arcos-panel-head flex cursor-move items-center justify-between border-b px-2 py-1.5"
        onMouseDown={(event) => startDrag(event, module.id, 0, 0)}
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
      {RESIZE_SIDES.map(([orientation, sideX, sideY]) => (
        <ResizeHandle key={orientation} orientation={orientation} onResizeStart={(event) => startDrag(event, module.id, sideX, sideY)} />
      ))}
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

type ResizeOrientation = 'left' | 'right' | 'top' | 'bottom' | 'top_left' | 'corner'

function ResizeHandle({
  orientation,
  onResizeStart,
}: {
  orientation: ResizeOrientation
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
