import { beforeEach, expect, it, vi } from 'vitest'

const save = vi.fn(async (..._args: unknown[]) => ({ success: true }))
vi.stubGlobal('window', { electron: { db: { conversations: { save } } } })
vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })

import { useConversationStore } from './conversationStore'

const store = () => useConversationStore.getState()
let id = ''
beforeEach(() => {
  id = store().createConversation()
  save.mockClear()
})

it('saves a sent message in the same call as its conversation', () => {
  store().addMessage(id, { role: 'user', content: 'hi', model: null, cost: 0, timestamp: 1 })
  expect(save.mock.calls).toEqual([[expect.objectContaining({ id, title: 'hi' }), expect.objectContaining({ conversation_id: id, content: 'hi' })]])
})

it('saves a streamed answer only once it is finished, in the same call as its conversation', () => {
  const { id: messageId } = store().addMessage(id, { role: 'assistant', content: '', model: 'ollama', cost: 0, timestamp: 1, isStreaming: true })
  expect(save.mock.calls).toEqual([[expect.objectContaining({ id }), undefined]])
  save.mockClear()
  store().updateMessage(id, messageId, { content: 'answer', cost: 2, isStreaming: false })
  expect(save.mock.calls).toEqual([[expect.objectContaining({ id, total_cost: 2 }), expect.objectContaining({ id: messageId, content: 'answer' })]])
})
