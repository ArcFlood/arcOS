// Reads, checks and writes the saved workspace, and converts the old v2 layout to the new grid once.
// The only file that names the storage keys. The old key is only read, never written or removed.

import { COLUMNS, MIN_H, MIN_W, firstGap, fits, type Box } from './gridGeometry.ts'
import { WORKSPACE_PANELS } from './presets.ts'
import type { WorkspacePanelId } from './types'

/** Other windows watch this key to follow changes. */
export const WORKSPACE_KEY = 'arcos-workspace-v3'
const OLD_KEY = 'arcos-workspace-v2'
const OLD_DEFAULT_GRID = { columns: 4, rows: 3 }
/** Stored modules ending below this row count as damaged, so repair never walks millions of rows. */
const MAX_ROWS = 10_000

export interface DockModule extends Box {
  panelId: WorkspacePanelId
  title?: string
  conversationId?: string | null
  detached?: boolean
}

export interface DockPage {
  id: string
  label: string
  createdAt: number
  layout: { modules: DockModule[] }
}

export interface SavedWorkspace {
  version: 3
  activePageId: string | null
  activeLayoutId: string | null
  pages: DockPage[]
  savedLayouts: DockPage[]
}

export type LoadResult =
  | { status: 'empty' }
  | { status: 'unreadable'; reason: string }
  | { status: 'ok'; workspace: SavedWorkspace; converted: boolean; skipped: string[]; repaired: string[] }

interface Notes {
  skipped: string[]
  repaired: string[]
}

type Raw = Record<string, unknown>
type Place = Omit<Box, 'id'>
/** Turns a stored module's numbers into a place on the new grid, or null when they are damaged. */
type ToPlace = (module: Raw) => Place | null

const titles = new Map<string, string>(WORKSPACE_PANELS.map((panel) => [panel.id, panel.title]))
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
const isCount = (value: unknown): value is number => Number.isInteger(value)

/** Size of a new or repaired module, in cells. */
export function startSize(panelId: WorkspacePanelId): { w: number; h: number } {
  if (panelId === 'chat') return { w: 6, h: 21 }
  if (panelId === 'hestia') return { w: 12, h: 21 }
  return { w: 6, h: 11 }
}

/** Reads the saved workspace: the new data if present, otherwise the old data converted. Never writes. */
export function loadWorkspace(storage: Pick<Storage, 'getItem'>): LoadResult {
  try {
    const text = storage.getItem(WORKSPACE_KEY)
    const raw = text ?? storage.getItem(OLD_KEY)
    if (raw === null) return { status: 'empty' }
    return read(JSON.parse(raw), text === null)
  } catch (error) {
    return { status: 'unreadable', reason: error instanceof Error ? error.message : String(error) }
  }
}

/** Writes the workspace under the new key only. */
export function saveWorkspace(storage: Pick<Storage, 'setItem'>, workspace: SavedWorkspace): void {
  storage.setItem(WORKSPACE_KEY, JSON.stringify(workspace))
}

export type LayoutFileResult =
  | { status: 'unreadable'; label: string; reason: string }
  | { status: 'ok'; label: string; layout: { modules: DockModule[] }; skipped: string[]; repaired: string[] }

/**
 * Checks an imported layout file field by field. Version 1 files hold the old grid and are converted; version 2 files
 * hold the new one. Modules arrive docked and take no chat from the file, because chats are not part of it.
 */
export function readLayoutFile(file: unknown): LayoutFileResult {
  const fallback = 'Imported Layout'
  if (!isObject(file) || typeof file.version !== 'number' || (file.product !== undefined && file.product !== 'ARCOS')) {
    return { status: 'unreadable', label: fallback, reason: 'This is not an ARCOS layout file.' }
  }
  if (file.label !== undefined && typeof file.label !== 'string') return { status: 'unreadable', label: fallback, reason: 'The layout name is not text.' }
  const label = (typeof file.label === 'string' && file.label.trim()) || fallback
  if (file.version !== 1 && file.version !== 2) return { status: 'unreadable', label, reason: `Unknown layout file version ${String(file.version)}.` }
  const layout = isObject(file.layout) ? file.layout : {}
  if (!Array.isArray(layout.modules)) return { status: 'unreadable', label, reason: 'The file holds no list of modules.' }
  // The old app only ever wrote whole grid sizes from 1 to 8, so anything else means a damaged file.
  const badGrid = [layout.columns, layout.rows].some((size) => size !== undefined && !(isCount(size) && size >= 1 && size <= 8))
  if (file.version === 1 && badGrid) return { status: 'unreadable', label, reason: 'The old grid size is not a whole number from 1 to 8.' }
  const modules = (layout.modules as unknown[]).map((module) =>
    isObject(module) ? { ...module, detached: undefined, conversationId: undefined } : module,
  )
  const notes: Notes = { skipped: [], repaired: [] }
  const toPlace = file.version === 1 ? oldPlace(layout) : newPlace()
  return { status: 'ok', label, layout: { modules: readModules(modules, toPlace, `Layout file "${label}"`, notes) }, ...notes }
}

function read(root: unknown, old: boolean): LoadResult {
  if (!isObject(root)) return { status: 'unreadable', reason: 'The saved workspace is not an object.' }
  if (!old && root.version !== 3) return { status: 'unreadable', reason: `Unknown workspace version ${String(root.version)}.` }
  const notes: Notes = { skipped: [], repaired: [] }
  const toPlace = old ? oldPlace : newPlace
  const oneLayout = isObject(root.layout) ? [{ layout: root.layout }] : []
  const pageList = old && !(Array.isArray(root.pages) && root.pages.length > 0) ? oneLayout : root.pages
  const pages = readPages(pageList, 'Page', toPlace, notes)
  const savedLayouts = readPages(root.savedLayouts, 'Saved layout', toPlace, notes)
  if (pages.length === 0 && savedLayouts.length === 0) return { status: 'unreadable', reason: 'No page or saved layout could be read.' }
  if (pages.length === 0) pages.push({ id: 'page', label: 'Page 1', createdAt: 0, layout: { modules: [] } })
  const activePageId = pages.find((page) => page.id === root.activePageId)?.id ?? pages[0].id
  const activeLayoutId = savedLayouts.find((layout) => layout.id === root.activeLayoutId)?.id ?? null
  const workspace: SavedWorkspace = { version: 3, activePageId, activeLayoutId, pages, savedLayouts }
  return { status: 'ok', workspace, converted: old, ...notes }
}

/** Old grid: converts edges, not sizes, so neighbours still touch. Needs whole numbers inside the old grid. */
function oldPlace(layout: Raw): ToPlace {
  const columns = gridSize(layout.columns, OLD_DEFAULT_GRID.columns)
  const rows = gridSize(layout.rows, OLD_DEFAULT_GRID.rows)
  const totalRows = Math.max(32, 5 * rows)
  return ({ column, row, width, height }) => {
    if (!isCount(column) || !isCount(row) || !isCount(width) || !isCount(height)) return null
    if (column < 1 || row < 1 || width < 1 || height < 1 || column + width - 1 > columns || row + height - 1 > rows) return null
    const x = Math.round(((column - 1) * COLUMNS) / columns)
    const y = Math.round(((row - 1) * totalRows) / rows)
    return { x, y, w: Math.round(((column - 1 + width) * COLUMNS) / columns) - x, h: Math.round(((row - 1 + height) * totalRows) / rows) - y }
  }
}

function newPlace(): ToPlace {
  return ({ x, y, w, h }) =>
    isCount(x) && isCount(y) && isCount(w) && isCount(h) && x >= 0 && y >= 0 && w >= MIN_W && h >= MIN_H && x + w <= COLUMNS && y + h <= MAX_ROWS
      ? { x, y, w, h }
      : null
}

/** The old store clamped grid sizes to 1 to 8 and used its default when one was missing. */
function gridSize(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(1, Math.min(8, Math.round(value))) : fallback
}

function readPages(list: unknown, kind: 'Page' | 'Saved layout', toPlace: (layout: Raw) => ToPlace, notes: Notes): DockPage[] {
  if (!Array.isArray(list)) {
    if (list !== undefined) notes.skipped.push(`The ${kind === 'Page' ? 'pages' : 'saved layouts'} could not be read.`)
    return []
  }
  const ids = new Set<string>()
  const pages: DockPage[] = []
  list.forEach((page: unknown, index) => {
    if (!isObject(page)) {
      notes.skipped.push(`${kind} ${index + 1} could not be read.`)
      return
    }
    const label = typeof page.label === 'string' && page.label.trim() ? page.label : `${kind === 'Page' ? 'Page' : 'Layout'} ${index + 1}`
    const layout = isObject(page.layout) ? page.layout : {}
    pages.push({
      id: uniqueId(page.id, ids, kind === 'Page' ? 'page' : 'layout'),
      label,
      createdAt: typeof page.createdAt === 'number' && Number.isFinite(page.createdAt) ? page.createdAt : 0,
      layout: { modules: readModules(layout.modules, toPlace(layout), `${kind} "${label}"`, notes) },
    })
  })
  return pages
}

/**
 * Keeps every module of a known type. Sound modules keep their place; damaged or overlapping ones get their
 * starting size in the first gap, after every sound one is placed. Unknown types and second copies are left out;
 * of two copies, a sound one wins over an earlier damaged one.
 */
function readModules(list: unknown, toPlace: ToPlace, scope: string, notes: Notes): DockModule[] {
  if (!Array.isArray(list)) {
    notes.skipped.push(`${scope}: its modules could not be read.`)
    return []
  }
  const ids = new Set<string>()
  const kept = new Map<string, number>()
  const docked: Box[] = []
  const entries: { module: DockModule; place: Place | null }[] = []
  for (const raw of list as unknown[]) {
    if (!isObject(raw) || typeof raw.panelId !== 'string') {
      notes.skipped.push(`${scope}: left out an unreadable module.`)
      continue
    }
    const title = titles.get(raw.panelId)
    if (!title) {
      notes.skipped.push(`${scope}: left out a module of unknown type "${raw.panelId}".`)
      continue
    }
    const detached = typeof raw.detached === 'boolean' && raw.detached
    let place = toPlace(raw)
    if (place && !detached && !fits(docked, { id: '', ...place })) place = null
    const earlier = raw.panelId === 'chat' ? undefined : kept.get(raw.panelId)
    if (earlier !== undefined) {
      notes.skipped.push(`${scope}: left out a second ${title} module.`)
      if (entries[earlier].place || !place) continue
    }
    if (raw.title !== undefined && typeof raw.title !== 'string') notes.repaired.push(`${scope}: left out the unreadable title of a ${title} module.`)
    const module: DockModule = {
      id: uniqueId(raw.id, ids, 'module'),
      panelId: raw.panelId as WorkspacePanelId,
      x: 0,
      y: 0,
      w: 0,
      h: 0,
      ...(typeof raw.title === 'string' && { title: raw.title }),
      ...((typeof raw.conversationId === 'string' || raw.conversationId === null) && { conversationId: raw.conversationId }),
      ...(typeof raw.detached === 'boolean' && { detached: raw.detached }),
    }
    if (place && !detached) docked.push({ id: module.id, ...place })
    if (earlier !== undefined) entries[earlier] = { module, place }
    else kept.set(module.panelId, entries.push({ module, place }) - 1)
  }
  return entries.map(({ module, place }) => {
    if (place) return { ...module, ...place }
    const { w, h } = startSize(module.panelId)
    const repaired = { ...module, ...firstGap(docked, w, h), w, h }
    if (!module.detached) docked.push(repaired)
    notes.repaired.push(`${scope}: moved a damaged ${titles.get(module.panelId)} module to a free place.`)
    return repaired
  })
}

/** Keeps a stored id unless it is missing or already used here; then adds a number. */
function uniqueId(wanted: unknown, used: Set<string>, fallback: string): string {
  const base = typeof wanted === 'string' && wanted ? wanted : fallback
  let id = base
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`
  used.add(id)
  return id
}
