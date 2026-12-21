import { act, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import WeeklyDigest from './WeeklyDigest'
import { useConversationStore } from '../../stores/conversationStore'
import { useCostStore } from '../../stores/costStore'
import type { Conversation, Message } from '../../stores/types'

// Sunday 20 December 2026, so this week began on Monday 14 December.
const NOW = new Date(2026, 11, 20, 15, 0)
const at = (day: number) => new Date(2026, 11, day, 12, 0).getTime()

const message = (timestamp: number, role: Message['role'] = 'user'): Message => ({ id: crypto.randomUUID(), conversationId: 'c', role, content: 'hi', model: null, cost: 0, timestamp })
const conversation = (messages: Message[]): Conversation => ({ id: crypto.randomUUID(), title: 't', createdAt: 0, updatedAt: 0, tags: [], totalCost: 0, messages, status: 'idle' } as unknown as Conversation)

const sessionList = vi.fn(async () => ({ success: true, sessions: [{ date: '2026-12-20', path: 'a', filename: 'a' }, { date: '2026-12-14', path: 'b', filename: 'b' }, { date: '2026-12-13', path: 'c', filename: 'c' }] }))

const card = (label: string) => screen.getByText(label).parentElement as HTMLElement

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  Object.assign(window, { electron: { sessionList } })
  useCostStore.setState({ records: [] })
  useConversationStore.setState({ conversations: [], activeConversationId: null })
})

afterEach(() => vi.useRealTimers())

it('counts spend, chats, messages and sessions from this calendar week only', async () => {
  useCostStore.setState({ records: [
    { id: 'a', date: '2026-12-14', model: 'haiku', amount: 1 },
    { id: 'b', date: '2026-12-13', model: 'haiku', amount: 5 },
  ] })
  useConversationStore.setState({ conversations: [
    conversation([message(at(10)), message(at(15)), message(at(16), 'assistant'), message(at(16), 'system')]),
    conversation([message(at(8))]),
  ] })
  render(<WeeklyDigest onDismiss={() => {}} />)
  expect(within(card('Spent')).getByText('$1.00')).toBeTruthy()
  expect(within(card('Conversations')).getByText('1')).toBeTruthy()
  expect(within(card('Messages')).getByText('2')).toBeTruthy()
  expect(await within(card('Sessions')).findByText('2')).toBeTruthy()
  expect(screen.queryByText(/No API spending/)).toBeNull()
})

it('says there was no paid use this week even when older records are loaded', () => {
  useCostStore.setState({ records: [{ id: 'b', date: '2026-12-13', model: 'haiku', amount: 5 }] })
  render(<WeeklyDigest onDismiss={() => {}} />)
  expect(screen.getByText(/No API spending this week/)).toBeTruthy()
})

it('shows under a cent as under a cent, with the exact amount in the tooltip', () => {
  useCostStore.setState({ records: [{ id: 'a', date: '2026-12-15', model: 'haiku', amount: 0.0005 }] })
  render(<WeeklyDigest onDismiss={() => {}} />)
  const spent = within(card('Spent')).getByText('<$0.01')
  expect(spent.getAttribute('aria-description')).toBe('Exact: $0.0005')
})

it('shows a dash, not 0, when the session count could not be read', async () => {
  sessionList.mockResolvedValueOnce({ success: false, sessions: [], error: 'EACCES: sessions folder' } as never)
  render(<WeeklyDigest onDismiss={() => {}} />)
  await act(async () => {})
  expect(sessionList).toHaveBeenCalled()
  expect(within(card('Sessions')).getByText('—')).toBeTruthy()
  expect(screen.getByText('Sessions could not be read: EACCES: sessions folder')).toBeTruthy()
})

it('shows a dash, not 0, when the session read throws', async () => {
  sessionList.mockRejectedValueOnce(new Error('gone'))
  render(<WeeklyDigest onDismiss={() => {}} />)
  await act(async () => {})
  expect(within(card('Sessions')).getByText('—')).toBeTruthy()
  expect(screen.getByText('Sessions could not be read: Error: gone')).toBeTruthy()
})

it('counts a message sent at Monday midnight as this week', () => {
  useConversationStore.setState({ conversations: [conversation([message(new Date(2026, 11, 14).getTime())])] })
  render(<WeeklyDigest onDismiss={() => {}} />)
  expect(within(card('Messages')).getByText('1')).toBeTruthy()
})

it('names its close button', () => {
  const onDismiss = vi.fn()
  render(<WeeklyDigest onDismiss={onDismiss} />)
  screen.getByRole('button', { name: 'Close weekly digest' }).click()
  expect(onDismiss).toHaveBeenCalled()
})

it('drops the session error once a later read succeeds', async () => {
  sessionList.mockRejectedValueOnce(new Error('gone'))
  const { rerender } = render(<WeeklyDigest onDismiss={() => {}} />)
  await act(async () => {})
  expect(screen.getByText(/Sessions could not be read/)).toBeTruthy()
  // A new week reads the sessions again.
  vi.setSystemTime(new Date(2026, 11, 21, 9, 0))
  rerender(<WeeklyDigest onDismiss={() => {}} />)
  await act(async () => {})
  expect(screen.queryByText(/Sessions could not be read/)).toBeNull()
  expect(within(card('Sessions')).queryByText('—')).toBeNull()
})
