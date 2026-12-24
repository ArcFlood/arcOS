import { afterAll, afterEach, beforeEach, expect, it, vi } from 'vitest'

// The gateway saves its settings under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-discord-`)
  process.env.HOME = dir
  return dir
})
const state = vi.hoisted(() => ({ policy: '' }))
vi.mock('electron', () => ({ app: { getPath: () => home, getAppPath: () => home }, BrowserWindow: {}, dialog: {} }))
vi.mock('../database/operations', () => ({ getSetting: () => JSON.stringify({ permissionPolicy: state.policy }) }))

import { connectDiscord, disconnectDiscord, getDiscordStatus, setAutoRespond, setAutoRespondHandler, setMonitoredChannels } from './discordGateway'

const channel = '123456789012345678'
const incoming = { id: '2', channel_id: channel, author: { id: 'u', username: 'someone' }, content: 'hi', timestamp: '' }
const fetchMock = vi.fn()
const handler = vi.fn()
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')

beforeEach(async () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', fetchMock.mockReset().mockImplementation(async (url: string) =>
    new Response(JSON.stringify(url.endsWith('/users/@me') ? { id: 'bot', username: 'bot' } : url.includes('/messages?') ? [incoming] : []))))
  handler.mockReset().mockResolvedValue('reply')
  setAutoRespondHandler(handler)
  await connectDiscord('token')
  setMonitoredChannels([channel])
  setAutoRespond(true)
})
afterEach(() => {
  disconnectDiscord()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
afterAll(() => process.getBuiltinModule('fs').rmSync(home, { recursive: true, force: true }))

it.each(['readonly', 'ask'])('does not auto-reply in %s mode', async (policy) => {
  state.policy = policy
  await vi.advanceTimersByTimeAsync(10_000)
  expect(handler).not.toHaveBeenCalled()
  expect(posts()).toEqual([])
})

it.each(['workspace-only', 'unrestricted'])('auto-replies in %s mode', async (policy) => {
  state.policy = policy
  await vi.advanceTimersByTimeAsync(10_000)
  expect(posts()).toHaveLength(1)
})

it('does not send a reply when the policy turns readonly while the reply is being written', async () => {
  state.policy = 'workspace-only'
  handler.mockImplementation(async () => {
    state.policy = 'readonly'
    return 'reply'
  })
  await vi.advanceTimersByTimeAsync(10_000)
  expect(handler).toHaveBeenCalledTimes(1)
  expect(posts()).toEqual([])
})

it('drops saved channel ids that are not Discord ids when it loads the settings', async () => {
  const fs = process.getBuiltinModule('fs')
  fs.writeFileSync(`${home}/.noah-ai-hub/discord-config.json`, JSON.stringify({
    projectMapping: { [channel]: 'arcrelay', '../webhooks/1/token?': 'x' },
    monitoredChannels: [channel, '../users/@me?'],
    autoRespond: false,
  }))
  disconnectDiscord()
  await connectDiscord('token')
  expect(getDiscordStatus()).toMatchObject({ projectMapping: { [channel]: 'arcrelay' }, monitoredChannels: [channel] })
})
