import { beforeEach, expect, it, vi } from 'vitest'
import { runCommandAsync } from './commandRunner'
import { getCodingRuntimeStatus } from './codingRuntimeStatus'

vi.mock('./commandRunner', () => ({ runCommandAsync: vi.fn() }))
vi.mock('../integrations/openclaw/runtime', () => ({
  getOpenClawServiceInfo: () => ({ workspacePath: '/workspace', controlUrl: null }),
}))

const command = vi.mocked(runCommandAsync)
const paths = { appPath: '/repo', dirname: '/repo/dist/main', cwd: '/repo', environment: 'development' as const }
const ok = (stdout: string) => ({ success: true, stdout, stderr: '' })
const failed = { success: false, stdout: '', stderr: 'fatal: bad object', error: 'Exited with status 128' }

/** Answers each git command by its arguments; anything not listed fails. */
function git(answers: Record<string, ReturnType<typeof ok>>) {
  command.mockImplementation(async (_cmd, args) => answers[(args ?? []).slice(2).join(' ')] ?? failed)
}

const repoAnswers = {
  'rev-parse --show-toplevel': ok('/repo'),
  'status --porcelain=v1': ok(''),
  'branch --show-current': ok('main'),
  'rev-parse --short HEAD': ok('abc1234'),
  'rev-parse --abbrev-ref --symbolic-full-name @{upstream}': ok('origin/main'),
  'rev-list --left-right --count @{upstream}...HEAD': ok('0\t0'),
  'worktree list --porcelain': ok('worktree /repo\nbranch refs/heads/main\n'),
}

beforeEach(() => command.mockReset())

it('reads a clean repository as ready', async () => {
  git(repoAnswers)
  expect(await getCodingRuntimeStatus(paths)).toMatchObject({ activeRepositoryPath: '/repo', mergeReadiness: 'ready', gitError: null })
})

it('reads a missing repository as not checked, never as clean', async () => {
  git({})
  expect(await getCodingRuntimeStatus(paths)).toMatchObject({ activeRepositoryPath: null, mergeReadiness: 'unknown' })
})

it.each([
  'status --porcelain=v1',
  'rev-list --left-right --count @{upstream}...HEAD',
  'worktree list --porcelain',
])('reads a failed "git %s" as not checked, never as clean', async (failing) => {
  git({ ...repoAnswers, [failing]: failed })
  expect(await getCodingRuntimeStatus(paths)).toMatchObject({ activeRepositoryPath: '/repo', mergeReadiness: 'unknown', gitError: `git ${failing}: fatal: bad object` })
})
