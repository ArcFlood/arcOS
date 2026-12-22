import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import AssistantMessage from './AssistantMessage'
import type { Message } from '../../stores/types'

const reply: Message = { id: 'm', conversationId: 'c', role: 'assistant', content: 'Hello', model: 'ollama', modelLabel: 'qwen', cost: 0, timestamp: 0 }

it('saves a reply to learnings by a named control, and says when it is saved', async () => {
  const learningsSave = vi.fn(async () => ({ success: true }))
  Object.assign(window, { electron: { learningsSave } })
  render(<AssistantMessage message={reply} />)
  const save = screen.getByRole('button', { name: 'Save to learnings' })
  expect(save.getAttribute('title')).toBeNull()
  await act(async () => fireEvent.click(save))
  expect(learningsSave).toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Saved to learnings' })).toBe(save)
})

it('says when saving to learnings failed', async () => {
  Object.assign(window, { electron: { learningsSave: vi.fn(async () => ({ success: false, error: 'Vault is read-only' })) } })
  render(<AssistantMessage message={reply} />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save to learnings' })))
  expect(screen.getByText('Could not save: Vault is read-only')).toBeTruthy()
})

it('says when saving to learnings threw', async () => {
  Object.assign(window, { electron: { learningsSave: vi.fn(async () => { throw new Error('IPC closed') }) } })
  render(<AssistantMessage message={reply} />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save to learnings' })))
  expect(screen.getByText('Could not save: IPC closed')).toBeTruthy()
})

it('offers no save while the reply is still being written', () => {
  render(<AssistantMessage message={{ ...reply, isStreaming: true }} />)
  expect(screen.queryByRole('button', { name: /learnings/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Copy message' })).toBeTruthy()
})

it('keeps the code already on screen while a reply streams, instead of rebuilding it on every token', () => {
  const streaming = (content: string) => <AssistantMessage message={{ ...reply, content, isStreaming: true }} />
  const { container, rerender } = render(streaming('Run `npm test`'))
  const code = container.querySelector('code')
  rerender(streaming('Run `npm test` first'))
  expect(container.querySelector('code')).toBe(code)
})
