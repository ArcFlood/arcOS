import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import PlatformUpdatesPanel from './PlatformUpdatesPanel'

type Target = NonNullable<Awaited<ReturnType<NonNullable<Window['electron']['platformUpdatesCheck']>>>>['targets'][number]

const target = (fields: Partial<Target>): Target => ({
  id: 'fabric', name: 'Fabric', status: 'ok', installed: true, version: 'v1.4.2', detail: 'fabric v1.4.2 with 212 patterns',
  manualCheck: 'fabric --version', manualUpdate: 'go install github.com/danielmiessler/fabric@latest', lastChecked: '2026-12-20T10:00:00.000Z',
  ...fields,
})

function answer(targets: Target[], error?: string) {
  Object.assign(window, {
    electron: {
      platformUpdatesCheck: vi.fn(async () => ({ success: !error, checkedAt: '2026-12-20T10:00:00.000Z', policy: 'check-only-manual-approval', targets, error })),
    },
  })
}

beforeEach(() => answer([]))

it('shows an installed tool as installed but not compared, never as up to date or with a check mark', async () => {
  answer([target({})])
  render(<PlatformUpdatesPanel />)
  expect(await screen.findByText('Installed, not compared with the latest version')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /working/i })).toBeNull()
  expect(document.body.textContent).not.toMatch(/up to date|\bok\b/i)
})

it('keeps a warning and an error visible as text, each with its own mark', async () => {
  answer([
    target({ id: 'pai', name: 'PAI', status: 'warning', detail: 'Path exists, but it is not a Git repository.' }),
    target({ id: 'openclaw', name: 'OpenClaw', status: 'error', installed: false, detail: 'openclaw: command not found' }),
  ])
  render(<PlatformUpdatesPanel />)
  expect(await screen.findByText('Path exists, but it is not a Git repository.')).toBeTruthy()
  expect(screen.getByText('openclaw: command not found')).toBeTruthy()
  expect(screen.getByRole('img', { name: 'PAI: Working, with a problem' })).toBeTruthy()
  expect(screen.getByRole('img', { name: 'OpenClaw: Failed' })).toBeTruthy()
})

it('keeps the manual commands reachable and the check-only policy visible', async () => {
  answer([target({})])
  render(<PlatformUpdatesPanel />)
  await screen.findByText('Fabric')
  expect(screen.getByRole('button', { name: 'Copy the Fabric update command' }).getAttribute('aria-description')).toBe(
    'go install github.com/danielmiessler/fabric@latest'
  )
  expect(screen.getByRole('button', { name: 'Copy the Fabric check command' })).toBeTruthy()
  expect(screen.getByText(/arcRelay never runs update commands/)).toBeTruthy()
})

it('shows a failed check as an error, not as an empty list', async () => {
  answer([], 'Platform update checks are unavailable in this build.')
  render(<PlatformUpdatesPanel />)
  expect(await screen.findByText('Platform update checks are unavailable in this build.')).toBeTruthy()
})

it('draws "ok" without an install, and unknown, as not checked, never as installed or working', async () => {
  answer([target({ installed: false, detail: 'Not found on PATH.' }), target({ id: 'pai', name: 'PAI', status: 'unknown', installed: false, detail: 'Timed out. Check again.' })])
  render(<PlatformUpdatesPanel />)
  expect((await screen.findByRole('img', { name: 'Fabric: Not checked' })).querySelector('[data-state]')!.getAttribute('data-state')).toBe('unknown')
  expect(screen.getByRole('img', { name: 'PAI: Not checked' }).querySelector('[data-state]')!.getAttribute('data-state')).toBe('unknown')
  expect(screen.getByText('Timed out. Check again.')).toBeTruthy()
  expect(screen.queryByText('Installed, not compared with the latest version')).toBeNull()
  expect(screen.getByText('Not found on PATH.')).toBeTruthy()
})

it('shows checking with the busy mark', () => {
  Object.assign(window, { electron: { platformUpdatesCheck: vi.fn(() => new Promise(() => {})) } })
  render(<PlatformUpdatesPanel />)
  expect(screen.getByText('Checking').querySelector('[data-state]')!.getAttribute('data-state')).toBe('busy')
})

it('shows a check that threw as an error, not as an empty list', async () => {
  Object.assign(window, { electron: { platformUpdatesCheck: vi.fn(async () => { throw new Error('IPC closed') }) } })
  render(<PlatformUpdatesPanel />)
  expect(await screen.findByText('Error: IPC closed')).toBeTruthy()
})

it('shows a copy the clipboard refused as Could not copy, in sight', async () => {
  answer([target({})])
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: vi.fn(() => Promise.reject(new Error('Denied'))) } })
  render(<PlatformUpdatesPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Copy the Fabric update command' }))
  const message = await screen.findByText('Could not copy the update command')
  expect(message.className).not.toMatch(/sr-only/)
  expect(screen.getByRole('status').textContent).toBe('Could not copy the update command')
})
