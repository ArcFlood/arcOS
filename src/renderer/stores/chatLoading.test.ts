import { expect, it, vi } from 'vitest'

const saved = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => void saved.set(key, value) })
let answerList = (_result: unknown) => {}
const list = vi.fn(() => new Promise((resolve) => { answerList = resolve }))
vi.stubGlobal('window', { electron: { db: { conversations: { list, save: vi.fn().mockResolvedValue({ success: true }) }, messages: { list: vi.fn().mockResolvedValue({ data: [] }) } } } })

const { useConversationStore } = await import('./conversationStore')

it('keeps a chat made while the saved chats are still loading', async () => {
  const loading = useConversationStore.getState().loadFromDb()
  const made = useConversationStore.getState().createConversation('Terminal 1')
  answerList({ success: true, data: [{ id: 'old', title: 'Old', created_at: 1, updated_at: 1, tags: '[]', total_cost: 0 }] })
  await loading
  const { conversations, openConversationIds, activeConversationId } = useConversationStore.getState()
  expect(conversations.map((conversation) => conversation.id)).toEqual([made, 'old'])
  expect(openConversationIds).toContain(made)
  expect(activeConversationId).toBe(made)
})
