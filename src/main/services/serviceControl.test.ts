import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AsyncCommandResult, runCommandAsync } from './commandRunner'
import { getServiceStatus, stopService } from './serviceControl'
import { enforceExecutePermission } from '../permissions/policy'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/app' } }))
vi.mock('../logger', () => ({ log: { error: vi.fn(), info: vi.fn() } }))
vi.mock('../permissions/policy', () => ({ enforceExecutePermission: vi.fn(() => null) }))
vi.mock('./commandRunner', () => ({ runCommandAsync: vi.fn() }))
vi.mock('../integrations/openclaw/runtime', () => ({
  getOpenClawServiceInfo: () => ({ gatewayCanvasUrl: 'http://localhost:1/canvas', controlUrl: 'http://localhost:1/', gatewayPort: 1 }),
}))

const command = vi.mocked(runCommandAsync)
const permission = vi.mocked(enforceExecutePermission)
const answer = (result: Partial<AsyncCommandResult>) => command.mockResolvedValue({ success: false, stdout: '', stderr: '', ...result })
const refused = () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))
const timedOut = () => Promise.reject(new DOMException('The operation timed out', 'TimeoutError'))

beforeEach(() => {
  vi.useFakeTimers()
  command.mockReset()
  permission.mockReset()
  permission.mockReturnValue(null)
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

it('stops the command arcRelay starts, and says so only once it is gone', async () => {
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

it('also stops ARC-Memory started by hand as its README says, by the port it listens on', async () => {
  const calls: string[][] = []
  command.mockImplementation(async (name, args) => {
    calls.push([name, ...args])
    const stdout = name === 'lsof' ? '4242\n4243\nnot-a-pid' : ''
    return { success: true, stdout, stderr: '', code: 0 }
  })
  vi.stubGlobal('fetch', refused)
  const result = stopService('arc-memory')
  await vi.runAllTimersAsync()
  await result
  expect(calls).toContainEqual(['lsof', '-ti', 'tcp:8082', '-sTCP:LISTEN'])
  expect(calls).toContainEqual(['kill', '4242', '4243'])
})

it('does not stop MCP servers that belong to other projects', async () => {
  let pattern = ''
  command.mockImplementation(async (name, args) => {
    if (name === 'pkill') pattern = args[1]
    return { success: false, stdout: '', stderr: '', code: 1 }
  })
  vi.stubGlobal('fetch', refused)
  const result = stopService('arc-memory')
  await vi.runAllTimersAsync()
  await result
  expect(new RegExp(pattern).test('/usr/bin/python3 -m mcp_server.server')).toBe(false)
  expect(command).not.toHaveBeenCalledWith('kill', expect.anything(), expect.anything())
})

it('runs nothing when the permission policy refuses a stop', async () => {
  const denial = { success: false, permissionDenied: true, error: 'Execute actions are not allowed in readonly mode.' }
  permission.mockReturnValue(denial as never)
  expect(await stopService('arc-memory')).toBe(denial)
  expect(command).not.toHaveBeenCalled()
})

it('refuses to stop Fabric, because there is nothing running to stop', async () => {
  expect(await stopService('fabric')).toEqual({ success: false, error: expect.stringContaining('command-line tool') })
})

it('accepts a service name with spaces around it', async () => {
  vi.stubGlobal('fetch', refused)
  expect(await getServiceStatus('  arc-memory \n')).toMatchObject({ running: false })
})

it('counts OpenClaw as running when only one of its two pages answers', async () => {
  vi.stubGlobal('fetch', (url: string) => (url.endsWith('/canvas') ? Promise.resolve(new Response('{}')) : refused()))
  expect(await getServiceStatus('openclaw')).toMatchObject({ running: true })
})

it.each(['ENOTFOUND', 'ECONNRESET'])('does not call ARC-Memory stopped when the check fails with %s', async (code) => {
  vi.stubGlobal('fetch', () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code } })))
  expect(await getServiceStatus('arc-memory')).toMatchObject({ running: null, problem: `The check failed: ${code}` })
})

it('keeps only the first line of a long error, and at most 300 characters', async () => {
  answer({ error: `${'x'.repeat(400)}\nTraceback line 2\nline 3` })
  const { problem } = await getServiceStatus('ollama')
  expect(problem).toBe('x'.repeat(300))
  answer({ error: `config broken\n${'y'.repeat(400)}`, code: 1 })
  expect((await getServiceStatus('fabric')).problem).toBe('config broken')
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
