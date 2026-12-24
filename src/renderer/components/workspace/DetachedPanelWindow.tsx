import { useEffect } from 'react'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import { WORKSPACE_KEY } from '../../workspace/layoutStorage'
import { WorkspacePanelId } from '../../workspace/types'
import { confirmResetWorkspace } from '../../workspace/confirmReset'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import WorkspacePanelContent from './WorkspacePanelContent'
import PanelErrorBoundary from './PanelErrorBoundary'
import Tooltip from '../visual/Tooltip'
import useAppBootstrap from '../../hooks/useAppBootstrap'

/** Panels whose data lives in the memory of the window that made it, so a detached copy misses the main window's. */
const THIS_WINDOW_ONLY: WorkspacePanelId[] = ['transparency', 'routing', 'services', 'tools', 'prompt_inspector']

interface DetachedPanelWindowProps {
  panelId: WorkspacePanelId
  moduleId: string
}

export default function DetachedPanelWindow({ panelId, moduleId }: DetachedPanelWindowProps) {
  const panel = WORKSPACE_PANELS.find((entry) => entry.id === panelId)
  const recordPanelFailure = useWorkspaceStore((s) => s.recordPanelFailure)
  // Saves here too, so re-docking works when the main window is closed; the store re-reads the workspace first.
  const redockPanel = () => {
    useWorkspaceStore.getState().redockPanel(moduleId)
    window.close()
  }
  useAppBootstrap()

  useEffect(() => {
    useWorkspaceStore.setState({ following: true })
    const onStorage = (event: StorageEvent) => {
      if (event.key === WORKSPACE_KEY) useWorkspaceStore.getState().hydrate()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  if (!panel) {
    return (
      <div className="flex h-screen items-center justify-center bg-background px-6 text-center text-text">
        <div className="arcrelay-panel max-w-lg rounded-2xl border p-6">
          <p className="arcrelay-kicker mb-2">Detached Panel</p>
          <p className="text-sm font-semibold">This panel is no longer registered in arcRelay.</p>
          <p className="mt-2 text-xs leading-5 text-text-muted">
            Close this window and use the recovery controls in the main workspace if needed.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-text">
      <header className="titlebar-drag arcrelay-toolbar flex h-14 min-h-14 items-center justify-between border-b px-4">
        <div className="min-w-0">
          <p className="arcrelay-kicker">Detached Panel</p>
          <div className="flex min-w-0 items-center gap-2 text-sm font-semibold text-text">
            <h2 className="truncate">{panel.title}</h2>
            {THIS_WINDOW_ONLY.includes(panelId) && (
              <Tooltip text="Shows only what happened in this window. The main window keeps its own requests, runs and feed.">
                <span tabIndex={0} className="titlebar-no-drag shrink-0 rounded border border-border px-1.5 py-0.5 text-[11px] font-normal text-text-muted">
                  This window only
                </span>
              </Tooltip>
            )}
          </div>
        </div>
        <div className="titlebar-no-drag ml-3 flex items-center gap-2">
          <Tooltip text="Close this window and put the module back on the grid">
            <button
              onClick={redockPanel}
              className="arcrelay-action-primary rounded-md px-2.5 py-1.5 text-[11px]"
            >
              Re-dock
            </button>
          </Tooltip>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        <PanelErrorBoundary
          panelId={panelId}
          onError={recordPanelFailure}
          onRecoverWorkspace={confirmResetWorkspace}
        >
          <WorkspacePanelContent
            moduleId={moduleId}
            panelId={panelId}
            onOpenHistory={redockPanel}
            onOpenMemory={redockPanel}
            onOpenLog={redockPanel}
            onOpenSettings={redockPanel}
          />
        </PanelErrorBoundary>
      </div>
    </div>
  )
}
