import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import ServiceCard from './ServiceCard'
import type { ServiceView } from '../../services/serviceState'
import { useServiceStore } from '../../stores/serviceStore'
import type { ServiceStatus } from '../../stores/types'

const startService = vi.fn()
const stopService = vi.fn()
beforeEach(() => {
  vi.clearAllMocks()
  useServiceStore.setState({ startService, stopService })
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
  expect(screen.queryByRole('button', { name: /Stop|Restart/ })).toBeNull()
  unmount()

  tile({}, {})
  expect(screen.queryByRole('button', { name: /^Start/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Restart ARC-Memory' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Stop ARC-Memory' }))
  expect(stopService).toHaveBeenCalledWith('arc-memory')
})

it('blocks its controls while it starts', () => {
  tile({ state: 'busy', detail: 'Starting' }, { running: false, action: 'starting' })
  fireEvent.click(screen.getByRole('button', { name: 'Start ARC-Memory' }))
  expect(startService).not.toHaveBeenCalled()
})

it('tells the person to start Ollama elsewhere, because ARCOS has no button for it', () => {
  tile({ id: 'ollama', name: 'Ollama', state: 'off', detail: 'Not running' }, { name: 'ollama', running: false })
  expect(screen.queryByRole('button', { name: /Start/ })).toBeNull()
  expect(screen.getByText(/Start it outside ARCOS/)).toBeTruthy()
})

it('draws a saved key without any claim that it works', () => {
  tile({ id: 'claude', name: 'Claude', state: 'key-saved', detail: 'Key saved, not tested' })
  expect(screen.getByRole('img', { name: 'Claude: Key saved, not tested' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Open Claude settings' })).toBeTruthy()
})
