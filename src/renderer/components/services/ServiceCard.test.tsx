import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import ServiceCard from './ServiceCard'
import type { ServiceView } from '../../services/serviceState'
import { useServiceStore } from '../../stores/serviceStore'
import type { ServiceStatus } from '../../stores/types'

const startService = vi.fn()
const stopService = vi.fn()
beforeEach(() => {
  startService.mockReset()
  stopService.mockReset()
  useServiceStore.setState({ startService, stopService, services: [] })
})

const tile = (view: Partial<ServiceView>, service?: Partial<ServiceStatus>) =>
  render(
    <ServiceCard
      view={{ id: 'arc-memory', name: 'ARC-Memory', state: 'working', detail: 'Responded', ...view }}
      service={service && { name: 'arc-memory', displayName: 'ARC-Memory', running: true, port: 8082, ...service }}
      onOpenSettings={() => {}}
    />
  )

it('keeps the detail of a healthy service out of sight, but reachable', () => {
  tile({}, {})
  expect(screen.getByRole('img', { name: 'ARC-Memory: Working' }).tabIndex).toBe(0)
  expect(screen.queryByText('Responded')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Show ARC-Memory details' }))
  expect(screen.getByText('Responded')).toBeTruthy()
  expect(screen.getByText('Port 8082')).toBeTruthy()
})

it.each(['warning', 'failed', 'off', 'setup', 'unknown', 'busy'] as const)('writes out why a service is %s', (state) => {
  tile({ state, detail: 'The reason' }, { running: false })
  expect(screen.getByText('The reason')).toBeTruthy()
})

it('offers Start when it is off, and Stop and Restart when it runs', () => {
  const { unmount } = tile({ state: 'off' }, { running: false })
  fireEvent.click(screen.getByRole('button', { name: 'Start ARC-Memory' }))
  expect(startService).toHaveBeenCalledWith('arc-memory')
  expect(screen.queryByRole('button', { name: /Stop/ })).toBeNull()
  unmount()

  tile({}, {})
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Restart ARC-Memory' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Stop ARC-Memory' }))
  expect(stopService).toHaveBeenCalledWith('arc-memory')
})

it('offers no Start or Stop while it is unknown whether the service runs', () => {
  tile({ state: 'unknown', detail: 'The check could not run' }, { running: null })
  expect(screen.queryByRole('button', { name: /Start|Stop|Restart/ })).toBeNull()
})

it('keeps the focused control in place when a restart begins', async () => {
  const { rerender } = tile({}, {})
  const restart = screen.getByRole('button', { name: 'Restart ARC-Memory' })
  act(() => restart.focus())
  await act(async () => { fireEvent.click(restart) })
  rerender(
    <ServiceCard
      view={{ id: 'arc-memory', name: 'ARC-Memory', state: 'busy', detail: 'Stopping' }}
      service={{ name: 'arc-memory', displayName: 'ARC-Memory', running: false }}
      onOpenSettings={() => {}}
    />
  )
  expect(document.activeElement).toBe(restart)
})

it('writes how to start a service arcRelay does not run', () => {
  tile({ id: 'openclaw', name: 'OpenClaw', state: 'off', detail: 'Not running' }, { name: 'openclaw', running: false, manageable: false, managementNote: 'Managed from the existing .openclaw runtime' })
  expect(screen.getByText(/Managed from the existing \.openclaw runtime/)).toBeTruthy()
})

it('announces that the details were copied', async () => {
  Object.assign(navigator, { clipboard: { writeText: async () => {} } })
  tile({}, {})
  fireEvent.click(screen.getByRole('button', { name: 'Show ARC-Memory details' }))
  fireEvent.click(screen.getByRole('button', { name: 'Copy ARC-Memory details' }))
  expect(await screen.findByText('Copied', { selector: '[role=status]' })).toBeTruthy()
})

it('blocks its controls while it starts', () => {
  tile({ state: 'busy', detail: 'Starting' }, { running: false, action: 'starting' })
  fireEvent.click(screen.getByRole('button', { name: 'Start ARC-Memory' }))
  expect(startService).not.toHaveBeenCalled()
})

it('tells the person to start Ollama elsewhere, because arcRelay has no button for it', () => {
  tile({ id: 'ollama', name: 'Ollama', state: 'off', detail: 'Not running' }, { name: 'ollama', running: false })
  expect(screen.queryByRole('button', { name: /Start/ })).toBeNull()
  expect(screen.getByText(/Start it outside arcRelay/)).toBeTruthy()
})

it('draws a saved key without any claim that it works', () => {
  tile({ id: 'claude', name: 'Claude', state: 'key-saved', detail: 'Key saved, not tested' })
  expect(screen.getByRole('img', { name: 'Claude: Key saved, not tested' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Open Claude settings' })).toBeTruthy()
})

it('announces a stop as it begins and what it led to', () => {
  const card = (view: Partial<ServiceView>, service: Partial<ServiceStatus>) => (
    <ServiceCard
      view={{ id: 'arc-memory', name: 'ARC-Memory', state: 'working', detail: 'Responded', ...view }}
      service={{ name: 'arc-memory', displayName: 'ARC-Memory', running: true, ...service }}
      onOpenSettings={() => {}}
    />
  )
  const said = () => screen.getAllByRole('status').map((region) => region.textContent).join('')
  const { rerender } = render(card({}, {}))
  expect(said()).toBe('')
  rerender(card({ state: 'busy', detail: 'Stopping' }, { action: 'stopping' }))
  expect(said()).toBe('Stopping ARC-Memory')
  rerender(card({ state: 'failed', detail: 'Still running' }, { failed: { action: 'stop', error: 'Still running' } }))
  expect(said()).toBe('ARC-Memory: Failed. Still running')
})

const failStop = () => stopService.mockImplementation(async () => {
  useServiceStore.setState({ services: [{ name: 'arc-memory', displayName: 'ARC-Memory', running: true, failed: { action: 'stop', error: 'Still running' } }] })
})

it('does not start a service whose stop failed during a restart', async () => {
  failStop()
  tile({}, {})
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Restart ARC-Memory' })) })
  expect(stopService).toHaveBeenCalledWith('arc-memory')
  expect(startService).not.toHaveBeenCalled()
})

it('starts the service again after a good stop, and says it is restarting meanwhile', async () => {
  let finishStop = () => {}
  stopService.mockImplementation(() => new Promise<void>((resolve) => { finishStop = resolve }))
  tile({}, {})
  fireEvent.click(screen.getByRole('button', { name: 'Restart ARC-Memory' }))
  expect(screen.getByRole('img', { name: 'ARC-Memory: In progress' })).toBeTruthy()
  expect(screen.getAllByRole('status').map((region) => region.textContent)).toContain('Restarting ARC-Memory')
  await act(async () => finishStop())
  expect(startService).toHaveBeenCalledWith('arc-memory')
})

it('keeps Restart in place when the restart leaves the service off', async () => {
  const { rerender } = tile({}, {})
  const restart = screen.getByRole('button', { name: 'Restart ARC-Memory' })
  act(() => restart.focus())
  await act(async () => { fireEvent.click(restart) })
  rerender(
    <ServiceCard
      view={{ id: 'arc-memory', name: 'ARC-Memory', state: 'failed', detail: 'Could not start' }}
      service={{ name: 'arc-memory', displayName: 'ARC-Memory', running: false, failed: { action: 'start', error: 'Could not start' } }}
      onOpenSettings={() => {}}
    />
  )
  expect(document.activeElement).toBe(restart)
})

it('offers no power buttons for a service arcRelay cannot manage', () => {
  tile({ id: 'openclaw', name: 'OpenClaw', state: 'working' }, { name: 'openclaw', running: true, manageable: false })
  expect(screen.queryByRole('button', { name: /Start|Stop|Restart/ })).toBeNull()
})

it('copies the detail lines, not only the name', async () => {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
  Object.assign(navigator, { clipboard: { writeText } })
  tile({ id: 'ollama', name: 'Ollama' }, { name: 'ollama', port: 11434 })
  fireEvent.click(screen.getByRole('button', { name: 'Show Ollama details' }))
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy Ollama details' })) })
  const copied = writeText.mock.calls[0][0]
  expect(copied).toContain('Port 11434')
  expect(copied).toContain('API: http://localhost:11434/api')
})

it('does not tell the person twice to start Ollama outside arcRelay', () => {
  tile({ id: 'ollama', name: 'Ollama', state: 'off', detail: 'Not running. Start it yourself outside arcRelay.' }, { name: 'ollama', running: false })
  expect(screen.getByText('Not running. Start it yourself outside arcRelay.')).toBeTruthy()
})

it('never writes two full stops in a row', () => {
  tile({ id: 'ollama', name: 'Ollama', state: 'off', detail: 'Not running.' }, { name: 'ollama', running: false })
  expect(screen.getByText('Not running. Start it outside arcRelay.')).toBeTruthy()
})

it('only starts a service that was already off when Restart is pressed', async () => {
  tile({ state: 'off', detail: 'Not running' }, { running: false })
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Restart ARC-Memory' })) })
  expect(stopService).not.toHaveBeenCalled()
  expect(startService).toHaveBeenCalledWith('arc-memory')
})
