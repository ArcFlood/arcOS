import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import HooksPanel from './HooksPanel'
import { useHookStore } from '../../stores/hookStore'
import type { HookEvent } from '../../stores/hookTypes'

const hook = { name: 'session-memory', description: 'Persists session state.', subscribedEvents: ['request.accepted' as const], active: true, sourceFile: '/hooks/registry.ts' }

const event = (fields: Partial<HookEvent>): HookEvent => ({
  id: crypto.randomUUID(), eventType: 'request.accepted', stage: 'intake', status: 'completed',
  timestamp: '2026-12-20T10:00:00.000Z', requestId: 'req-1', summary: 'Request accepted', ...fields,
})

beforeEach(() => {
  Object.assign(window, { electron: { openPath: vi.fn(async () => ({ success: true })) } })
  useHookStore.setState({
    events: [], registeredHooks: [hook], registryLoad: { state: 'ok' }, logLoad: { state: 'ok' }, stats: { totalEvents: 3, byType: {}, byStatus: {}, recentFailures: 0 },
    startListening: vi.fn(() => () => {}),
  })
})

it('shows a hook as declared, never as active or running', () => {
  render(<HooksPanel />)
  expect(screen.getByRole('button', { name: 'Declared' }).getAttribute('aria-pressed')).toBe('true')
  expect(screen.getByRole('img', { name: 'Declared on. arcRelay does not check whether it runs' })).toBeTruthy()
  expect(document.body.textContent).not.toMatch(/\bactive\b|running/i)
})

it('marks a hook declared off differently from one declared on', () => {
  useHookStore.setState({ registeredHooks: [{ ...hook, active: false }] })
  render(<HooksPanel />)
  expect(screen.getByRole('img', { name: 'Declared off' })).toBeTruthy()
})

it('keeps the description, events and source file of a hook in its tooltip', () => {
  render(<HooksPanel />)
  const row = screen.getByRole('button', { name: /session-memory/ })
  expect(row.getAttribute('aria-description')).toBe('Persists session state. Listens for: request.accepted. Open /hooks/registry.ts')
  expect(screen.queryByText('Persists session state.')).toBeNull()
  fireEvent.click(row)
  expect(window.electron.openPath).toHaveBeenCalledWith('/hooks/registry.ts')
})

it('shows the event count on the Log tab and recent failures as text', () => {
  useHookStore.setState({ stats: { totalEvents: 3, byType: {}, byStatus: {}, recentFailures: 2 } })
  render(<HooksPanel />)
  expect(screen.getByRole('button', { name: 'Log, 3 events' })).toBeTruthy()
  expect(screen.getByText('2 failed')).toBeTruthy()
})

it('keeps the failure and its recovery of a failed event in sight', () => {
  useHookStore.setState({ events: [event({ status: 'failed', failureClass: 'timeout', recoveryHint: 'Start OpenClaw' })] })
  render(<HooksPanel />)
  act(() => fireEvent.click(screen.getByRole('button', { name: 'Log, 3 events' })))
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText('Failure: timeout')).toBeTruthy()
  expect(screen.getByText('Next: Start OpenClaw')).toBeTruthy()
})

it('opens the details of a working event from a named button, and filters by status mark', () => {
  useHookStore.setState({ events: [event({ details: 'From the Terminal' }), event({ status: 'skipped', summary: 'Fabric skipped' })] })
  render(<HooksPanel />)
  act(() => fireEvent.click(screen.getByRole('button', { name: /^Log/ })))
  expect(screen.queryByText('From the Terminal')).toBeNull()
  act(() => fireEvent.click(screen.getByRole('button', { name: 'Show details of Request accepted' })))
  expect(screen.getByText('From the Terminal')).toBeTruthy()
  act(() => fireEvent.click(screen.getByRole('button', { name: 'Only skipped events' })))
  expect(screen.queryByText('Request accepted')).toBeNull()
  expect(screen.getByText('Fabric skipped')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Clear events' })).toBeTruthy()
  expect(document.querySelector('[title]')).toBeNull()
})

it('draws a hook declared on as not checked, never as working, and one declared off as off', () => {
  useHookStore.setState({ registeredHooks: [hook, { ...hook, name: 'boot-md', active: false }] })
  render(<HooksPanel />)
  expect(screen.getByRole('img', { name: 'Declared on. arcRelay does not check whether it runs' }).getAttribute('data-state')).toBe('unknown')
  expect(screen.getByRole('img', { name: 'Declared off' }).getAttribute('data-state')).toBe('off')
})

it('draws each event status with its own mark', () => {
  useHookStore.setState({
    events: (['started', 'completed', 'skipped', 'failed'] as const).map((status) => event({ status, summary: `Event ${status}` })),
    stats: { totalEvents: 4, byType: {}, byStatus: {}, recentFailures: 1 },
  })
  render(<HooksPanel />)
  act(() => fireEvent.click(screen.getByRole('button', { name: /^Log/ })))
  const rows = screen.getAllByRole('listitem')
  const marks = Object.fromEntries(rows.map((row) => [row.textContent!.match(/Event (started|completed|skipped|failed)/)![1], row.querySelector('[data-state]')!.getAttribute('data-state')]))
  expect(marks).toEqual({ started: 'busy', completed: 'working', skipped: 'skipped', failed: 'failed' })
  expect(screen.getByText('1 failed').querySelector('[data-state]')!.getAttribute('data-state')).toBe('failed')
})

it('tells no events from no matches', () => {
  render(<HooksPanel />)
  act(() => fireEvent.click(screen.getByRole('button', { name: /^Log/ })))
  expect(screen.getByText('No events yet')).toBeTruthy()
  expect(screen.getByText('Fire a request to see events.')).toBeTruthy()
  act(() => { useHookStore.setState({ events: [event({})] }) })
  fireEvent.change(screen.getByRole('textbox', { name: 'Search events' }), { target: { value: 'zzz' } })
  expect(screen.getByText('No matches')).toBeTruthy()
})

it('tells a loading, a failed and an empty hook registry apart', () => {
  useHookStore.setState({ registeredHooks: [], registryLoad: { state: 'loading' } })
  const { unmount } = render(<HooksPanel />)
  expect(screen.getByText('Loading declared hooks').querySelector('[data-state]')!.getAttribute('data-state')).toBe('busy')
  expect(screen.queryByText('None declared')).toBeNull()
  unmount()

  useHookStore.setState({ registryLoad: { state: 'failed', error: 'registry.json is not valid JSON' } })
  render(<HooksPanel />)
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText(/Could not read the declared hooks: registry\.json is not valid JSON/)).toBeTruthy()
  expect(screen.queryByText('None declared')).toBeNull()
})

it('says None declared only after the registry was read', () => {
  useHookStore.setState({ registeredHooks: [] })
  render(<HooksPanel />)
  expect(screen.getByText('None declared')).toBeTruthy()
})

it('shows a failed hook log read as failed, never as Log 0 or No events yet', () => {
  useHookStore.setState({ logLoad: { state: 'failed', error: 'hooks.jsonl is locked' }, stats: { totalEvents: 0, byType: {}, byStatus: {}, recentFailures: 0 } })
  render(<HooksPanel />)
  const log = screen.getByRole('button', { name: 'Log, not read' })
  expect(log.textContent).not.toMatch(/0/)
  act(() => fireEvent.click(log))
  expect(screen.getByText(/Could not read the hook log: hooks\.jsonl is locked/)).toBeTruthy()
  expect(screen.queryByText('No events yet')).toBeNull()
})

it('shows a hook log still loading as loading, never as Log 0', () => {
  useHookStore.setState({ logLoad: { state: 'loading' }, stats: { totalEvents: 0, byType: {}, byStatus: {}, recentFailures: 0 } })
  render(<HooksPanel />)
  act(() => fireEvent.click(screen.getByRole('button', { name: 'Log, loading' })))
  expect(screen.getByText('Loading events').querySelector('[data-state]')!.getAttribute('data-state')).toBe('busy')
  expect(screen.queryByText('No events yet')).toBeNull()
})
