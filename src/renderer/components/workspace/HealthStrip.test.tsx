import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import HealthStrip from './HealthStrip'
import { useServiceStore } from '../../stores/serviceStore'
import { useSettingsStore } from '../../stores/settingsStore'
import type { ServiceStatus } from '../../stores/types'

const checkedAt = new Date(2026, 0, 1, 9, 30, 0).getTime()
const services: ServiceStatus[] = [
  { name: 'ollama', displayName: 'Ollama', running: null, port: 11434 },
  { name: 'fabric', displayName: 'Fabric', running: false, manageable: false, checkedAt, problem: 'fabric: command not found' },
  { name: 'arc-memory', displayName: 'ARC-Memory', running: true, port: 8082, checkedAt },
  { name: 'openclaw', displayName: 'OpenClaw', running: false, port: 18789, manageable: false, checkedAt, managementNote: 'Start it with openclaw gateway.' },
]
const startService = vi.fn()
const stopService = vi.fn()
const checkAllServices = vi.fn(async () => {})

beforeEach(() => {
  vi.clearAllMocks()
  useServiceStore.setState({ services, monitor: null, voice: { key: false, voiceId: false }, availableOllamaModels: [], modelListError: undefined, startService, stopService, checkAllServices, checking: false, checkError: undefined })
  useSettingsStore.setState({ hasApiKey: true })
})

const strip = (onOpenSettings = () => {}) => render(<HealthStrip onOpenSettings={onOpenSettings} />)
const open = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }))

it('shows all six services by name and state, so a broken one can be named without opening a panel', () => {
  strip()
  const names = within(screen.getByRole('list', { name: 'Service health' })).getAllByRole('button').map((button) => button.getAttribute('aria-label'))
  expect(names).toEqual([
    'OpenClaw: Not running',
    'Fabric: Failed',
    'Ollama: Not checked',
    'ARC-Memory: Working',
    'Claude: Key saved, not tested',
    'Voice: Needs setup',
  ])
  expect(screen.getByText('Fabric')).toBeTruthy()
})

it('names the service in its tooltip, because a narrow bar cuts the name short', () => {
  strip()
  expect(screen.getByRole('button', { name: /^Fabric:/ }).getAttribute('aria-description'))
    .toBe(`Fabric: fabric: command not found. Checked at ${new Date(checkedAt).toLocaleTimeString()}`)
})

it('opens a popover that says what was checked, when, and the fix', () => {
  strip()
  open(/^Fabric:/)
  const popover = screen.getByRole('dialog', { name: 'Fabric' })
  expect(screen.getByRole('button', { name: /^Fabric:/ }).getAttribute('aria-expanded')).toBe('true')
  expect(within(popover).getByText('fabric: command not found')).toBeTruthy()
  expect(within(popover).getByText(`Checked at ${new Date(checkedAt).toLocaleTimeString()}`)).toBeTruthy()
})

it('keeps the detail of a healthy service visible in its popover', () => {
  strip()
  open(/^ARC-Memory:/)
  expect(within(screen.getByRole('dialog', { name: 'ARC-Memory' })).getByText(`Responded. Checked at ${new Date(checkedAt).toLocaleTimeString()}`)).toBeTruthy()
})

it('says a service has not been checked yet instead of giving a time', () => {
  strip()
  open(/^Ollama:/)
  expect(within(screen.getByRole('dialog', { name: 'Ollama' })).getByText('Not checked yet')).toBeTruthy()
})

it('offers Stop and Restart where arcRelay runs the service, and no Start or Stop where it cannot', () => {
  strip()
  open(/^ARC-Memory:/)
  fireEvent.click(screen.getByRole('button', { name: 'Stop ARC-Memory' }))
  expect(stopService).toHaveBeenCalledWith('arc-memory')
  expect(screen.getByRole('button', { name: 'Restart ARC-Memory' })).toBeTruthy()

  open(/^OpenClaw:/)
  const popover = screen.getByRole('dialog', { name: 'OpenClaw' })
  expect(within(popover).queryByRole('button', { name: /Start|Stop|Restart/ })).toBeNull()
  expect(within(popover).getByText(/Start it with openclaw gateway/)).toBeTruthy()
})

it('opens settings for Claude and Voice, and closes the popover', () => {
  const onOpenSettings = vi.fn()
  strip(onOpenSettings)
  open(/^Voice:/)
  expect(within(screen.getByRole('dialog', { name: 'Voice' })).getByText('No ElevenLabs key saved')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Open Voice settings' }))
  expect(onOpenSettings).toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('checks again on request, clearing old stop errors and asking the monitor too', () => {
  const dismissStopErrors = vi.fn()
  const watchdogSweep = vi.fn(async () => {})
  useServiceStore.setState({ dismissStopErrors })
  Object.assign(window, { electron: { watchdogSweep } })
  strip()
  open(/^Fabric:/)
  fireEvent.click(screen.getByRole('button', { name: 'Check now' }))
  expect(dismissStopErrors).toHaveBeenCalled()
  expect(watchdogSweep).toHaveBeenCalled()
  expect(checkAllServices).toHaveBeenCalled()
})

it('gives the time of the newer check, its own or the monitor\'s', () => {
  const later = checkedAt + 60_000
  useServiceStore.setState({ monitor: { running: true, lastSweep: null, services: [{ name: 'arc-memory', displayName: 'ARC-Memory', probeUrl: '', state: 'healthy', consecutiveFailures: 0, recoveryAttempts: 0, lastChecked: new Date(later).toISOString(), lastHealthy: null, hint: '' }] } })
  strip()
  open(/^ARC-Memory:/)
  expect(within(screen.getByRole('dialog', { name: 'ARC-Memory' })).getByText(`Responded. Checked at ${new Date(later).toLocaleTimeString()}`)).toBeTruthy()
})

it('closes when focus tabs out of the strip', () => {
  render(<><HealthStrip onOpenSettings={() => {}} /><button type="button">After</button></>)
  open(/^Fabric:/)
  fireEvent.blur(screen.getByRole('button', { name: 'Check now' }), { relatedTarget: screen.getByRole('button', { name: 'After' }) })
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('closes on Escape, returns focus to its service, and lets nothing behind it see the key', () => {
  const behind = vi.fn()
  window.addEventListener('keydown', behind)
  strip()
  open(/^Fabric:/)
  fireEvent.keyDown(screen.getByRole('button', { name: 'Check now' }), { key: 'Escape' })
  window.removeEventListener('keydown', behind)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Fabric:/ }))
  expect(behind).not.toHaveBeenCalled()
})

it('closes on a click outside, and on a second click of its service', () => {
  strip()
  open(/^Fabric:/)
  fireEvent.mouseDown(document.body)
  expect(screen.queryByRole('dialog')).toBeNull()
  open(/^Fabric:/)
  open(/^Fabric:/)
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('shows one popover at a time', () => {
  strip()
  open(/^Fabric:/)
  open(/^Ollama:/)
  expect(screen.getAllByRole('dialog').map((dialog) => dialog.getAttribute('aria-label'))).toEqual(['Ollama'])
})

it('keeps every control out of the window drag area, so hover and clicks work in Electron', () => {
  render(<div className="titlebar-drag"><HealthStrip onOpenSettings={() => {}} /></div>)
  open(/^ARC-Memory:/)
  for (const control of screen.getAllByRole('button')) {
    expect(control.closest('.titlebar-drag, .titlebar-no-drag')!.classList.contains('titlebar-no-drag')).toBe(true)
  }
})

it('shows a failed check in the popover, from the same store action the Services panel uses', async () => {
  Object.assign(window, { electron: { watchdogSweep: vi.fn(async () => ({ success: false, error: 'monitor down' })) } })
  strip()
  open(/^Fabric:/)
  // Mounted empty first, so a screen reader announces the error when it arrives.
  const alert = within(screen.getByRole('dialog', { name: 'Fabric' })).getByRole('alert')
  expect(alert.textContent).toBe('')
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Check now' })))
  expect(alert.textContent).toMatch(/monitor down/)
  expect(within(alert).getByRole('img', { name: 'Failed' })).toBeTruthy()
})

it('shows in words, not only by its key icon, that the Claude key was never tested', () => {
  strip()
  open(/^Claude:/)
  expect(within(screen.getByRole('dialog', { name: 'Claude' })).getByText('Key saved, not tested')).toBeTruthy()
})

it('switches Check now off while a check runs and says why', () => {
  useServiceStore.setState({ checking: true })
  strip()
  open(/^Fabric:/)
  const button = screen.getByRole('button', { name: 'Check now' })
  expect(button.getAttribute('aria-disabled')).toBe('true')
  expect(button.getAttribute('aria-description')).toBe('Already checking')
  fireEvent.click(button)
  expect(checkAllServices).not.toHaveBeenCalled()
})

it('closes on a window resize, so it never sits where its service used to be', () => {
  strip()
  open(/^Fabric:/)
  act(() => { window.dispatchEvent(new Event('resize')) })
  expect(screen.queryByRole('dialog')).toBeNull()
})
