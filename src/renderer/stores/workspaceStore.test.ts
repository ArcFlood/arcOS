import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
vi.stubGlobal('window', { electron: { db: { conversations: { save: async () => {} } } } })

const { placementBlocker, useWorkspaceStore } = await import('./workspaceStore')
const { useConversationStore } = await import('./conversationStore')

describe('adding a module', () => {
  beforeEach(() => {
    useConversationStore.setState({ conversations: [] })
    useWorkspaceStore.setState({ layout: { rows: 2, columns: 2, modules: [] } })
  })

  it('explains why a module that is already open cannot be added', () => {
    useWorkspaceStore.getState().addPanelAtCell('routing', 1, 1)
    expect(placementBlocker(useWorkspaceStore.getState().layout, 'routing', 2, 1)).toBe('Already on this page')
    expect(placementBlocker(useWorkspaceStore.getState().layout, 'tools', 2, 1)).toBeNull()
  })

  it('explains how much room a larger module needs', () => {
    expect(placementBlocker(useWorkspaceStore.getState().layout, 'chat', 1, 2)).toBe('Needs 1 × 2 free cells (columns × rows)')
  })

  it('does not leave an empty conversation behind when a terminal does not fit', () => {
    useWorkspaceStore.getState().addPanelAtCell('chat', 1, 2)
    expect(useWorkspaceStore.getState().layout.modules).toHaveLength(0)
    expect(useConversationStore.getState().conversations).toHaveLength(0)
  })

  it('allows several terminals and opens the new one on its own conversation', () => {
    useWorkspaceStore.getState().addPanelAtCell('chat', 1, 1)
    useWorkspaceStore.getState().addPanelAtCell('chat', 2, 1)
    const { modules } = useWorkspaceStore.getState().layout
    expect(modules).toHaveLength(2)
    expect(modules[0].conversationId).not.toBe(modules[1].conversationId)
    expect(useConversationStore.getState().activeConversationId).toBe(modules[1].conversationId)
  })

  it('blocks occupied cells and the right edge, but not cells of a detached module', () => {
    useWorkspaceStore.getState().addPanelAtCell('routing', 1, 1)
    const { layout } = useWorkspaceStore.getState()
    expect(placementBlocker(layout, 'tools', 1, 1)).toMatch(/^Needs/)
    expect(placementBlocker(layout, 'tools', 3, 1)).toMatch(/^Needs/)
    const detached = { ...layout, modules: layout.modules.map((m) => ({ ...m, detached: true })) }
    expect(placementBlocker(detached, 'tools', 1, 1)).toBeNull()
  })
})

describe('notices', () => {
  const store = useWorkspaceStore.getState
  beforeEach(() => store().clearNotices())

  it('treats a created page as information', () => {
    store().createPage('Lab')
    expect(store().notices).toEqual([{ level: 'info', text: 'Created workspace page "Lab".' }])
  })

  it('treats a blocked action as a warning and a crashed panel as an error', () => {
    useWorkspaceStore.setState({ layout: { rows: 1, columns: 1, modules: [] } })
    store().addPanelAtCell('routing', 1, 1)
    store().showPanel('tools')
    store().recordPanelFailure('routing')
    expect(store().notices.map((notice) => notice.level)).toEqual(['warning', 'error'])
  })

  it('shows a repeated notice once, as the newest', () => {
    store().recordPanelFailure('routing')
    store().recordPanelFailure('tools')
    store().recordPanelFailure('routing')
    expect(store().notices).toHaveLength(2)
    expect(store().notices[1].text).toMatch(/^Routing/)
  })

  it('leaves nothing behind when cleared', () => {
    store().recordPanelFailure('routing')
    store().clearNotices()
    expect(store().notices).toEqual([])
  })
})
