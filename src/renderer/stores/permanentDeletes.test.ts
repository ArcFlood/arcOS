import { beforeEach, expect, it, vi } from 'vitest'

const deleteConversation = vi.fn()
const clearSpending = vi.fn()
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
vi.stubGlobal('window', { electron: { db: { conversations: { delete: deleteConversation }, spending: { clear: clearSpending } } } })

const { useConversationStore } = await import('./conversationStore')
const { useCostStore } = await import('./costStore')

const refused = { success: false, permissionDenied: true, error: 'Writes are not allowed in readonly mode.' }
const conversation = { id: 'c1', title: 'Chat', messages: [] } as never
const record = { id: 's1', date: '2026-12-20', model: 'haiku', amount: 1 } as never

beforeEach(() => {
  useConversationStore.setState({ conversations: [conversation], openConversationIds: ['c1'], activeConversationId: 'c1' })
  useCostStore.setState({ records: [record] })
})

it('keeps a conversation on screen when the policy refuses to delete it', async () => {
  deleteConversation.mockResolvedValue(refused)
  expect(await useConversationStore.getState().deleteConversation('c1')).toEqual(refused)
  expect(useConversationStore.getState().conversations).toEqual([conversation])
  expect(useConversationStore.getState().activeConversationId).toBe('c1')
})

it('removes a conversation once it is deleted', async () => {
  deleteConversation.mockResolvedValue({ success: true })
  await useConversationStore.getState().deleteConversation('c1')
  expect(useConversationStore.getState().conversations).toEqual([])
  expect(useConversationStore.getState().activeConversationId).toBeNull()
})

it('keeps spending records on screen when the policy refuses to clear them', async () => {
  clearSpending.mockResolvedValue(refused)
  expect(await useCostStore.getState().clearRecords()).toEqual(refused)
  expect(useCostStore.getState().records).toEqual([record])
})

it('clears spending records once they are deleted', async () => {
  clearSpending.mockResolvedValue({ success: true })
  await useCostStore.getState().clearRecords()
  expect(useCostStore.getState().records).toEqual([])
})
