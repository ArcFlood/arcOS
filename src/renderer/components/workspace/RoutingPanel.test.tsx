import { act, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import RoutingPanel from './RoutingPanel'
import { useConversationStore } from '../../stores/conversationStore'
import { useCostStore } from '../../stores/costStore'
import { useServiceStore } from '../../stores/serviceStore'
import { useSettingsStore } from '../../stores/settingsStore'
import { TraceEntry, useTraceStore } from '../../stores/traceStore'

// An entry as old versions saved it: with the fixed confidence number.
const decision = {
  timestamp: '2026-12-20T10:00:00.000Z',
  queryPreview: 'Summarize the meeting notes',
  chosenTier: 'haiku',
  reason: 'Plugin matched, so a local model answers',
  confidence: 0.72,
  wasOverridden: false,
  estimatedCost: 0.0123,
}

const entry = (fields: Partial<TraceEntry>): TraceEntry => ({ id: crypto.randomUUID(), timestamp: Date.now(), level: 'info', source: 'chat', title: 'Step', ...fields })

const initialServices = useServiceStore.getState().services

beforeEach(() => {
  Object.assign(window, {
    electron: {
      routingGetEntries: vi.fn(async () => ({ success: true, entries: [decision] })),
      apiKeyHas: () => new Promise(() => {}),
    },
  })
  useServiceStore.setState({ services: initialServices, voice: null, checkAllServices: vi.fn(async () => {}), fetchOllamaModels: vi.fn(async () => []) })
  useSettingsStore.setState({ hasApiKey: null, checkApiKey: vi.fn(async () => {}) })
  useCostStore.setState({ records: [] })
  useTraceStore.setState({ entries: [] })
  useConversationStore.setState({ conversations: [], activeConversationId: null })
})

it('shows the model, the request and the cost of a choice, but no confidence', async () => {
  render(<RoutingPanel />)
  expect(await screen.findByText('Summarize the meeting notes')).toBeTruthy()
  expect(screen.getByText('est. $0.01')).toBeTruthy()
  expect(screen.getByText(new Date(decision.timestamp).toLocaleTimeString())).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/confidence|72%/i)
})

it('keeps the reason and the exact cost of a choice in its tooltip', async () => {
  render(<RoutingPanel />)
  const model = await screen.findByText('haiku')
  expect(model.getAttribute('aria-description')).toBe('Plugin matched, so a local model answers. Estimated cost: $0.0123')
  expect(model.tabIndex).toBe(0)
  expect(screen.queryByText(decision.reason)).toBeNull()
})

it('draws the 30-day spend against the monthly budget', async () => {
  useSettingsStore.setState({ settings: { ...useSettingsStore.getState().settings, monthlyBudgetLimit: 15 } })
  useCostStore.setState({ records: [{ id: 'r', date: new Date().toISOString().slice(0, 10), model: 'haiku', amount: 3 }] })
  render(<RoutingPanel />)
  const meter = screen.getByRole('meter', { name: '30-day spend' })
  expect(meter.getAttribute('aria-valuetext')).toBe('$3.00 of $15.00')
  expect(meter.getAttribute('aria-valuenow')).toBe('20')
  await screen.findByText('haiku')
})

it('keeps the exact 30-day spend in a tooltip when it shows as under a cent', async () => {
  useCostStore.setState({ records: [{ id: 'r', date: new Date().toISOString().slice(0, 10), model: 'haiku', amount: 0.0005 }] })
  render(<RoutingPanel />)
  const spend = screen.getByRole('group', { name: '30-day spend' })
  expect(spend.textContent).toContain('<$0.01')
  expect(spend.getAttribute('aria-description')).toBe('Exact: $0.0005')
  expect(spend.tabIndex).toBe(0)
  await screen.findByText('haiku')
})

it('draws the request tokens as a meter', async () => {
  useTraceStore.setState({ entries: [entry({ requestTokens: { used: 1200, max: 8192, remaining: 6992 } })] })
  render(<RoutingPanel />)
  expect(screen.getByRole('meter', { name: 'Request tokens (estimate)' }).getAttribute('aria-valuetext')).toBe('1,200 of 8,192')
  await screen.findByText('haiku')
})

it('falls back to the token count in the routing log when the feed has none', async () => {
  window.electron.routingGetEntries = vi.fn(async () => ({ success: true, entries: [{ ...decision, requestTokens: { used: 500, max: 4096, remaining: 3596 } }] })) as never
  render(<RoutingPanel />)
  await screen.findByText('haiku')
  expect(screen.getByRole('meter', { name: 'Request tokens (estimate)' }).getAttribute('aria-valuetext')).toBe('500 of 4,096')
})

it('shows the steps of the latest request, with a failed step written out', async () => {
  useTraceStore.setState({
    entries: [entry({ requestId: 'q1', steps: { fabric: { state: 'failed', detail: 'fabric exited 1' }, reply: { state: 'working', detail: 'Done' } } })],
  })
  render(<RoutingPanel />)
  expect(screen.getByRole('img', { name: 'Fabric: Failed' })).toBeTruthy()
  expect(screen.getByText('Fabric: fabric exited 1')).toBeTruthy()
  await screen.findByText('haiku')
})

it('follows the open chat, as its token meter does', async () => {
  useConversationStore.setState({ conversations: [{ id: 'a' }] as never, activeConversationId: 'a' })
  useTraceStore.setState({
    entries: [
      entry({ requestId: 'q2', conversationId: 'b', steps: { plan: { state: 'failed', detail: 'other chat' } } }),
      entry({ requestId: 'q1', conversationId: 'a', steps: { plan: { state: 'working', detail: 'Planned' } } }),
    ],
  })
  render(<RoutingPanel />)
  expect(screen.getByRole('img', { name: 'Plan: Working' })).toBeTruthy()
  await screen.findByText('haiku')
})

it('never draws a connection as working or off before it was checked', async () => {
  render(<RoutingPanel />)
  const connections = screen.getByRole('list', { name: 'Connections' })
  for (const name of ['Claude', 'Ollama', 'ElevenLabs']) {
    expect(within(connections).getByRole('img', { name: `${name}: Not checked` })).toBeTruthy()
  }
  await waitFor(() => expect(window.electron.routingGetEntries).toHaveBeenCalled())
})

it('writes out what is wrong with a connection', async () => {
  useSettingsStore.setState({ hasApiKey: false })
  render(<RoutingPanel />)
  expect(screen.getByRole('img', { name: 'Claude: Needs setup' })).toBeTruthy()
  expect(screen.getByText('No API key saved')).toBeTruthy()
  await screen.findByText('haiku')
})

it('tells loading, empty and a failed read of recent choices apart', async () => {
  let answer: (value: object) => void = () => {}
  window.electron.routingGetEntries = vi.fn(() => new Promise((resolve) => (answer = resolve))) as never
  render(<RoutingPanel />)
  expect(screen.getByText('Loading')).toBeTruthy()
  await act(async () => answer({ success: false, entries: [], error: 'routing log unreadable' }))
  expect(screen.getByText('Could not read the routing log: routing log unreadable')).toBeTruthy()
  expect(screen.queryByText('None yet')).toBeNull()
  expect(screen.queryByText('Loading')).toBeNull()
})

it('announces a failed read of the routing log', async () => {
  Object.assign(window.electron, { routingGetEntries: vi.fn(async () => ({ success: false, entries: [], error: 'EACCES' })) })
  render(<RoutingPanel />)
  expect((await screen.findByRole('alert')).textContent).toBe('Could not read the routing log: EACCES')
})

it('says what the chain path is in one info button for the request flow', async () => {
  render(<RoutingPanel />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'About the request path' })).toBeTruthy())
  expect(screen.getByRole('button', { name: 'About the request path' }).getAttribute('aria-description')).toBe('Chain path: the route the latest request took through arcRelay.')
})
