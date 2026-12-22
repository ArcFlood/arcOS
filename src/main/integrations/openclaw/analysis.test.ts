import { EventEmitter } from 'events'
import { beforeEach, expect, it, vi } from 'vitest'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('child_process', () => ({ spawn }))
vi.mock('../fabric/patterns', () => ({ listFabricPatternsCli: async () => [] }))
vi.mock('fs', () => {
  const fs = {
    existsSync: () => true,
    readdirSync: () => ['v22.0.0'],
    readFileSync: () => JSON.stringify({ gateway: { auth: { token: 't' } } }),
  }
  return { ...fs, default: fs }
})

import { analyzeWithOpenClaw } from './analysis'

type Reply = { ms: number; result?: unknown; signal?: string }
let replies: Reply[] = []
const analysis = { summary: 's', intent: 'i', workflow: 'w', reasoning: 'r' }
const history = { messages: [{ role: 'assistant', content: JSON.stringify(analysis) }] }
const request = { conversationId: 'c1', prompt: 'p', conversationSection: '', memorySection: '', pluginSummary: '' }

/** What each gateway call asked for: its own limit, the hard stop, and the parameters. */
const calls = () => spawn.mock.calls.map(([, args, options]) => ({
  method: args[3],
  limit: Number(args[args.indexOf('--timeout') + 1]),
  hardStop: options.timeout,
  params: JSON.parse(args[args.indexOf('--params') + 1]),
}))

beforeEach(() => {
  vi.useFakeTimers()
  spawn.mockReset().mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() })
    const { ms, result, signal } = replies.shift()!
    setTimeout(() => {
      if (result) child.stdout.emit('data', JSON.stringify(result))
      child.emit('close', signal ? null : 0, signal ?? null)
    }, ms)
    return child
  })
})

it('gives all gateway calls of one plan 60 seconds together', async () => {
  replies = [{ ms: 10_000, result: { runId: 'r1' } }, { ms: 30_000, result: { status: 'ok' } }, { ms: 100, result: history }]
  const plan = analyzeWithOpenClaw(request)
  await vi.runAllTimersAsync()
  expect((await plan).analysis).toEqual(analysis)
  expect(calls()).toMatchObject([
    { method: 'chat.send', limit: 60_000, hardStop: 65_000, params: { timeoutMs: 60_000 } },
    { method: 'agent.wait', limit: 52_000, hardStop: 57_000, params: { timeoutMs: 50_000 } },
    { method: 'chat.history', limit: 20_000, hardStop: 25_000 },
  ])
})

it('says how long it waited when OpenClaw reports that the run timed out', async () => {
  replies = [{ ms: 1, result: { runId: 'r1' } }, { ms: 59_000, result: { status: 'timeout' } }]
  const plan = expect(analyzeWithOpenClaw(request)).rejects.toThrow('OpenClaw did not finish planning within 60 seconds')
  await vi.runAllTimersAsync()
  await plan
})

it('reports a command line tool that hung and was stopped', async () => {
  replies = [{ ms: 65_000, signal: 'SIGKILL' }]
  const plan = expect(analyzeWithOpenClaw(request)).rejects.toThrow('chat.send did not answer in time and was stopped')
  await vi.runAllTimersAsync()
  await plan
})
