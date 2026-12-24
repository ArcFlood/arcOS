import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it } from 'vitest'
import TracePanel from './TracePanel'
import { TraceEntry, useTraceStore } from '../../stores/traceStore'

const entry = (fields: Partial<TraceEntry>): TraceEntry => ({ id: crypto.randomUUID(), timestamp: Date.now(), level: 'info', source: 'routing', title: 'Step', ...fields })

beforeEach(() => useTraceStore.setState({ entries: [] }))

it('has a Clear button that empties the feed, which the word count script relies on', () => {
  useTraceStore.setState({ entries: [entry({ title: 'Routed to ollama' })] })
  render(<TracePanel />)
  const clear = screen.getAllByRole('button').find((button) => /clear|reset/i.test(`${button.textContent} ${button.getAttribute('aria-label')}`))!
  act(() => fireEvent.click(clear))
  expect(useTraceStore.getState().entries).toEqual([])
  expect(screen.queryByText('Routed to ollama')).toBeNull()
})

it('keeps the detail and the next step of an error open', () => {
  useTraceStore.setState({ entries: [entry({ level: 'error', title: 'Fabric failed', detail: 'exit code 1', recoveryAction: 'Check Fabric in Services', relatedPanels: ['services'] })] })
  render(<TracePanel />)
  expect(screen.getByRole('img', { name: 'Failed' })).toBeTruthy()
  expect(screen.getByText('exit code 1')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Services' })).toBeTruthy()
  expect(screen.getByText('Next: Check Fabric in Services')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /show details/i })).toBeNull()
})

it('keeps the detail of a warning open too', () => {
  useTraceStore.setState({ entries: [entry({ level: 'warn', title: 'OpenClaw gateway analysis failed', detail: 'gateway timed out' })] })
  render(<TracePanel />)
  expect(screen.getByText('gateway timed out')).toBeTruthy()
  expect(screen.queryByRole('button', { name: /show details/i })).toBeNull()
})

it('says Degraded, and keeps lifecycle, last good checkpoint and path in the phase tooltip', () => {
  useTraceStore.setState({
    entries: [
      entry({ requestId: 'q1', level: 'warn', title: 'Fabric slow', stage: 'Fabric', chainPath: 'degraded-fallback' }),
      entry({ requestId: 'q1', level: 'success', title: 'Plan ready' }),
    ],
  })
  render(<TracePanel />)
  expect(screen.getByText('Degraded')).toBeTruthy()
  expect(screen.getByText('Fabric', { selector: '[tabindex="0"]:not([role])' }).getAttribute('aria-description')).toMatch(/^Lifecycle: .+\. Last good checkpoint: Plan ready\. Path: .+/)
})

it('folds the detail of an ordinary event until it is asked for', () => {
  useTraceStore.setState({ entries: [entry({ level: 'success', title: 'Analysis done', detail: 'Intent: summarize' })] })
  render(<TracePanel />)
  expect(screen.queryByText('Intent: summarize')).toBeNull()
  const toggle = screen.getByRole('button', { name: 'Show details of Analysis done' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  expect(screen.getByText('Intent: summarize')).toBeTruthy()
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
})

it('marks each event by its level, with its time', () => {
  const at = new Date('2026-12-20T10:15:00').getTime()
  useTraceStore.setState({ entries: [entry({ level: 'warn', title: 'Slow model', timestamp: at })] })
  render(<TracePanel />)
  expect(screen.getByRole('img', { name: 'Working, with a problem' })).toBeTruthy()
  expect(screen.getByText(new Date(at).toLocaleTimeString())).toBeTruthy()
})

it('filters the feed with a four-step control', () => {
  useTraceStore.setState({ entries: [entry({ level: 'info', source: 'chat', title: 'Chat note' }), entry({ level: 'success', title: 'Reply done' })] })
  render(<TracePanel />)
  const steps = screen.getAllByRole('radio')
  expect(steps.map((step) => step.getAttribute('value'))).toEqual(['minimal', 'standard', 'detailed', 'debug'])
  const timeline = () => within(screen.getByRole('list', { name: 'Timeline' }))
  expect(timeline().queryByText('Chat note')).toBeNull()
  fireEvent.click(screen.getByRole('radio', { name: 'Debug' }))
  expect(timeline().getByText('Chat note')).toBeTruthy()
  fireEvent.click(screen.getByRole('radio', { name: 'Minimal' }))
  expect(timeline().queryByText('Chat note')).toBeNull()
  expect(timeline().getByText('Reply done')).toBeTruthy()
})

it('shows the steps of the latest request', () => {
  useTraceStore.setState({ entries: [entry({ requestId: 'q1', steps: { plan: { state: 'working', detail: 'Planned' } } })] })
  render(<TracePanel />)
  expect(screen.getByRole('img', { name: 'Plan: Working' })).toBeTruthy()
})

it('says the feed is empty in words', () => {
  render(<TracePanel />)
  expect(screen.getByText('No events yet')).toBeTruthy()
  expect(screen.getByText('Send a message or start/stop a service to populate the feed.')).toBeTruthy()
})

it('defines current phase and lifecycle in one info button', () => {
  render(<TracePanel />)
  const about = screen.getByRole('button', { name: 'About the phase' }).getAttribute('aria-description')
  expect(about).toMatch(/Current phase: the stage arcRelay believes the active request is in/)
  expect(about).toMatch(/Lifecycle: the current state/)
})

it('tells events hidden by the detail level from no events', () => {
  useTraceStore.setState({ entries: [entry({ level: 'info', source: 'chat', title: 'Chat note' })] })
  render(<TracePanel />)
  expect(screen.queryByText('No events yet')).toBeNull()
  expect(screen.getByText('No events at this detail level')).toBeTruthy()
})
