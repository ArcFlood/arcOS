// Reads, checks and writes Hestia's widget layout, on the workspace grid engine with its own 12 columns.
// The old v5 key is only read and converted once: columns × 3, rows × 4, so each widget keeps its size.

import { push, type Box } from './gridGeometry.ts'

const KEY = 'arcos-hestia-widgets-v6'
const OLD_KEY = 'arcos-hestia-widget-settings-v5'
export const HESTIA_COLUMNS = 12
export const HESTIA_ROW_PX = 23
/** One cell of the old 4-column grid. */
const MIN_W = 3
const MIN_H = 4
/** For the grid engine's drag. */
export const HESTIA_GRID = { columns: HESTIA_COLUMNS, minW: MIN_W, minH: MIN_H }
/** Saved numbers beyond this are damaged: no one drags a widget thousands of pixels. */
const MAX_CELLS = 200

export const WIDGET_IDS = ['cpu', 'memory', 'disk', 'disk-usage', 'cpu-cores', 'top-processes', 'network', 'sensors', 'uptime'] as const
export type HestiaWidgetId = (typeof WIDGET_IDS)[number]
export type HestiaWidgetRect = Omit<Box, 'id'>

export interface HestiaSettings {
  order: HestiaWidgetId[]
  hidden: HestiaWidgetId[]
  visibleSensorIds: string[]
  layout: Record<HestiaWidgetId, HestiaWidgetRect>
}

const DEFAULT_LAYOUT: Record<HestiaWidgetId, HestiaWidgetRect> = {
  cpu: { x: 0, y: 0, w: 3, h: 8 },
  memory: { x: 3, y: 0, w: 3, h: 8 },
  disk: { x: 6, y: 0, w: 3, h: 8 },
  'disk-usage': { x: 9, y: 0, w: 3, h: 8 },
  'cpu-cores': { x: 0, y: 8, w: 6, h: 12 },
  'top-processes': { x: 6, y: 8, w: 6, h: 12 },
  network: { x: 0, y: 20, w: 6, h: 12 },
  sensors: { x: 6, y: 20, w: 6, h: 16 },
  uptime: { x: 0, y: 32, w: 6, h: 8 },
}

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)
const isWidget = (id: unknown): id is HestiaWidgetId => WIDGET_IDS.includes(id as HestiaWidgetId)

const clamp = ({ x, y, w, h }: HestiaWidgetRect): HestiaWidgetRect => {
  const width = Math.min(Math.max(w, MIN_W), HESTIA_COLUMNS)
  return { x: Math.min(Math.max(x, 0), HESTIA_COLUMNS - width), y: Math.max(y, 0), w: width, h: Math.max(h, MIN_H) }
}

/** Visible widgets in order, as boxes. Hidden widgets take no space. */
export function visibleBoxes(settings: HestiaSettings): Box[] {
  return settings.order.filter((id) => !settings.hidden.includes(id)).map((id) => ({ id, ...settings.layout[id] }))
}

/** Puts the given boxes' places into the layout. */
export function withBoxes(settings: HestiaSettings, boxes: Box[]): HestiaSettings {
  return { ...settings, layout: { ...settings.layout, ...Object.fromEntries(boxes.map(({ id, ...rect }) => [id, rect])) } }
}

/** Reads the saved widgets, or converts the old ones. Never writes. Damaged entries get their starting place. */
export function loadHestiaSettings(storage: Pick<Storage, 'getItem'>): HestiaSettings {
  const text = storage.getItem(KEY)
  // Old cells are 3 columns by 4 rows of the new grid.
  const [sx, sy] = text === null ? [3, 4] : [1, 1]
  let raw: unknown = null
  try {
    raw = JSON.parse(text ?? storage.getItem(OLD_KEY) ?? 'null')
  } catch {
    raw = null
  }
  const saved = isObject(raw) ? raw : {}
  const order = [...(Array.isArray(saved.order) ? saved.order.filter(isWidget) : []), ...WIDGET_IDS].filter((id, i, all) => all.indexOf(id) === i)
  const hidden = Array.isArray(saved.hidden) ? saved.hidden.filter(isWidget) : []
  const visibleSensorIds = Array.isArray(saved.visibleSensorIds) ? saved.visibleSensorIds.filter((id): id is string => typeof id === 'string') : []
  const rects = isObject(saved.layout) ? saved.layout : {}
  const layout = Object.fromEntries(WIDGET_IDS.map((id) => {
    const rect = rects[id]
    const valid = isObject(rect) && [rect.x, rect.y, rect.w, rect.h].every((n) => Number.isInteger(n) && Math.abs(n as number) <= MAX_CELLS)
    return [id, valid ? clamp({ x: rect.x as number * sx, y: rect.y as number * sy, w: rect.w as number * sx, h: rect.h as number * sy }) : DEFAULT_LAYOUT[id]]
  })) as Record<HestiaWidgetId, HestiaWidgetRect>
  const settings: HestiaSettings = { order, hidden, visibleSensorIds, layout }
  // Overlapping widgets move down, later ones first, and none is dropped.
  const boxes = visibleBoxes(settings)
  const top = [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)[0]
  return top ? withBoxes(settings, push(boxes, top)) : settings
}

export function saveHestiaSettings(storage: Pick<Storage, 'setItem'>, settings: HestiaSettings): void {
  storage.setItem(KEY, JSON.stringify(settings))
}
