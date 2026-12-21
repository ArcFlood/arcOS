import { render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import ChatArea from './ChatArea'
import { useConversationStore } from '../stores/conversationStore'
import { useMessageQueueStore } from '../stores/messageQueueStore'
import { useTraceStore } from '../stores/traceStore'
import type { ConversationStatus } from '../stores/types'

// The input has its own tests; here it only has to be there.
vi.mock('./MessageInput', () => ({ default: () => <textarea aria-label="Message" /> }))
Element.prototype.scrollIntoView = () => {}

const chat = (id: string, status: ConversationStatus = 'idle') =>
  ({ id, title: id, createdAt: 0, updatedAt: 0, tags: [], totalCost: 0, messages: [], status })

const show = (status: ConversationStatus) => {
  useConversationStore.setState({ conversations: [chat('c1', status), chat('c2')], activeConversationId: 'c1' })
  return render(<ChatArea moduleId={null} />)
}

beforeEach(() => {
  useTraceStore.getState().clearEntries()
  useMessageQueueStore.setState({ active: null, queued: [] })
})

it.each([
  ['idle', 'Idle'],
  ['sending', 'Busy'],
  ['running', 'Busy'],
  ['queued', 'Queued'],
  ['finished', 'Done'],
  ['provider_failure', 'Failed'],
  ['zero_output_failure', 'Failed'],
  ['blocked', 'Blocked'],
] as const)('says %s in words', (status, word) => {
  show(status)
  expect(screen.getByRole('status').textContent).toBe(word)
})

it('draws idle, busy, done and failed as four different shapes, not colour alone', () => {
  const shapes = (['idle', 'sending', 'finished', 'error'] as const).map((status) => {
    const { container, unmount } = show(status)
    const shape = container.querySelector('svg')!.innerHTML
    unmount()
    return shape
  })
  expect(new Set(shapes).size).toBe(4)
  const blocked = show('blocked')
  expect(blocked.container.querySelector('svg')!.innerHTML).not.toBe(shapes[3])
})

it('marks a request that finished without a step it needed, and says which', () => {
  useTraceStore.getState().appendEntry({
    source: 'service', level: 'warn', title: 'OpenClaw stage degraded', conversationId: 'c1', requestId: 'r1',
    steps: { plan: { state: 'off', detail: 'OpenClaw is not running' }, fabric: { state: 'skipped', detail: 'No plan, so nothing asked for Fabric' } },
  })
  useTraceStore.getState().appendEntry({
    source: 'chat', level: 'success', title: 'Completed', conversationId: 'c1', requestId: 'r1',
    steps: { model: { state: 'working', detail: 'local' }, reply: { state: 'working', detail: '12 characters' } },
  })
  show('finished')
  expect(screen.getByRole('status').textContent).toBe('Done, with problems')
  expect(screen.getByText('Plan: OpenClaw is not running')).toBeTruthy()
})

it('shows the token meter of its own chat, with the exact numbers', () => {
  useTraceStore.getState().appendEntry({
    source: 'routing', level: 'info', title: 'Routed', conversationId: 'c2', requestId: 'r2',
    requestTokens: { used: 50, max: 100, remaining: 50 },
  })
  useTraceStore.getState().appendEntry({
    source: 'routing', level: 'info', title: 'Routed', conversationId: 'c1', requestId: 'r1',
    requestTokens: { used: 1200, max: 8192, remaining: 6992 },
  })
  show('finished')
  const meter = screen.getByRole('meter', { name: 'Request tokens (estimate)' })
  expect(meter.getAttribute('aria-valuetext')).toBe('1,200 of 8,192')
  expect(screen.getByText('1,200 of 8,192')).toBeTruthy()
})

it('says the tokens are not recorded before its chat sends anything', () => {
  useTraceStore.getState().appendEntry({
    source: 'routing', level: 'info', title: 'Routed', conversationId: 'c2', requestId: 'r2',
    requestTokens: { used: 50, max: 100, remaining: 50 },
  })
  show('idle')
  expect(screen.queryByRole('meter')).toBeNull()
  expect(screen.getByText('Not recorded')).toBeTruthy()
})

it('counts only the messages waiting for its own chat', () => {
  const waiting = (id: string, conversationId: string) => ({ id, conversationId, preview: id, enqueuedAt: 0 })
  useMessageQueueStore.setState({ active: waiting('a', 'c2'), queued: [waiting('q1', 'c1'), waiting('q2', 'c2'), waiting('q3', 'c1')] })
  const { unmount } = show('sending')
  expect(screen.getByText('2 queued')).toBeTruthy()
  unmount()

  useMessageQueueStore.setState({ active: waiting('a', 'c2'), queued: [waiting('q2', 'c2')] })
  show('idle')
  expect(screen.queryByText(/queued/)).toBeNull()
})

it('names a Fabric problem, but leaves a model error to the reply so it is not said twice', () => {
  useTraceStore.getState().appendEntry({
    source: 'chat', level: 'error', title: 'Failed', conversationId: 'c1', requestId: 'r1',
    steps: {
      fabric: { state: 'off', detail: 'Fabric is not running' },
      model: { state: 'failed', detail: 'model not found' },
      reply: { state: 'skipped', detail: 'The model did not answer' },
    },
  })
  show('error')
  expect(screen.getByText('Fabric: Fabric is not running')).toBeTruthy()
  expect(screen.queryByText(/model not found/)).toBeNull()
})

it('counts messages queued from its own module, even for another chat', () => {
  const waiting = (id: string, conversationId: string, moduleId: string) => ({ id, conversationId, moduleId, preview: id, enqueuedAt: 0 })
  useMessageQueueStore.setState({ active: null, queued: [waiting('q1', 'old', 'm1'), waiting('q2', 'c2', 'm2')] })
  useConversationStore.setState({ conversations: [chat('c2')], activeConversationId: 'c2' })
  render(<ChatArea moduleId="m1" />)
  expect(screen.getByText('1 queued')).toBeTruthy()
})
