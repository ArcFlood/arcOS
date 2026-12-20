import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AsyncCommandResult, runCommandAsync } from './commandRunner'
import { getServiceStatus, stopService } from './serviceControl'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/app' } }))
vi.mock('../logger', () => ({ log: { error: vi.fn(), info: vi.fn() } }))
vi.mock('../permissions/policy', () => ({ enforceExecutePermission: () => null }))
vi.mock('./commandRunner', () => ({ runCommandAsync: vi.fn() }))
vi.mock('../integrations/openclaw/runtime', () => ({
  getOpenClawServiceInfo: () => ({ gatewayCanvasUrl: 'http://localhost:1/canvas', controlUrl: 'http://localhost:1/', gatewayPort: 1 }),
}))

const command = vi.mocked(runCommandAsync)
const answer = (result: Partial<AsyncCommandResult>) => command.mockResolvedValue({ success: false, stdout: '', stderr: '', ...result })
const refused = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))
const timedOut = () => Promise.reject(new DOMException('The operation timed out', 'TimeoutError'))

beforeEach(() => {
  vi.useFakeTimers()
  command.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('reports Ollama from its process: found, not found, and could not look', async () => {
  answer({ success: true, stdout: '42', code: 0 })
  expect(await getServiceStatus('ollama')).toMatchObject({ running: true, pid: 42 })
  answer({ code: 1, error: 'Exited with status 1' })
  expect(await getServiceStatus('ollama')).toMatchObject({ running: false })
  answer({ error: 'Command timed out after 1500ms' })
  expect(await getServiceStatus('ollama')).toMatchObject({ running: null, problem: 'Command timed out after 1500ms' })
})

it('tells a missing Fabric from a broken one and from a check that timed out', async () => {
  answer({ error: 'spawn fabric ENOENT', code: 'ENOENT' })
  expect(await getServiceStatus('fabric')).toMatchObject({ running: false, needsSetup: true })
  answer({ error: 'no such file: config', code: 1 })
  expect(await getServiceStatus('fabric')).toMatchObject({ running: false, problem: 'no such file: config' })
  expect(await getServiceStatus('fabric')).not.toHaveProperty('needsSetup')
  answer({ error: 'Command timed out after 5000ms' })
  expect(await getServiceStatus('fabric')).toMatchObject({ running: null })
})

it.each(['arc-memory', 'openclaw'])('tells a stopped %s from one that did not answer in time', async (name) => {
  vi.stubGlobal('fetch', refused)
  expect(await getServiceStatus(name)).toMatchObject({ running: false })
  vi.stubGlobal('fetch', timedOut)
  expect(await getServiceStatus(name)).toMatchObject({ running: null, problem: expect.stringContaining('did not answer') })
  vi.stubGlobal('fetch', async () => new Response('{}'))
  expect(await getServiceStatus(name)).toMatchObject({ running: true })
})

it('reports a memory service that answers with an error', async () => {
  vi.stubGlobal('fetch', async () => new Response('', { status: 503 }))
  expect(await getServiceStatus('arc-memory')).toMatchObject({ running: true, problem: 'Answered with error 503' })
})

it('does not guess about a service it does not know', async () => {
  expect(await getServiceStatus('nonsense')).toMatchObject({ running: null })
})

it('stops the command ARCOS starts, and says so only once it is gone', async () => {
  let running = true
  command.mockImplementation(async (name, args) => {
    if (name === 'pkill' && new RegExp(args[1]).test('/app/memory-service/.venv/bin/python /app/memory-service/.venv/bin/arc-serve')) running = false
    return { success: true, stdout: '', stderr: '', code: 0 }
  })
  vi.stubGlobal('fetch', () => (running ? Promise.resolve(new Response('{}')) : refused()))
  const result = stopService('arc-memory')
  await vi.runAllTimersAsync()
  expect(await result).toEqual({ success: true })
  expect(running).toBe(false)
})

it('reports a failed stop when the service is still running', async () => {
  answer({ success: true, stdout: '42', code: 0 })
  const result = stopService('ollama')
  await vi.runAllTimersAsync()
  expect(await result).toMatchObject({ success: false, error: expect.stringContaining('still running') })
})

it('does not claim a stop it could not confirm', async () => {
  answer({ error: 'Command timed out after 1500ms' })
  const result = stopService('ollama')
  await vi.runAllTimersAsync()
  expect(await result).toMatchObject({ success: false, error: expect.stringContaining('could not confirm') })
})
