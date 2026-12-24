import { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { WORKSPACE_PANELS } from '../../workspace/presets'
import { confirmImportLayout, confirmOpenLayout, confirmResetWorkspace } from '../../workspace/confirmReset'
import { useWorkspaceStore } from '../../stores/workspaceStore'
import { tidy } from '../../workspace/gridGeometry'
import { reannounce } from '../../hooks/useGridGesture'
import IconButton from '../visual/IconButton'
import { Undo2 } from '../visual/icons'
import Tooltip from '../visual/Tooltip'
import AddModuleMenu from './AddModuleMenu'
import HealthStrip from './HealthStrip'

interface WorkspaceTopBarProps {
  onOpenSettings: () => void
}

export default function WorkspaceTopBar({ onOpenSettings }: WorkspaceTopBarProps) {
  const [openMenu, setOpenMenu] = useState<'add' | 'pages' | 'layouts' | 'workspace' | null>(null)
  // The page or layout being named: its id, or 'new-layout'.
  const [naming, setNaming] = useState<string | null>(null)
  /** What the last Undo or Tidy did, for screen readers. */
  const [result, setResult] = useState('')
  const menuRootRef = useRef<HTMLDivElement | null>(null)
  const layout = useWorkspaceStore((s) => s.layout)
  const pages = useWorkspaceStore((s) => s.pages)
  const activePageId = useWorkspaceStore((s) => s.activePageId)
  const savedLayouts = useWorkspaceStore((s) => s.savedLayouts)
  const activeLayoutId = useWorkspaceStore((s) => s.activeLayoutId)
  const createPage = useWorkspaceStore((s) => s.createPage)
  const activatePage = useWorkspaceStore((s) => s.activatePage)
  const renamePage = useWorkspaceStore((s) => s.renamePage)
  const deletePage = useWorkspaceStore((s) => s.deletePage)
  const redockPanel = useWorkspaceStore((s) => s.redockPanel)
  const saveCurrentLayout = useWorkspaceStore((s) => s.saveCurrentLayout)
  const exportCurrentLayout = useWorkspaceStore((s) => s.exportCurrentLayout)
  const renameSavedLayout = useWorkspaceStore((s) => s.renameSavedLayout)
  const duplicateSavedLayout = useWorkspaceStore((s) => s.duplicateSavedLayout)
  const deleteSavedLayout = useWorkspaceStore((s) => s.deleteSavedLayout)
  const redockAllPanels = useWorkspaceStore((s) => s.redockAllPanels)
  const undo = useWorkspaceStore((s) => s.undo)
  const canUndo = useWorkspaceStore((s) => (s.undoSteps[s.activePageId ?? '']?.length ?? 0) > 0)
  const showPanel = useWorkspaceStore((s) => s.showPanel)
  const arrangeModules = useWorkspaceStore((s) => s.arrangeModules)
  const docked = useMemo(() => layout.modules.filter((module) => !module.detached), [layout.modules])
  const tidied = useMemo(() => tidy(docked), [docked])
  const canTidy = tidied.some((box, index) => box.y !== docked[index].y)

  const detachedModules = useMemo(() => layout.modules.filter((module) => module.detached), [layout.modules])
  const detachedPanelDefs = useMemo(() => detachedModules.map((module) => ({
    moduleId: module.id,
    panel: WORKSPACE_PANELS.find((entry) => entry.id === module.panelId),
    title: module.title,
  })).filter((entry) => entry.panel), [detachedModules])

  const activePage = pages.find((page) => page.id === activePageId)

  // The focused control is about to disappear, so move focus to the menu's button first.
  const focusTrigger = () => menuRootRef.current?.querySelector<HTMLElement>('[aria-expanded="true"]')?.focus()
  const closeMenu = () => {
    focusTrigger()
    setOpenMenu(null)
  }
  const endNaming = () => {
    focusTrigger()
    setNaming(null)
  }

  const toggleMenu = (menu: 'add' | 'pages' | 'layouts' | 'workspace') => {
    setNaming(null)
    setOpenMenu((current) => current === menu ? null : menu)
  }

  const undoAndSay = useCallback(() => {
    const { undoSteps, activePageId: page } = useWorkspaceStore.getState()
    const could = (undoSteps[page ?? '']?.length ?? 0) > 0
    undo()
    setResult((previous) => reannounce(previous, could ? 'Undid layout change' : 'Nothing to undo on this page'))
  }, [undo])

  useEffect(() => window.electron?.onMenuEvent?.('menu:undo-layout', undoAndSay), [undoAndSay])

  useEffect(() => {
    if (!openMenu) return
    const handlePointerDown = (event: MouseEvent) => {
      if (!menuRootRef.current?.contains(event.target as Node)) {
        setOpenMenu(null)
      }
    }
    window.addEventListener('mousedown', handlePointerDown)
    return () => window.removeEventListener('mousedown', handlePointerDown)
  }, [openMenu])

  return (
    <header className="titlebar-drag arcrelay-toolbar flex h-14 min-h-14 items-center justify-between border-b px-4">
      <Tooltip text="Personal AI Infrastructure">
        <h1 tabIndex={0} className="shrink-0 rounded text-sm font-semibold text-text">arcRelay</h1>
      </Tooltip>

      <div className="flex min-w-0 flex-1 justify-center px-3">
        <HealthStrip onOpenSettings={onOpenSettings} />
      </div>

      <div
        ref={menuRootRef}
        className="titlebar-no-drag flex items-center gap-2"
        // Tab out of an open menu closes it, as a click outside does.
        onBlur={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenMenu(null)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !openMenu) return
          event.stopPropagation()
          if (naming) endNaming()
          else closeMenu()
        }}
      >
        <p role="status" data-layout-status className="sr-only">{result}</p>
        <IconButton
          icon={Undo2}
          label="Undo layout change"
          tooltip="Undo layout change (Option+Cmd+Z)"
          disabledReason={canUndo ? undefined : 'Nothing to undo on this page'}
          onClick={() => {
            setOpenMenu(null)
            undoAndSay()
          }}
        />
        <Tooltip text={canTidy ? 'Close the gaps by moving modules up' : 'No gaps to close on this page'}>
          <button
            type="button"
            aria-disabled={canTidy ? undefined : true}
            onClick={canTidy ? () => {
              setOpenMenu(null)
              const text = arrangeModules(tidied) ? 'Closed gaps' : 'Layout changed in another window'
              setResult((previous) => reannounce(previous, text))
            } : undefined}
            className={`arcrelay-action rounded-md px-3 py-1.5 text-[11px] transition-colors ${canTidy ? '' : 'cursor-not-allowed opacity-50'}`}
          >
            Tidy
          </button>
        </Tooltip>
        <MenuButton label="Add" data-workspace-add tooltip="Add a module to this page" open={openMenu === 'add'} onClick={() => toggleMenu('add')}>
          <AddModuleMenu
            onPick={(panelId) => {
              // The new module takes focus, so focus does not go back to this button.
              setOpenMenu(null)
              showPanel(panelId)
            }}
          />
        </MenuButton>
        <MenuButton label={`Pages: ${activePage?.label ?? 'Page 1'}`} open={openMenu === 'pages'} onClick={() => toggleMenu('pages')}>
          <MenuItem
            label="New Page"
            description="Create another grid layer for separate arcRelay work."
            onClick={() => {
              createPage()
              closeMenu()
            }}
          />
          <MenuDivider />
          {pages.map((page) => (
            <div key={page.id} className="rounded-lg border border-border bg-[#12161b] p-2">
              <button
                onClick={() => {
                  activatePage(page.id)
                  closeMenu()
                }}
                className={`w-full rounded-md px-2 py-2 text-left text-xs transition-colors ${
                  activePageId === page.id ? 'bg-[#1b2027] text-text' : 'text-text-muted hover:bg-[#171c22]'
                }`}
              >
                {page.label}
              </button>
              {naming === page.id ? (
                <NameForm
                  label="Page name"
                  initialValue={page.label}
                  onSubmit={(label) => {
                    renamePage(page.id, label)
                    endNaming()
                  }}
                  onCancel={endNaming}
                />
              ) : (
                <div className="mt-2 flex gap-2">
                  <MiniAction label="Rename" onClick={() => setNaming(page.id)} />
                  <MiniAction
                    label="Delete"
                    onClick={() => {
                      if (!window.confirm(`Delete "${page.label}"?`)) return
                      focusTrigger()
                      deletePage(page.id)
                    }}
                  />
                </div>
              )}
            </div>
          ))}
        </MenuButton>

        <MenuButton label="Layouts" open={openMenu === 'layouts'} onClick={() => toggleMenu('layouts')}>
          {naming === 'new-layout' ? (
            <NameForm
              label="Layout name"
              onSubmit={(label) => {
                saveCurrentLayout(label)
                endNaming()
              }}
              onCancel={endNaming}
            />
          ) : (
            <MenuItem
              label="Save Current Layout"
              description="Keep this arrangement of modules under a name"
              onClick={() => setNaming('new-layout')}
            />
          )}
          <MenuItem
            label="Reset To Empty"
            description="Remove every module from this page"
            onClick={() => {
              confirmResetWorkspace()
              closeMenu()
            }}
          />
          <MenuItem
            label="Export Current Layout"
            description="Save the current grid layout as a portable arcRelay file"
            onClick={() => {
              void exportCurrentLayout()
              closeMenu()
            }}
          />
          <MenuItem
            label="Import Layout"
            description="Open an arcRelay layout file on this page and keep it in saved layouts"
            onClick={() => {
              void confirmImportLayout()
              closeMenu()
            }}
          />
          {detachedPanelDefs.length > 0 && (
            <>
              <MenuDivider />
              {detachedPanelDefs.map((panel) => (
                <MenuItem
                  key={`detached-${panel.moduleId}`}
                  label={`Re-dock ${panel.title ?? panel.panel!.title}`}
                  description="Return detached panel to the grid"
                  onClick={() => {
                    redockPanel(panel.moduleId)
                    closeMenu()
                  }}
                />
              ))}
            </>
          )}
          <MenuDivider />
          {savedLayouts.length === 0 ? (
            <MenuHint label="No saved layouts yet" />
          ) : (
            savedLayouts.map((savedLayout) => (
              <div key={savedLayout.id} className="rounded-lg border border-border bg-[#12161b] p-2">
                <button
                  onClick={() => {
                    confirmOpenLayout(savedLayout.id)
                    closeMenu()
                  }}
                  className={`w-full rounded-md px-2 py-2 text-left text-xs transition-colors ${
                    activeLayoutId === savedLayout.id ? 'bg-[#1b2027] text-text' : 'hover:bg-[#171c22] text-text-muted'
                  }`}
                >
                  {savedLayout.label}
                </button>
                {naming === savedLayout.id ? (
                  <NameForm
                    label="Layout name"
                    initialValue={savedLayout.label}
                    onSubmit={(label) => {
                      renameSavedLayout(savedLayout.id, label)
                      endNaming()
                    }}
                    onCancel={endNaming}
                  />
                ) : (
                  <div className="mt-2 flex gap-2">
                    <MiniAction label="Rename" onClick={() => setNaming(savedLayout.id)} />
                    <MiniAction label="Copy" onClick={() => duplicateSavedLayout(savedLayout.id)} />
                    <MiniAction
                      label="Delete"
                      onClick={() => {
                        if (!window.confirm(`Delete "${savedLayout.label}"?`)) return
                        focusTrigger()
                        deleteSavedLayout(savedLayout.id)
                      }}
                    />
                  </div>
                )}
              </div>
            ))
          )}
        </MenuButton>

        <MenuButton label="Workspace" open={openMenu === 'workspace'} onClick={() => toggleMenu('workspace')}>
          <MenuItem
            label="Re-dock All Windows"
            description="Return detached panels to the grid"
            onClick={() => {
              redockAllPanels()
              closeMenu()
            }}
          />
          <MenuItem
            label="Settings"
            description="Open arcRelay appearance and runtime settings"
            onClick={() => {
              onOpenSettings()
              closeMenu()
            }}
          />
        </MenuButton>
      </div>
    </header>
  )
}

function MenuButton({
  label,
  tooltip,
  open,
  onClick,
  children,
  ...data
}: {
  label: string
  tooltip?: string
  open: boolean
  onClick: () => void
  children: ReactNode
  'data-workspace-add'?: boolean
}) {
  const trigger = (
    <button
      {...data}
      onClick={onClick}
      aria-expanded={open}
      className="arcrelay-action rounded-md px-3 py-1.5 text-[11px] transition-colors"
    >
      {label}
    </button>
  )
  return (
    <div className="relative">
      {tooltip ? <Tooltip text={tooltip}>{trigger}</Tooltip> : trigger}
      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 max-h-[calc(100vh-4.5rem)] w-[280px] overflow-y-auto rounded-xl border border-border bg-[#0f1318] p-2 shadow-xl">
          {children}
        </div>
      )}
    </div>
  )
}

function MenuItem({
  label,
  description,
  onClick,
}: {
  label: string
  description: string
  onClick: () => void
}) {
  return (
    <button
      onClick={onClick}
      className="w-full rounded-lg px-3 py-2 text-left transition-colors hover:bg-[#171c22]"
    >
      <p className="text-xs font-medium text-text">{label}</p>
      <p className="mt-1 text-[11px] leading-5 text-text-muted">{description}</p>
    </button>
  )
}

function MenuHint({ label }: { label: string }) {
  return <div className="px-3 py-2 text-xs text-text-muted">{label}</div>
}

function MenuDivider() {
  return <div className="my-2 border-t border-border" />
}

function MiniAction({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} className="arcrelay-action rounded px-2 py-1 text-[10px] uppercase tracking-wider">
      {label}
    </button>
  )
}

function NameForm({
  label,
  initialValue = '',
  onSubmit,
  onCancel,
}: {
  label: string
  initialValue?: string
  onSubmit: (value: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initialValue)
  return (
    <form
      className="mt-2 px-1 pb-1"
      onSubmit={(event) => {
        event.preventDefault()
        if (value.trim()) onSubmit(value.trim())
      }}
    >
      <input
        autoFocus
        onFocus={(event) => event.target.select()}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        aria-label={label}
        placeholder={label}
        className="arcrelay-input w-full rounded-md px-2 py-1.5 text-xs"
      />
      <div className="mt-2 flex gap-2">
        <button
          type="submit"
          disabled={!value.trim()}
          className="arcrelay-action-primary rounded px-2 py-1 text-[10px] uppercase tracking-wider disabled:opacity-50"
        >
          Save
        </button>
        <button type="button" onClick={onCancel} className="arcrelay-action rounded px-2 py-1 text-[10px] uppercase tracking-wider">
          Cancel
        </button>
      </div>
    </form>
  )
}
