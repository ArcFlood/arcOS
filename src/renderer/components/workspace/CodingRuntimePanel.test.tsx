import { cleanup, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import CodingRuntimePanel from './CodingRuntimePanel'
import { useCodingRuntimeStore } from '../../stores/codingRuntimeStore'
import type { CodingRuntimeStatus } from '../../stores/types'

vi.mock('./AuditPanel', () => ({ default: () => null }))
vi.mock('./PlatformUpdatesPanel', () => ({ default: () => null }))
vi.mock('../debug/ErrorLogPanel', () => ({ default: () => null }))

const status = (fields: Partial<CodingRuntimeStatus> = {}): CodingRuntimeStatus => ({
  linkedWorkspacePath: '/workspace', activeRepositoryPath: '/repo', branch: 'feat/x', headShortSha: 'abc1234', upstream: 'origin/feat/x',
  aheadCount: 2, behindCount: 1, worktreeCount: 1, stagedChanges: 3, unstagedChanges: 4, untrackedFiles: 5, conflictCount: 0,
  dirty: true, staleBranch: true, mergeReadiness: 'needs_sync', branchCollision: false, branchCollisionDetails: [],
  verificationCommands: ['npm run lint'], openClawControlUrl: null, environment: 'development', gitError: null,
  ...fields,
})

beforeEach(() => {
  Object.assign(window, { electron: { openPath: vi.fn(), openExternal: vi.fn() } })
  useCodingRuntimeStore.setState({ status: status(), loading: false, error: null, refresh: vi.fn(async () => {}) })
})

it('shows the branch with ahead and behind arrows and one bar for changed files, with exact numbers', () => {
  render(<CodingRuntimePanel />)
  expect(screen.getByText('feat/x')).toBeTruthy()
  expect(screen.getByRole('img', { name: '2 ahead' })).toBeTruthy()
  expect(screen.getByRole('img', { name: '1 behind' })).toBeTruthy()
  expect(screen.getByRole('img', { name: '12 changed files: 3 staged, 4 unstaged, 5 untracked, 0 conflicts' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Refresh Dev Tools' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Open the repository folder' })).toBeTruthy()
})

it('reads a missing repository as not checked, never as clean', () => {
  useCodingRuntimeStore.setState({
    status: status({ activeRepositoryPath: null, branch: null, mergeReadiness: 'ready', aheadCount: 0, behindCount: 0, stagedChanges: 0, unstagedChanges: 0, untrackedFiles: 0 }),
  })
  render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: 'Not checked' })).toBeTruthy()
  expect(screen.getByText('No Git repository found, so nothing was checked.')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /changed files|Working/ })).toBeNull()
  expect(document.body.textContent).not.toMatch(/ready|clean/i)
})

it('reads a failed git command as not checked, never as clean', () => {
  useCodingRuntimeStore.setState({ status: status({ mergeReadiness: 'unknown', stagedChanges: 0, unstagedChanges: 0, untrackedFiles: 0, aheadCount: 0, behindCount: 0 }) })
  render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: 'Not checked' })).toBeTruthy()
  expect(screen.getByText('A git command failed, so this repository was not checked.')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /changed files|ahead|behind/ })).toBeNull()
})

it('writes out the error of the git command that failed', () => {
  useCodingRuntimeStore.setState({ status: status({ mergeReadiness: 'unknown', gitError: 'git status --porcelain=v1: fatal: bad object' }) })
  render(<CodingRuntimePanel />)
  expect(screen.getByText('git status --porcelain=v1: fatal: bad object').className).toMatch(/text-warning/)
})

it('keeps a branch collision visible as a warning with its worktrees', () => {
  useCodingRuntimeStore.setState({ status: status({ mergeReadiness: 'pending_local_changes', branchCollision: true, branchCollisionDetails: ['/repo', '/repo-2'] }) })
  render(<CodingRuntimePanel />)
  expect(screen.getByText(/This branch is open in more than one worktree/)).toBeTruthy()
  expect(screen.getByText('/repo-2')).toBeTruthy()
})

it('shows loading, an empty start and a failed refresh as three different displays', () => {
  useCodingRuntimeStore.setState({ status: null, loading: true })
  const { rerender } = render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: 'In progress' })).toBeTruthy()
  useCodingRuntimeStore.setState({ status: null, loading: false, error: 'IPC timed out' })
  rerender(<CodingRuntimePanel />)
  expect(screen.getByRole('alert').textContent).toBe('IPC timed out')
  expect(screen.queryByRole('img', { name: 'In progress' })).toBeNull()
})

it('does not retry on its own after a failed refresh, so the error stays on screen', () => {
  const refresh = vi.fn(async () => {})
  useCodingRuntimeStore.setState({ status: null, loading: false, error: 'IPC timed out', refresh })
  render(<CodingRuntimePanel />)
  expect(refresh).not.toHaveBeenCalled()
  expect(screen.getByText('IPC timed out')).toBeTruthy()
})

it.each([
  ['ready', 'Ready to merge', 'working'],
  ['needs_sync', 'Behind its upstream', 'warning'],
  ['pending_local_changes', 'Has local changes', 'warning'],
  ['conflicted', 'Has conflicts', 'failed'],
] as const)('draws merge readiness %s with its own mark', (mergeReadiness, name, mark) => {
  useCodingRuntimeStore.setState({ status: status({ mergeReadiness, conflictCount: mergeReadiness === 'conflicted' ? 2 : 0 }) })
  render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: `Branch feat/x: ${name}` }).querySelector('[data-state]')!.getAttribute('data-state')).toBe(mark)
  if (mergeReadiness === 'conflicted') expect(screen.getByText('2 files have conflicts.')).toBeTruthy()
})

it('draws not checked and loading with their own marks, and keeps the changed-file total visible', () => {
  render(<CodingRuntimePanel />)
  expect(screen.getByText('12')).toBeTruthy()
  cleanup()
  useCodingRuntimeStore.setState({ status: status({ mergeReadiness: 'unknown' }) })
  render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: 'Not checked' }).getAttribute('data-state')).toBe('unknown')
  cleanup()
  useCodingRuntimeStore.setState({ status: null, loading: true })
  render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: 'In progress' }).getAttribute('data-state')).toBe('busy')
})

it('names each colour of the changed-file bar in a visible legend with its count', () => {
  render(<CodingRuntimePanel />)
  const legend = (word: string) => screen.getByText(word).closest('li')!.textContent
  expect([legend('staged'), legend('unstaged'), legend('untracked')]).toEqual(['staged3', 'unstaged4', 'untracked5'])
  expect(screen.queryByText('conflicts')).toBeNull()
})

it('marks a stale branch and says what stale means, and says when a branch is not stale', () => {
  const { unmount } = render(<CodingRuntimePanel />)
  expect(screen.getByRole('img', { name: 'Stale branch' }).getAttribute('aria-description')).toMatch(/behind its upstream/)
  unmount()
  useCodingRuntimeStore.setState({ status: status({ staleBranch: false }) })
  render(<CodingRuntimePanel />)
  expect(screen.queryByRole('img', { name: 'Stale branch' })).toBeNull()
  expect(screen.getByRole('img', { name: /^Branch feat\/x/ }).getAttribute('aria-description')).toMatch(/Not stale/)
})
