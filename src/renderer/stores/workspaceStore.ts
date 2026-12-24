import { create } from 'zustand'
import { useConversationStore } from './conversationStore'
import { DEFAULT_WORKSPACE_LAYOUT, WORKSPACE_PANELS } from '../workspace/presets'
import { COLUMNS, firstGap, fits, push, type Box } from '../workspace/gridGeometry'
import { WORKSPACE_KEY, cut, loadWorkspace, readLayoutFile, saveWorkspace, startSize } from '../workspace/layoutStorage'
import { addStep, undoLayout, undoStep, type UndoStep } from '../workspace/undo'
import {
  WorkspaceGridModule,
  WorkspaceLayout,
  WorkspacePage,
  WorkspacePanelId,
  WorkspaceSavedLayout,
} from '../workspace/types'

interface WorkspaceNotice {
  level: 'info' | 'warning' | 'error'
  text: string
}

interface WorkspaceStore {
  activeLayoutId: string | null
  layout: WorkspaceLayout
  pages: WorkspacePage[]
  activePageId: string | null
  savedLayouts: WorkspaceSavedLayout[]
  /** The module just added, which the page scrolls to. */
  revealModuleId: string | null
  notices: WorkspaceNotice[]
  /** Why the saved workspace could not be read. Nothing is saved while this is set. */
  unreadable: string | null
  /** Layout changes that can be undone, by page id. Kept until the app closes, never saved. */
  undoSteps: Record<string, UndoStep[]>
  /** True in a detached window: it follows the main window's saved workspace and re-reads it before each change. */
  following: boolean
  /** False until the saved workspace has been read: until then the layout is only the default. */
  hydrated: boolean
  /** Takes back the current page's last move, resize, swap, Tidy, or added or removed module other than a Terminal. */
  undo: () => void
  /** Reads the saved workspace; also the Try again of an unreadable one. */
  hydrate: () => void
  /** Replaces an unreadable saved workspace with one empty page. */
  startEmpty: () => void
  /** Adds a Terminal in the first gap that fits, otherwise at the bottom, and returns its module id. */
  createTerminal: () => string
  renameModule: (moduleId: string, title: string) => void
  setModuleConversation: (moduleId: string, conversationId: string | null) => void
  /** Adds a module in the first gap, or at `at` on empty space, moving any module in the way down. */
  showPanel: (panelId: WorkspacePanelId, at?: { x: number; y: number }) => void
  hidePanel: (panelId: WorkspacePanelId) => void
  removeModule: (moduleId: string) => void
  /**
   * Gives modules the places and sizes of the boxes with the same id, as computed by gridGeometry. Returns false when
   * it did not, because another window had moved this page's modules since the boxes were computed.
   */
  arrangeModules: (boxes: Box[]) => boolean
  detachPanel: (moduleId: string) => void
  redockPanel: (moduleId: string) => void
  handleDetachedWindowClosed: (moduleId: string) => void
  redockAllPanels: () => void
  createPage: (label?: string) => string
  activatePage: (pageId: string) => void
  renamePage: (pageId: string, label: string) => void
  deletePage: (pageId: string) => void
  cyclePage: () => void
  saveCurrentLayout: (label: string) => string | null
  exportCurrentLayout: (label?: string) => Promise<boolean>
  /** Reads a layout file and, if `confirmReplace` agrees, replaces the current page with it. */
  importLayout: (confirmReplace: (label: string) => boolean) => Promise<boolean>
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

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values)]
}

/** Adds notices. A repeated one moves to the end instead of showing twice. */
function withNotices(existing: WorkspaceNotice[], level: WorkspaceNotice['level'], ...texts: string[]): WorkspaceNotice[] {
  const added = uniqueStrings(texts)
  return [...existing.filter((notice) => !added.includes(notice.text)), ...added.map((text) => ({ level, text }))]
}

const dockedModules = (layout: WorkspaceLayout) => layout.modules.filter((module) => !module.detached)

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

/** Adds a module at its starting size at `at`, moving any module in the way down, or else in the first gap that fits, otherwise at the bottom. Never fails. */
function addModule(layout: WorkspaceLayout, panelId: WorkspacePanelId, at?: { x: number; y: number }, withChat = true): WorkspaceLayout {
  const title = panelId === 'chat' ? nextTerminalTitle(layout) : undefined
  const conversationId = title && withChat ? useConversationStore.getState().createConversation(title) : undefined
  if (conversationId) useConversationStore.getState().setActiveConversation(conversationId)
  const { w, h } = startSize(panelId)
  const place = at ? { x: Math.min(Math.max(at.x, 0), COLUMNS - w), y: Math.max(at.y, 0) } : firstGap(dockedModules(layout), w, h)
  const module: WorkspaceGridModule = { id: crypto.randomUUID(), panelId, title, conversationId, detached: false, ...place, w, h }
  const modules = [...cloneLayout(layout).modules, module]
  const moved = new Map(push(modules.filter((entry) => !entry.detached), module).map((entry) => [entry.id, entry]))
  return { modules: modules.map((entry) => moved.get(entry.id) ?? entry) }
}

/** Docks a module in its old place if free, otherwise the first gap, otherwise the bottom. Never moves another module. */
function dockModule(layout: WorkspaceLayout, moduleId: string): WorkspaceLayout {
  const module = layout.modules.find((entry) => entry.id === moduleId)
  if (!module) return layout
  const others = dockedModules(layout).filter((entry) => entry.id !== moduleId)
  const place = fits(others, module) ? {} : firstGap(others, module.w, module.h)
  return { modules: layout.modules.map((entry) => (entry.id === moduleId ? { ...entry, ...place, detached: false } : entry)) }
}

function getDetachedModules(layout: WorkspaceLayout): WorkspaceGridModule[] {
  return layout.modules.filter((module) => module.detached)
}

function removePanel(layout: WorkspaceLayout, panelId: WorkspacePanelId): WorkspaceLayout {
  const next = cloneLayout(layout)
  next.modules = next.modules.filter((module) => module.panelId !== panelId)
  return next
}

const DEFAULT_WORKSPACE_PAGE = createWorkspacePage('Page 1', DEFAULT_WORKSPACE_LAYOUT)

export const useWorkspaceStore = create<WorkspaceStore>((set, get) => {
  /** The saved workspace text as this window last read or wrote it. */
  let lastSaved: string | null = null
  /** The current page's docked places, which a drag is computed from. */
  const places = () => JSON.stringify([get().activePageId, dockedModules(get().layout).map(({ id, x, y, w, h }) => [id, x, y, w, h])])
  /** Re-reads the saved workspace if another window wrote it since; returns whether that moved the current page's modules. */
  const refresh = () => {
    if (!get().following && localStorage.getItem(WORKSPACE_KEY) === lastSaved) return false
    const before = places()
    get().hydrate()
    return places() !== before
  }
  /** Applies a change and writes the whole workspace. */
  const save = (patch: Partial<WorkspaceStore>) => {
    // While the saved workspace is unreadable, only Start empty may change it, so no edit is silently lost.
    if (get().unreadable !== null && patch.unreadable !== null) return
    set(patch)
    const { activeLayoutId, activePageId, pages, savedLayouts } = get()
    lastSaved = saveWorkspace(localStorage, { version: 3, activeLayoutId, activePageId, pages, savedLayouts })
  }
  /** Replaces the current page's layout and saves it. */
  const saveLayout = (layout: WorkspaceLayout, patch: Partial<WorkspaceStore> = {}) =>
    save({ layout, pages: updateActivePageLayout(get().pages, get().activePageId, layout), ...patch })
  /** Patch that sets the current page's undo steps. */
  const setSteps = (steps: UndoStep[]): Partial<WorkspaceStore> => {
    const { activePageId, undoSteps } = get()
    return activePageId ? { undoSteps: { ...undoSteps, [activePageId]: steps } } : {}
  }
  /** Patch that records the change from the current layout to `after` as an undo step, if undo covers it. */
  const remember = (after: WorkspaceLayout): Partial<WorkspaceStore> => {
    const step = undoStep(get().layout, after)
    return step ? setSteps(addStep(get().undoSteps[get().activePageId ?? ''] ?? [], step)) : {}
  }
  const add = (panelId: WorkspacePanelId, at?: { x: number; y: number }) => {
    // While unreadable, save drops the module, so it gets no Terminal chat either.
    const layout = addModule(get().layout, panelId, at, get().unreadable === null)
    const id = layout.modules[layout.modules.length - 1].id
    saveLayout(layout, { revealModuleId: id, ...remember(layout) })
    return id
  }

  const store: WorkspaceStore = {
    activeLayoutId: null,
    layout: cloneLayout(DEFAULT_WORKSPACE_LAYOUT),
    pages: [DEFAULT_WORKSPACE_PAGE],
    activePageId: DEFAULT_WORKSPACE_PAGE.id,
    savedLayouts: [],
    revealModuleId: null,
    notices: [],
    unreadable: null,
    undoSteps: {},
    following: false,
    hydrated: false,

    undo: () => {
      const steps = get().undoSteps[get().activePageId ?? ''] ?? []
      const step = steps[steps.length - 1]
      if (!step) return
      const layout = undoLayout(get().layout, step)
      saveLayout(layout, setSteps(steps.slice(0, -1)))
    },

    hydrate: () => {
      lastSaved = localStorage.getItem(WORKSPACE_KEY)
      const result = loadWorkspace(localStorage)
      if (result.status === 'empty') {
        set({ unreadable: null, hydrated: true })
        return
      }
      if (result.status === 'unreadable') {
        const page = createWorkspacePage('Page 1', DEFAULT_WORKSPACE_LAYOUT)
        set({
          hydrated: true,
          unreadable: result.reason,
          activeLayoutId: null,
          layout: cloneLayout(DEFAULT_WORKSPACE_LAYOUT),
          pages: [page],
          activePageId: page.id,
          savedLayouts: [],
        })
        return
      }
      const { workspace, converted, skipped, repaired } = result
      const layout = cloneLayout(workspace.pages.find((page) => page.id === workspace.activePageId)?.layout ?? DEFAULT_WORKSPACE_LAYOUT)
      const loaded = withNotices([], 'warning', ...skipped, ...repaired)
      const { hydrated, notices } = get()
      set({
        hydrated: true,
        unreadable: null,
        activeLayoutId: workspace.activeLayoutId,
        layout,
        pages: workspace.pages,
        activePageId: workspace.activePageId,
        savedLayouts: workspace.savedLayouts,
        // Reading again after another window saved keeps what is shown, and adds only notices not shown yet.
        notices: hydrated ? [...notices, ...loaded.filter((notice) => !notices.some((shown) => shown.text === notice.text))] : loaded,
      })
      // Converting once: later starts read the new key. The old key is never written.
      if (converted) lastSaved = saveWorkspace(localStorage, workspace)
    },

    startEmpty: () => {
      const page = createWorkspacePage('Page 1', DEFAULT_WORKSPACE_LAYOUT)
      save({ unreadable: null, activeLayoutId: null, layout: cloneLayout(page.layout), pages: [page], activePageId: page.id, savedLayouts: [] })
    },

    createTerminal: () => add('chat'),

    renameModule: (moduleId, title) => {
      const trimmed = cut(title)
      const layout = cloneLayout(get().layout)
      const module = layout.modules.find((entry) => entry.id === moduleId)
      if (!module) return
      module.title = trimmed.length > 0 ? trimmed : (module.panelId === 'chat' ? nextTerminalTitle(layout) : undefined)
      saveLayout(layout)
    },

    setModuleConversation: (moduleId, conversationId) => {
      const layout = cloneLayout(get().layout)
      const module = layout.modules.find((entry) => entry.id === moduleId)
      if (!module) return
      module.conversationId = conversationId
      saveLayout(layout)
    },

    showPanel: (panelId, at) => {
      // Every module but a Terminal is allowed once per page.
      if (panelId !== 'chat' && get().layout.modules.some((module) => module.panelId === panelId)) return
      add(panelId, at)
    },

    hidePanel: (panelId) => {
      const layout = removePanel(get().layout, panelId)
      saveLayout(layout, remember(layout))
    },

    removeModule: (moduleId) => {
      const layout = { modules: get().layout.modules.filter((module) => module.id !== moduleId) }
      saveLayout(layout, remember(layout))
    },

    arrangeModules: (boxes) => {
      const byId = new Map(boxes.map((box) => [box.id, box]))
      const layout = {
        modules: get().layout.modules.map((module) => {
          const box = byId.get(module.id)
          return box ? { ...module, x: box.x, y: box.y, w: box.w, h: box.h } : module
        }),
      }
      saveLayout(layout, remember(layout))
      return get().layout === layout
    },

    detachPanel: (moduleId) => {
      const module = get().layout.modules.find((entry) => entry.id === moduleId)
      if (!module) return
      saveLayout({ modules: get().layout.modules.map((entry) => (entry.id === moduleId ? { ...entry, detached: true } : entry)) })
      void window.electron.workspaceDetachPanel?.({
        moduleId: module.id,
        panelId: module.panelId,
        title: module.title,
      })
    },

    redockPanel: (moduleId) => {
      void window.electron.workspaceRedockPanel?.(moduleId)
      if (!get().layout.modules.some((entry) => entry.id === moduleId)) return
      const layout = dockModule(get().layout, moduleId)
      saveLayout(layout)
    },

    handleDetachedWindowClosed: (moduleId) => {
      const module = get().layout.modules.find((entry) => entry.id === moduleId && entry.detached)
      if (!module) return
      const layout = dockModule(get().layout, moduleId)
      saveLayout(layout, {
        notices: withNotices(get().notices, 'info', `${module.title ?? WORKSPACE_PANELS.find((panel) => panel.id === module.panelId)?.title ?? module.panelId} window closed and returned to the grid.`),
      })
    },

    redockAllPanels: () => {
      const detached = getDetachedModules(get().layout)
      const layout = detached.reduce((next, module) => dockModule(next, module.id), get().layout)
      detached.forEach((module) => void window.electron.workspaceRedockPanel?.(module.id))
      saveLayout(layout)
    },

    createPage: (label) => {
      const trimmed = label?.trim()
      const pageLabel = trimmed || `Page ${get().pages.length + 1}`
      const syncedPages = updateActivePageLayout(get().pages, get().activePageId, get().layout)
      const layout = cloneLayout(DEFAULT_WORKSPACE_LAYOUT)
      const page = createWorkspacePage(pageLabel, layout)
      save({
        activeLayoutId: null,
        layout,
        pages: [...syncedPages, page],
        activePageId: page.id,
        notices: withNotices(get().notices, 'info', `Created workspace page "${page.label}".`),
      })
      return page.id
    },

    activatePage: (pageId) => {
      const page = get().pages.find((entry) => entry.id === pageId)
      if (!page) return
      const layout = cloneLayout(page.layout)
      save({ activeLayoutId: null, activePageId: pageId, layout })
    },

    renamePage: (pageId, label) => {
      const trimmed = cut(label)
      if (!trimmed) return
      save({ pages: get().pages.map((page) => (page.id === pageId ? { ...page, label: trimmed } : page)) })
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
      save({ activeLayoutId: null, activePageId, layout, pages })
    },

    cyclePage: () => {
      const pages = get().pages
      if (pages.length <= 1) return
      const currentIndex = Math.max(0, pages.findIndex((page) => page.id === get().activePageId))
      const nextPage = pages[(currentIndex + 1) % pages.length]
      if (nextPage) get().activatePage(nextPage.id)
    },

    saveCurrentLayout: (label) => {
      const trimmed = cut(label)
      if (!trimmed) return null
      const savedLayout: WorkspaceSavedLayout = {
        id: `layout-${crypto.randomUUID()}`,
        label: trimmed,
        layout: cloneLayout(get().layout),
        createdAt: Date.now(),
      }
      save({ savedLayouts: [...get().savedLayouts, savedLayout], activeLayoutId: savedLayout.id })
      return savedLayout.id
    },

    exportCurrentLayout: async (label) => {
      const fallbackLabel = get().activeLayoutId
        ? get().savedLayouts.find((savedLayout) => savedLayout.id === get().activeLayoutId)?.label
        : null
      const exportLabel = (label?.trim() || fallbackLabel || 'arcRelay Layout').trim()
      const result = await window.electron.layoutExport({
        label: exportLabel,
        layout: get().layout,
        exportedAt: new Date().toISOString(),
        product: 'arcRelay',
        // Version 2 holds the 24-column grid; version 1 files hold the old rows and columns.
        version: 2,
      })
      if (!result.success) {
        set((state) => ({
          notices: withNotices(state.notices, 'error', result.error ?? 'Layout export failed.'),
        }))
        return false
      }
      return true
    },

    importLayout: async (confirmReplace) => {
      if (get().unreadable !== null) return false
      const result = await window.electron.layoutImport()
      if (!result.success) {
        const error = result.error
        if (error) {
          set((state) => ({
            notices: withNotices(state.notices, 'error', error),
          }))
        }
        return false
      }

      const read = readLayoutFile(result.payload)
      const label = read.label
      if (read.status !== 'ok') {
        set((state) => ({ notices: withNotices(state.notices, 'error', `Layout "${label}" could not be read: ${read.reason}`) }))
        return false
      }
      if (!confirmReplace(label)) return false
      // Another window may have saved while the file was picked or the question was open.
      refresh()
      // Chats are not part of the file, so each Terminal starts a new one.
      const layout = {
        modules: read.layout.modules.map((module) => ({
          ...module,
          id: crypto.randomUUID(),
          ...(module.panelId === 'chat' && { conversationId: useConversationStore.getState().createConversation(module.title ?? 'Terminal') }),
        })),
      }
      const savedLayout: WorkspaceSavedLayout = { id: `layout-${crypto.randomUUID()}`, label, layout: cloneLayout(layout), createdAt: Date.now() }
      saveLayout(layout, {
        activeLayoutId: savedLayout.id,
        savedLayouts: [...get().savedLayouts, savedLayout],
        notices: withNotices(get().notices, 'warning', ...read.skipped, ...read.repaired),
        ...setSteps([]),
      })
      return true
    },

    activateSavedLayout: (layoutId) => {
      const savedLayout = get().savedLayouts.find((entry) => entry.id === layoutId)
      if (!savedLayout) return
      const chats = new Set(useConversationStore.getState().conversations.map((conversation) => conversation.id))
      // A chat deleted since the layout was saved is unlinked, so its Terminal starts a new one instead of losing messages.
      const layout = {
        modules: cloneLayout(savedLayout.layout).modules.map((module) => (
          module.conversationId && !chats.has(module.conversationId) ? { ...module, conversationId: null } : module
        )),
      }
      saveLayout(layout, { activeLayoutId: savedLayout.id, ...setSteps([]) })
    },

    renameSavedLayout: (layoutId, label) => {
      const trimmed = cut(label)
      if (!trimmed) return
      save({ savedLayouts: get().savedLayouts.map((savedLayout) => (savedLayout.id === layoutId ? { ...savedLayout, label: trimmed } : savedLayout)) })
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
      save({ savedLayouts: [...get().savedLayouts, duplicate] })
      return duplicate.id
    },

    deleteSavedLayout: (layoutId) => {
      const savedLayouts = get().savedLayouts.filter((savedLayout) => savedLayout.id !== layoutId)
      const activeLayoutId = get().activeLayoutId === layoutId ? null : get().activeLayoutId
      save({ savedLayouts, activeLayoutId })
    },

    resetWorkspace: () => {
      saveLayout(cloneLayout(DEFAULT_WORKSPACE_LAYOUT), {
        activeLayoutId: null,
        notices: withNotices([], 'info', 'Workspace reset to an empty arcRelay grid.'),
        ...setSteps([]),
      })
    },

    clearNotices: () => set({ notices: [] }),

    recordPanelFailure: (panelId) => {
      set((state) => ({
        notices: withNotices(state.notices, 'error', `${WORKSPACE_PANELS.find((panel) => panel.id === panelId)?.title ?? panelId} failed to initialize and was isolated.`),
      }))
    },
  }

  // Every window re-reads the saved workspace before each change if another window wrote it since, so it never
  // saves an old copy over a newer one. A detached window re-reads it every time.
  return Object.fromEntries(Object.entries(store).map(([name, value]) => [name, typeof value === 'function' && name !== 'hydrate'
    ? (...args: unknown[]) => {
        // A drop is computed from the places at its start; if they changed, it is dropped, as any layout change cancels a drag.
        if (refresh() && name === 'arrangeModules') return false
        return (value as (...args: unknown[]) => unknown)(...args)
      }
    : value])) as unknown as WorkspaceStore
})
