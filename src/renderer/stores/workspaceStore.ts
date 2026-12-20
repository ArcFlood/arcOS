import { create } from 'zustand'
import { useConversationStore } from './conversationStore'
import { DEFAULT_WORKSPACE_LAYOUT, WORKSPACE_PANELS } from '../workspace/presets'
import {
  WorkspaceGridModule,
  WorkspaceLayout,
  WorkspacePage,
  WorkspacePanelId,
  WorkspacePlacementTarget,
  WorkspaceSavedLayout,
} from '../workspace/types'

const STORAGE_KEY = 'arcos-workspace-v2'
export const MIN_GRID_SIZE = 1
export const MAX_GRID_SIZE = 8

interface PersistedWorkspaceState {
  activeLayoutId: string | null
  layout: WorkspaceLayout
  activePageId?: string | null
  pages?: WorkspacePage[]
  savedLayouts: WorkspaceSavedLayout[]
}

export interface WorkspaceNotice {
  level: 'info' | 'warning' | 'error'
  text: string
}

interface WorkspaceStore {
  activeLayoutId: string | null
  layout: WorkspaceLayout
  pages: WorkspacePage[]
  activePageId: string | null
  savedLayouts: WorkspaceSavedLayout[]
  pendingPlacement: WorkspacePlacementTarget | null
  notices: WorkspaceNotice[]
  hydrate: () => void
  beginPlacement: (column: number, row: number) => void
  cancelPlacement: () => void
  addPanelAtPending: (panelId: WorkspacePanelId) => void
  addPanelAtCell: (panelId: WorkspacePanelId, column: number, row: number) => void
  createTerminalInFirstAvailableSlot: () => { success: boolean; moduleId?: string; conversationId?: string }
  renameModule: (moduleId: string, title: string) => void
  setModuleConversation: (moduleId: string, conversationId: string | null) => void
  showPanel: (panelId: WorkspacePanelId) => void
  hidePanel: (panelId: WorkspacePanelId) => void
  removeModule: (moduleId: string) => void
  moveModule: (moduleId: string, column: number, row: number) => void
  resizeModule: (moduleId: string, column: number, row: number, width: number, height: number) => void
  detachPanel: (moduleId: string) => void
  redockPanel: (moduleId: string) => void
  handleDetachedWindowClosed: (moduleId: string) => void
  redockAllPanels: () => void
  setGridSize: (rows: number, columns: number) => void
  createPage: (label?: string) => string
  activatePage: (pageId: string) => void
  renamePage: (pageId: string, label: string) => void
  deletePage: (pageId: string) => void
  cyclePage: () => void
  saveCurrentLayout: (label: string) => string | null
  exportCurrentLayout: (label?: string) => Promise<boolean>
  importLayout: () => Promise<boolean>
  activateSavedLayout: (layoutId: string) => void
  renameSavedLayout: (layoutId: string, label: string) => void
  duplicateSavedLayout: (layoutId: string) => string | null
  deleteSavedLayout: (layoutId: string) => void
  resetWorkspace: () => void
  clearNotices: () => void
  recordPanelFailure: (panelId: WorkspacePanelId) => void
}

function cloneLayout(layout: WorkspaceLayout): WorkspaceLayout {
  return JSON.parse(JSON.stringify(layout)) as WorkspaceLayout
}

function createWorkspacePage(label: string, layout: WorkspaceLayout): WorkspacePage {
  return {
    id: `page-${crypto.randomUUID()}`,
    label,
    layout: cloneLayout(layout),
    createdAt: Date.now(),
  }
}

function updateActivePageLayout(pages: WorkspacePage[], activePageId: string | null, layout: WorkspaceLayout): WorkspacePage[] {
  if (!activePageId) return pages
  return pages.map((page) => (
    page.id === activePageId ? { ...page, layout: cloneLayout(layout) } : page
  ))
}

function persist(
  activeLayoutId: string | null,
  layout: WorkspaceLayout,
  savedLayouts: WorkspaceSavedLayout[],
  pages?: WorkspacePage[],
  activePageId?: string | null,
): void {
  let persistedPages = pages
  let persistedActivePageId = activePageId
  if (!persistedPages || persistedActivePageId === undefined) {
    try {
      const previous = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as PersistedWorkspaceState
      persistedActivePageId = persistedActivePageId === undefined ? (previous.activePageId ?? null) : persistedActivePageId
      persistedPages = previous.pages ?? []
    } catch {
      persistedActivePageId = persistedActivePageId ?? null
      persistedPages = []
    }
  }
  const nextPages = persistedPages.length > 0
    ? persistedPages
    : [createWorkspacePage('Page 1', layout)]
  const nextActivePageId = persistedActivePageId ?? nextPages[0]?.id ?? null
  const payload: PersistedWorkspaceState = {
    activeLayoutId,
    layout,
    savedLayouts,
    pages: nextPages,
    activePageId: nextActivePageId,
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)]
}

/** Adds notices. A repeated one moves to the end instead of showing twice. */
function withNotices(existing: WorkspaceNotice[], level: WorkspaceNotice['level'], ...texts: string[]): WorkspaceNotice[] {
  const added = uniqueStrings(texts)
  return [...existing.filter((notice) => !added.includes(notice.text)), ...added.map((text) => ({ level, text }))]
}

interface SanitizedLayoutResult {
  layout: WorkspaceLayout
  diagnostics: string[]
}

function sanitizeLayout(layout: WorkspaceLayout, scopeLabel = 'Workspace'): SanitizedLayoutResult {
  const validPanels = new Set(WORKSPACE_PANELS.map((panel) => panel.id))
  const diagnostics: string[] = []
  const rows = clampGridSize(layout.rows ?? DEFAULT_WORKSPACE_LAYOUT.rows)
  const columns = clampGridSize(layout.columns ?? DEFAULT_WORKSPACE_LAYOUT.columns)
  if ((layout.rows ?? DEFAULT_WORKSPACE_LAYOUT.rows) !== rows) {
    diagnostics.push(`${scopeLabel} rows were out of bounds and were clamped to ${rows}.`)
  }
  if ((layout.columns ?? DEFAULT_WORKSPACE_LAYOUT.columns) !== columns) {
    diagnostics.push(`${scopeLabel} columns were out of bounds and were clamped to ${columns}.`)
  }

  const modulesByPanel = new Set<WorkspacePanelId>()
  const acceptedModules: WorkspaceGridModule[] = []
  const occupied = new Set<string>()

  for (const module of layout.modules ?? []) {
    if (!validPanels.has(module.panelId)) continue
    if (
      module.column < 1 ||
      module.row < 1 ||
      module.width < 1 ||
      module.height < 1 ||
      module.column + module.width - 1 > columns ||
      module.row + module.height - 1 > rows
    ) {
      diagnostics.push(`${scopeLabel} dropped out-of-bounds ${module.panelId} module placement.`)
      continue
    }
    if (module.panelId !== 'chat' && modulesByPanel.has(module.panelId)) {
      diagnostics.push(`${scopeLabel} removed a duplicate ${module.panelId} module placement.`)
      continue
    }
    if (module.panelId !== 'chat') {
      modulesByPanel.add(module.panelId)
    }
    const cells = module.detached ? [] : moduleCells(module)
    if (!module.detached && cells.some((cell) => occupied.has(cell))) {
      diagnostics.push(`${scopeLabel} removed an overlapping ${module.panelId} module placement.`)
      continue
    }
    cells.forEach((cell) => occupied.add(cell))
    acceptedModules.push(module)
  }

  return {
    layout: {
      rows,
      columns,
      modules: acceptedModules,
    },
    diagnostics: uniqueStrings(diagnostics),
  }
}

function clampGridSize(value: number): number {
  return Math.max(MIN_GRID_SIZE, Math.min(MAX_GRID_SIZE, Math.round(value)))
}

function moduleCells(module: WorkspaceGridModule): string[] {
  const cells: string[] = []
  for (let row = module.row; row < module.row + module.height; row += 1) {
    for (let column = module.column; column < module.column + module.width; column += 1) {
      cells.push(`${column}:${row}`)
    }
  }
  return cells
}

function nextTerminalTitle(layout: WorkspaceLayout): string {
  const takenNumbers = layout.modules
    .filter((module) => module.panelId === 'chat')
    .map((module) => {
      const match = module.title?.match(/^Terminal\s+(\d+)$/i) ?? module.title?.match(/^Terminal:\s*(\d+)$/i)
      return match ? Number.parseInt(match[1], 10) : null
    })
    .filter((value): value is number => Number.isFinite(value))

  let next = 1
  while (takenNumbers.includes(next)) next += 1
  return `Terminal ${next}`
}

function canPlaceModule(layout: WorkspaceLayout, candidate: WorkspaceGridModule, ignoreModuleId?: string): boolean {
  if (candidate.column < 1 || candidate.row < 1 || candidate.width < 1 || candidate.height < 1) return false
  if (candidate.column + candidate.width - 1 > layout.columns) return false
  if (candidate.row + candidate.height - 1 > layout.rows) return false

  const candidateCells = new Set(moduleCells(candidate))
  return !layout.modules.some((module) => {
    if (module.detached) return false
    if (module.id === ignoreModuleId) return false
    return moduleCells(module).some((cell) => candidateCells.has(cell))
  })
}

function collidingModules(
  layout: WorkspaceLayout,
  candidate: WorkspaceGridModule,
  ignoreModuleId?: string
): WorkspaceGridModule[] {
  const candidateCells = new Set(moduleCells(candidate))
  return layout.modules.filter((module) => {
    if (module.detached) return false
    if (module.id === ignoreModuleId) return false
    return moduleCells(module).some((cell) => candidateCells.has(cell))
  })
}

function moduleContainsCell(module: WorkspaceGridModule, column: number, row: number): boolean {
  return (
    column >= module.column &&
    column < module.column + module.width &&
    row >= module.row &&
    row < module.row + module.height
  )
}

function canPlaceModuleAgainstModules(
  modules: WorkspaceGridModule[],
  layout: WorkspaceLayout,
  candidate: WorkspaceGridModule,
  ignoreModuleIds: string[] = []
): boolean {
  if (candidate.column < 1 || candidate.row < 1 || candidate.width < 1 || candidate.height < 1) return false
  if (candidate.column + candidate.width - 1 > layout.columns) return false
  if (candidate.row + candidate.height - 1 > layout.rows) return false

  const ignored = new Set(ignoreModuleIds)
  const candidateCells = new Set(moduleCells(candidate))
  return !modules.some((module) => {
    if (module.detached) return false
    if (ignored.has(module.id)) return false
    return moduleCells(module).some((cell) => candidateCells.has(cell))
  })
}

function modulesDoNotOverlap(modules: WorkspaceGridModule[]): boolean {
  const occupied = new Set<string>()
  for (const module of modules) {
    for (const cell of moduleCells(module)) {
      if (occupied.has(cell)) return false
      occupied.add(cell)
    }
  }
  return true
}

function firstFitForSize(layout: WorkspaceLayout, width: number, height: number): WorkspacePlacementTarget | null {
  for (let row = 1; row <= layout.rows - height + 1; row += 1) {
    for (let column = 1; column <= layout.columns - width + 1; column += 1) {
      const candidate: WorkspaceGridModule = {
        id: 'candidate',
        panelId: 'chat',
        column,
        row,
        width,
        height,
      }
      if (canPlaceModule(layout, candidate)) {
        return { column, row }
      }
    }
  }
  return null
}

function panelSize(panelId: WorkspacePanelId): { width: number; height: number } {
  return WORKSPACE_PANELS.find((panel) => panel.id === panelId)?.defaultSize ?? { width: 1, height: 1 }
}

/** Why a panel cannot be added at a cell, in words for the user, or null when it can. */
export function placementBlocker(
  layout: WorkspaceLayout,
  panelId: WorkspacePanelId,
  column: number,
  row: number
): string | null {
  if (panelId !== 'chat' && layout.modules.some((module) => module.panelId === panelId)) {
    return 'Already on this page'
  }
  const { width, height } = panelSize(panelId)
  if (!canPlaceModule(layout, { id: 'candidate', panelId, column, row, width, height })) {
    return `Needs ${width} × ${height} free cells (columns × rows)`
  }
  return null
}

function addModule(layout: WorkspaceLayout, panelId: WorkspacePanelId, column: number, row: number): WorkspaceLayout {
  const base = cloneLayout(layout)
  // Check before creating the conversation, so a blocked terminal leaves nothing behind.
  if (placementBlocker(base, panelId, column, row)) return base
  const { width, height } = panelSize(panelId)
  const nextModule: WorkspaceGridModule = {
    id: crypto.randomUUID(),
    panelId,
    title: panelId === 'chat' ? nextTerminalTitle(base) : undefined,
    conversationId: panelId === 'chat' ? useConversationStore.getState().createConversation(nextTerminalTitle(base)) : undefined,
    detached: false,
    column,
    row,
    width,
    height,
  }
  if (panelId === 'chat' && nextModule.conversationId) {
    useConversationStore.getState().setActiveConversation(nextModule.conversationId)
  }
  base.modules.push({
    ...nextModule,
  })
  return base
}

function getDetachedModules(layout: WorkspaceLayout): WorkspaceGridModule[] {
  return layout.modules.filter((module) => module.detached)
}

function buildDetachedModulePayloads(layout: WorkspaceLayout): Array<{ moduleId: string; panelId: WorkspacePanelId; title?: string }> {
  return getDetachedModules(layout).map((module) => ({
    moduleId: module.id,
    panelId: module.panelId,
    title: module.title,
  }))
}

function removePanel(layout: WorkspaceLayout, panelId: WorkspacePanelId): WorkspaceLayout {
  const next = cloneLayout(layout)
  next.modules = next.modules.filter((module) => module.panelId !== panelId)
  return next
}

function collectInvalidPanels(layout: Partial<WorkspaceLayout>): string[] {
  const validPanels = new Set(WORKSPACE_PANELS.map((panel) => panel.id))
  const invalid = new Set<string>()

  for (const module of layout.modules ?? []) {
    if (!validPanels.has(module.panelId)) invalid.add(module.panelId)
  }
  return [...invalid]
}

const DEFAULT_WORKSPACE_PAGE = createWorkspacePage('Page 1', DEFAULT_WORKSPACE_LAYOUT)

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => ({
  activeLayoutId: null,
  layout: cloneLayout(DEFAULT_WORKSPACE_LAYOUT),
  pages: [DEFAULT_WORKSPACE_PAGE],
  activePageId: DEFAULT_WORKSPACE_PAGE.id,
  savedLayouts: [],
  pendingPlacement: null,
  notices: [],

  hydrate: () => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const parsed = JSON.parse(raw) as PersistedWorkspaceState
      const currentResult = sanitizeLayout(parsed.layout, 'Workspace')
      const savedLayoutResults = (parsed.savedLayouts ?? []).map((savedLayout) => ({
        savedLayout,
        result: sanitizeLayout(savedLayout.layout, `Saved layout "${savedLayout.label}"`),
      }))
      const savedLayouts = savedLayoutResults.map(({ savedLayout, result }) => ({
        ...savedLayout,
        layout: result.layout,
      }))
      const persistedPages = Array.isArray(parsed.pages) && parsed.pages.length > 0
        ? parsed.pages
        : [createWorkspacePage('Page 1', currentResult.layout)]
      const pageResults = persistedPages.map((page) => ({
        page,
        result: sanitizeLayout(page.layout, `Workspace page "${page.label}"`),
      }))
      const pages = pageResults.map(({ page, result }, index) => ({
        ...page,
        label: page.label?.trim() || `Page ${index + 1}`,
        layout: result.layout,
      }))
      const activePageId = pages.some((page) => page.id === parsed.activePageId)
        ? parsed.activePageId!
        : pages[0]?.id ?? null
      const activePage = pages.find((page) => page.id === activePageId)
      const activeLayout = activePage?.layout ?? currentResult.layout
      const diagnostics = [
        ...collectInvalidPanels(parsed.layout).map((panelId) => `Dropped unregistered panel "${panelId}" from persisted workspace state.`),
        ...(parsed.savedLayouts ?? []).flatMap((savedLayout) => collectInvalidPanels(savedLayout.layout)).map(
          (panelId) => `Dropped unregistered panel "${panelId}" from persisted saved layout state.`
        ),
        ...currentResult.diagnostics,
        ...savedLayoutResults.flatMap(({ result }) => result.diagnostics),
        ...pageResults.flatMap(({ result }) => result.diagnostics),
      ]

      set({
        activeLayoutId: savedLayouts.some((savedLayout) => savedLayout.id === parsed.activeLayoutId)
          ? parsed.activeLayoutId
          : null,
        layout: activeLayout,
        pages,
        activePageId,
        savedLayouts,
        notices: withNotices([], 'warning', ...diagnostics),
      })
      persist(
        savedLayouts.some((savedLayout) => savedLayout.id === parsed.activeLayoutId) ? parsed.activeLayoutId : null,
        activeLayout,
        savedLayouts,
        updateActivePageLayout(pages, activePageId, activeLayout),
        activePageId
      )
      void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(activeLayout))
    } catch {
      const layout = cloneLayout(DEFAULT_WORKSPACE_LAYOUT)
      const page = createWorkspacePage('Page 1', layout)
      set({
        activeLayoutId: null,
        layout,
        pages: [page],
        activePageId: page.id,
        savedLayouts: [],
        notices: withNotices([], 'error', 'Workspace state was unreadable and has been reset to an empty grid.'),
      })
    }
  },

  beginPlacement: (column, row) => {
    set({ pendingPlacement: { column, row } })
  },

  cancelPlacement: () => {
    set({ pendingPlacement: null })
  },

  addPanelAtPending: (panelId) => {
    const target = get().pendingPlacement
    if (!target) return
    get().addPanelAtCell(panelId, target.column, target.row)
    set({ pendingPlacement: null })
  },

  addPanelAtCell: (panelId, column, row) => {
    const layout = addModule(get().layout, panelId, column, row)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages, pendingPlacement: null })
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  createTerminalInFirstAvailableSlot: () => {
    const layout = get().layout
    const panelDef = WORKSPACE_PANELS.find((panel) => panel.id === 'chat')
    const width = panelDef?.defaultSize?.width ?? 1
    const height = panelDef?.defaultSize?.height ?? 2
    const target = firstFitForSize(layout, width, height)
    if (!target) {
      return { success: false }
    }
    const nextLayout = addModule(layout, 'chat', target.column, target.row)
    const pages = updateActivePageLayout(get().pages, get().activePageId, nextLayout)
    persist(get().activeLayoutId, nextLayout, get().savedLayouts, pages, get().activePageId)
    set({ layout: nextLayout, pages, pendingPlacement: null })
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(nextLayout))
    const created = nextLayout.modules.find((module) => !layout.modules.some((existing) => existing.id === module.id))
    return { success: true, moduleId: created?.id, conversationId: created?.conversationId ?? undefined }
  },

  renameModule: (moduleId, title) => {
    const trimmed = title.trim()
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId)
    if (!module) return
    module.title = trimmed.length > 0 ? trimmed : (module.panelId === 'chat' ? nextTerminalTitle(layout) : undefined)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
  },

  setModuleConversation: (moduleId, conversationId) => {
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId)
    if (!module) return
    module.conversationId = conversationId
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
  },

  showPanel: (panelId) => {
    const panelDef = WORKSPACE_PANELS.find((panel) => panel.id === panelId)
    const width = panelDef?.defaultSize?.width ?? 1
    const height = panelDef?.defaultSize?.height ?? 1
    const target = firstFitForSize(get().layout, width, height)
    if (!target) {
      set((state) => ({
        notices: withNotices(state.notices, 'warning', `No empty pocket available for ${WORKSPACE_PANELS.find((panel) => panel.id === panelId)?.title ?? panelId}.`),
      }))
      return
    }
    get().addPanelAtCell(panelId, target.column, target.row)
  },

  hidePanel: (panelId) => {
    const layout = removePanel(get().layout, panelId)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
  },

  removeModule: (moduleId) => {
    const layout = cloneLayout(get().layout)
    layout.modules = layout.modules.filter((module) => module.id !== moduleId)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  moveModule: (moduleId, column, row) => {
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId)
    if (!module) return

    const originalColumn = module.column
    const originalRow = module.row
    const nextModule: WorkspaceGridModule = {
      ...module,
      column: Math.max(1, Math.round(column)),
      row: Math.max(1, Math.round(row)),
    }

    if (!canPlaceModule(layout, nextModule, moduleId)) {
      const collisions = collidingModules(layout, nextModule, moduleId)
      const displacedModule =
        collisions.find((entry) => moduleContainsCell(entry, nextModule.column, nextModule.row)) ??
        (collisions.length === 1 ? collisions[0] : null)

      if (!displacedModule) {
        return
      }
      const swappedIncomingModule: WorkspaceGridModule = {
        ...module,
        column: displacedModule.column,
        row: displacedModule.row,
      }
      const swappedModule: WorkspaceGridModule = {
        ...displacedModule,
        column: originalColumn,
        row: originalRow,
      }

      if (!canPlaceModuleAgainstModules(layout.modules, layout, swappedIncomingModule, [moduleId, displacedModule.id])) {
        return
      }
      if (!canPlaceModuleAgainstModules(layout.modules, layout, swappedModule, [moduleId, displacedModule.id])) {
        return
      }
      if (!modulesDoNotOverlap([swappedIncomingModule, swappedModule])) {
        return
      }

      layout.modules = layout.modules.map((entry) => {
        if (entry.id === moduleId) return swappedIncomingModule
        if (entry.id === displacedModule.id) return swappedModule
        return entry
      })
      const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
      persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
      set({ layout, pages })
      return
    }

    layout.modules = layout.modules.map((entry) => entry.id === moduleId ? nextModule : entry)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
  },

  resizeModule: (moduleId, column, row, width, height) => {
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId)
    if (!module) return

    const nextModule: WorkspaceGridModule = {
      ...module,
      column: Math.max(1, Math.round(column)),
      row: Math.max(1, Math.round(row)),
      width: Math.max(1, Math.round(width)),
      height: Math.max(1, Math.round(height)),
    }

    if (!canPlaceModule(layout, nextModule, moduleId)) {
      return
    }

    layout.modules = layout.modules.map((entry) => entry.id === moduleId ? nextModule : entry)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
  },

  detachPanel: (moduleId) => {
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId)
    if (!module) return
    module.detached = true
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
    void window.electron.workspaceDetachPanel?.({
      moduleId: module.id,
      panelId: module.panelId,
      title: module.title,
    })
  },

  redockPanel: (moduleId) => {
    void window.electron.workspaceRedockPanel?.(moduleId)
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId)
    if (!module) return
    const candidate = { ...module, detached: false }
    if (canPlaceModule(layout, candidate, module.id)) {
      module.detached = false
    } else {
      const target = firstFitForSize(layout, module.width, module.height)
      if (!target) {
        set((state) => ({
          notices: withNotices(state.notices, 'warning', `Re-dock stopped because no ${module.width}x${module.height} space is available for ${module.title ?? module.panelId}.`),
        }))
        return
      }
      module.column = target.column
      module.row = target.row
      module.detached = false
    }
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  handleDetachedWindowClosed: (moduleId) => {
    const layout = cloneLayout(get().layout)
    const module = layout.modules.find((entry) => entry.id === moduleId && entry.detached)
    if (!module) return
    const candidate = { ...module, detached: false }
    if (canPlaceModule(layout, candidate, module.id)) {
      module.detached = false
    } else {
      const target = firstFitForSize(layout, module.width, module.height)
      if (!target) {
        set((state) => ({
          notices: withNotices(state.notices, 'warning', `Window closed, but no ${module.width}x${module.height} space is available to re-dock ${module.title ?? module.panelId}.`),
        }))
        return
      }
      module.column = target.column
      module.row = target.row
      module.detached = false
    }
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({
      layout,
      pages,
      notices: withNotices(get().notices, 'info', `${module.title ?? WORKSPACE_PANELS.find((panel) => panel.id === module.panelId)?.title ?? module.panelId} window closed and returned to the grid.`),
    })
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  redockAllPanels: () => {
    const layout = cloneLayout(get().layout)
    const stranded: WorkspaceGridModule[] = []
    for (const module of getDetachedModules(layout)) {
      const target = firstFitForSize(layout, module.width, module.height)
      if (!target) {
        stranded.push(module)
        continue
      }
      const targetModule = layout.modules.find((entry) => entry.id === module.id)
      if (!targetModule) continue
      targetModule.column = target.column
      targetModule.row = target.row
      targetModule.detached = false
      void window.electron.workspaceRedockPanel?.(module.id)
    }
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set((state) => ({
      layout,
      pages,
      notices: stranded.length === 0
        ? state.notices
        : withNotices(state.notices, 'warning',
            `Re-dock stopped because the grid is full. ${stranded.length} detached module${stranded.length === 1 ? '' : 's'} remain outside the grid.`),
    }))
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  setGridSize: (rows, columns) => {
    const layout = cloneLayout(get().layout)
    const nextRows = clampGridSize(rows)
    const nextColumns = clampGridSize(columns)
    const invalidModules = layout.modules.filter((module) => (
      module.column + module.width - 1 > nextColumns ||
      module.row + module.height - 1 > nextRows
    ))

    if (invalidModules.length > 0) {
      set((state) => ({
        notices: withNotices(state.notices, 'warning', `Grid resize blocked because ${invalidModules.length} module${invalidModules.length === 1 ? '' : 's'} would no longer fit.`),
      }))
      return
    }

    layout.rows = nextRows
    layout.columns = nextColumns
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(get().activeLayoutId, layout, get().savedLayouts, pages, get().activePageId)
    set({ layout, pages })
  },

  createPage: (label) => {
    const trimmed = label?.trim()
    const pageLabel = trimmed || `Page ${get().pages.length + 1}`
    const syncedPages = updateActivePageLayout(get().pages, get().activePageId, get().layout)
    const layout = cloneLayout(DEFAULT_WORKSPACE_LAYOUT)
    const page = createWorkspacePage(pageLabel, layout)
    const pages = [...syncedPages, page]
    persist(null, layout, get().savedLayouts, pages, page.id)
    set({
      activeLayoutId: null,
      layout,
      pages,
      activePageId: page.id,
      pendingPlacement: null,
      notices: withNotices(get().notices, 'info', `Created workspace page "${page.label}".`),
    })
    void window.electron.workspaceSyncDetachedPanels?.([])
    return page.id
  },

  activatePage: (pageId) => {
    const page = get().pages.find((entry) => entry.id === pageId)
    if (!page) return
    const result = sanitizeLayout(page.layout, `Workspace page "${page.label}"`)
    const layout = cloneLayout(result.layout)
    const pages = get().pages.map((entry) => (
      entry.id === pageId ? { ...entry, layout } : entry
    ))
    persist(null, layout, get().savedLayouts, pages, pageId)
    set((state) => ({
      activeLayoutId: null,
      activePageId: pageId,
      layout,
      pages,
      pendingPlacement: null,
      notices: withNotices(state.notices, 'warning', ...result.diagnostics),
    }))
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  renamePage: (pageId, label) => {
    const trimmed = label.trim()
    if (!trimmed) return
    const pages = get().pages.map((page) => (
      page.id === pageId ? { ...page, label: trimmed } : page
    ))
    persist(get().activeLayoutId, get().layout, get().savedLayouts, pages, get().activePageId)
    set({ pages })
  },

  deletePage: (pageId) => {
    const currentPages = get().pages
    if (currentPages.length <= 1) {
      set((state) => ({
        notices: withNotices(state.notices, 'warning', 'Cannot delete the only workspace page.'),
      }))
      return
    }
    const pages = currentPages.filter((page) => page.id !== pageId)
    const activePageId = get().activePageId === pageId ? pages[0]?.id ?? null : get().activePageId
    const layout = cloneLayout(pages.find((page) => page.id === activePageId)?.layout ?? DEFAULT_WORKSPACE_LAYOUT)
    persist(null, layout, get().savedLayouts, pages, activePageId)
    set({
      activeLayoutId: null,
      activePageId,
      layout,
      pages,
      pendingPlacement: null,
    })
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  cyclePage: () => {
    const pages = get().pages
    if (pages.length <= 1) return
    const currentIndex = Math.max(0, pages.findIndex((page) => page.id === get().activePageId))
    const nextPage = pages[(currentIndex + 1) % pages.length]
    if (nextPage) get().activatePage(nextPage.id)
  },

  saveCurrentLayout: (label) => {
    const trimmed = label.trim()
    if (!trimmed) return null
    const savedLayout: WorkspaceSavedLayout = {
      id: `layout-${crypto.randomUUID()}`,
      label: trimmed,
      layout: cloneLayout(get().layout),
      createdAt: Date.now(),
    }
    const savedLayouts = [...get().savedLayouts, savedLayout]
    persist(savedLayout.id, get().layout, savedLayouts, get().pages, get().activePageId)
    set({ savedLayouts, activeLayoutId: savedLayout.id })
    return savedLayout.id
  },

  exportCurrentLayout: async (label) => {
    const fallbackLabel = get().activeLayoutId
      ? get().savedLayouts.find((savedLayout) => savedLayout.id === get().activeLayoutId)?.label
      : null
    const exportLabel = (label?.trim() || fallbackLabel || 'ARCOS Layout').trim()
    const result = await window.electron.layoutExport({
      label: exportLabel,
      layout: get().layout,
      exportedAt: new Date().toISOString(),
      product: 'ARCOS',
      version: 1,
    })
    if (!result.success) {
      set((state) => ({
        notices: withNotices(state.notices, 'error', result.error ?? 'Layout export failed.'),
      }))
      return false
    }
    return true
  },

  importLayout: async () => {
    const result = await window.electron.layoutImport()
    if (!result.success || !result.payload) {
      const error = result.error
      if (error) {
        set((state) => ({
          notices: withNotices(state.notices, 'error', error),
        }))
      }
      return false
    }

    const payload = result.payload
    const imported = payload.layout as Partial<WorkspaceLayout>
    const sanitized = sanitizeLayout({
      rows: imported.rows ?? DEFAULT_WORKSPACE_LAYOUT.rows,
      columns: imported.columns ?? DEFAULT_WORKSPACE_LAYOUT.columns,
      modules: imported.modules ?? [],
    }, `Imported layout "${payload.label}"`)

    const savedLayout: WorkspaceSavedLayout = {
      id: `layout-${crypto.randomUUID()}`,
      label: payload.label?.trim() || 'Imported Layout',
      layout: cloneLayout(sanitized.layout),
      createdAt: Date.now(),
    }
    const savedLayouts = [...get().savedLayouts, savedLayout]
    const pages = updateActivePageLayout(get().pages, get().activePageId, sanitized.layout)
    persist(savedLayout.id, sanitized.layout, savedLayouts, pages, get().activePageId)
    set((state) => ({
      activeLayoutId: savedLayout.id,
      layout: sanitized.layout,
      pages,
      savedLayouts,
      notices: withNotices(state.notices, 'warning', ...sanitized.diagnostics),
    }))
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(sanitized.layout))
    return true
  },

  activateSavedLayout: (layoutId) => {
    const savedLayout = get().savedLayouts.find((entry) => entry.id === layoutId)
    if (!savedLayout) return
    const result = sanitizeLayout(savedLayout.layout, `Saved layout "${savedLayout.label}"`)
    const layout = cloneLayout(result.layout)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(savedLayout.id, layout, get().savedLayouts, pages, get().activePageId)
    set((state) => ({
      activeLayoutId: savedLayout.id,
      layout,
      pages,
      notices: withNotices(state.notices, 'warning', ...result.diagnostics),
    }))
    void window.electron.workspaceSyncDetachedPanels?.(buildDetachedModulePayloads(layout))
  },

  renameSavedLayout: (layoutId, label) => {
    const trimmed = label.trim()
    if (!trimmed) return
    const savedLayouts = get().savedLayouts.map((savedLayout) => (
      savedLayout.id === layoutId ? { ...savedLayout, label: trimmed } : savedLayout
    ))
    persist(get().activeLayoutId, get().layout, savedLayouts, get().pages, get().activePageId)
    set({ savedLayouts })
  },

  duplicateSavedLayout: (layoutId) => {
    const savedLayout = get().savedLayouts.find((entry) => entry.id === layoutId)
    if (!savedLayout) return null
    const duplicate: WorkspaceSavedLayout = {
      ...savedLayout,
      id: `layout-${crypto.randomUUID()}`,
      label: `${savedLayout.label} Copy`,
      layout: cloneLayout(savedLayout.layout),
      createdAt: Date.now(),
    }
    const savedLayouts = [...get().savedLayouts, duplicate]
    persist(get().activeLayoutId, get().layout, savedLayouts, get().pages, get().activePageId)
    set({ savedLayouts })
    return duplicate.id
  },

  deleteSavedLayout: (layoutId) => {
    const savedLayouts = get().savedLayouts.filter((savedLayout) => savedLayout.id !== layoutId)
    const activeLayoutId = get().activeLayoutId === layoutId ? null : get().activeLayoutId
    persist(activeLayoutId, get().layout, savedLayouts, get().pages, get().activePageId)
    set({ savedLayouts, activeLayoutId })
  },

  resetWorkspace: () => {
    const layout = cloneLayout(DEFAULT_WORKSPACE_LAYOUT)
    const pages = updateActivePageLayout(get().pages, get().activePageId, layout)
    persist(null, layout, get().savedLayouts, pages, get().activePageId)
    set({
      activeLayoutId: null,
      layout,
      pages,
      pendingPlacement: null,
      notices: withNotices([], 'info', 'Workspace reset to an empty ARCOS grid.'),
    })
    void window.electron.workspaceSyncDetachedPanels?.([])
  },

  clearNotices: () => set({ notices: [] }),

  recordPanelFailure: (panelId) => {
    set((state) => ({
      notices: withNotices(state.notices, 'error', `${WORKSPACE_PANELS.find((panel) => panel.id === panelId)?.title ?? panelId} failed to initialize and was isolated.`),
    }))
  },
}))
