import fs from 'fs'
import os from 'os'
import path from 'path'
import type { IpcMain } from 'electron'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

// Hook and routing records go under the home folder, so use a temporary one. Set before the modules load.
const home = vi.hoisted(() => {
  const dir = process.getBuiltinModule('fs').mkdtempSync(`${process.getBuiltinModule('os').tmpdir()}/arcrelay-remaining-`)
  process.env.HOME = dir
  return dir
})
const state = vi.hoisted(() => ({ policy: '' }))
const showMessageBoxSync = vi.hoisted(() => vi.fn())
const db = vi.hoisted(() => ({ deleteConversation: vi.fn(), clearSpending: vi.fn(), getConversationTitle: vi.fn(), listSpending: vi.fn() }))
const discord = vi.hoisted(() => ({
  connectDiscord: vi.fn(),
  sendMessage: vi.fn(),
  fetchChannelHistory: vi.fn(),
  setProjectMapping: vi.fn(),
  setMonitoredChannels: vi.fn(),
  setAutoRespond: vi.fn(),
}))
const runAudit = vi.hoisted(() => vi.fn())
vi.mock('electron', () => ({
  app: { getPath: () => home, getAppPath: () => home },
  BrowserWindow: {},
  dialog: { showMessageBoxSync },
  safeStorage: {},
  shell: {},
}))
vi.mock('../database/operations', () => ({
  getSetting: () => JSON.stringify({ permissionPolicy: state.policy }),
  ...db,
}))
vi.mock('../discord/discordGateway', () => ({ ...discord, DISCORD_ID: /^\d{17,20}$/ }))
vi.mock('../audit/auditEngine', () => ({ runAudit }))

import { registerAuditIpc } from '../ipc/auditIpc'
import { registerDatabaseIpc } from '../ipc/databaseIpc'
import { registerDiscordIpc } from '../ipc/discordIpc'
import { registerHookIpc } from '../ipc/hookIpc'
import { registerLogRoutingIpc } from '../ipc/logRoutingIpc'
import { registerPluginIpc } from '../ipc/pluginIpc'
import { ingestHookEvent } from '../hooks/hookRegistry'
import { getLogEntries } from '../logger'
import { MAX_APPROVAL_CONTENT, enforceExecutePermission, enforceWritePermission } from './policy'

const ALLOW = 0
const DENY = 1
const handlers = new Map<string, (event: unknown, ...args: unknown[]) => unknown>()
const ipcMain = { handle: (name: string, handler: never) => handlers.set(name, handler) } as unknown as IpcMain
registerAuditIpc(ipcMain)
registerDatabaseIpc(ipcMain)
registerDiscordIpc(ipcMain)
registerHookIpc(ipcMain)
registerLogRoutingIpc(ipcMain)
registerPluginIpc(ipcMain, enforceWritePermission)
const call = (name: string, ...args: unknown[]) => handlers.get(name)!({}, ...args)

beforeEach(() => {
  expect(os.homedir()).toBe(home)
  fs.rmSync(path.join(home, '.noah-ai-hub'), { recursive: true, force: true })
  showMessageBoxSync.mockReset()
  for (const mock of [...Object.values(db), ...Object.values(discord)]) mock.mockReset()
  discord.sendMessage.mockResolvedValue(true)
  discord.connectDiscord.mockResolvedValue({ success: true })
  db.getConversationTitle.mockReturnValue('Trip plans')
  db.listSpending.mockReturnValue([{}, {}, {}])
  runAudit.mockReset().mockResolvedValue({ id: 'report' })
})
afterAll(() => fs.rmSync(home, { recursive: true, force: true }))

const allowed = [
  { policy: 'workspace-only', answer: DENY, prompts: 0 },
  { policy: 'unrestricted', answer: DENY, prompts: 0 },
  { policy: 'ask', answer: ALLOW, prompts: 1 },
]
const refused = [
  { policy: 'readonly', answer: ALLOW, prompts: 0, message: 'not allowed in readonly mode' },
  { policy: 'ask', answer: DENY, prompts: 1, message: 'User denied this action' },
]

const channel = '123456789012345678'
const actions = [
  { name: 'db:conversations:delete', run: () => call('db:conversations:delete', 'c1'), done: () => db.deleteConversation.mock.calls.length },
  { name: 'db:spending:clear', run: () => call('db:spending:clear'), done: () => db.clearSpending.mock.calls.length },
  {
    name: 'discord:save-config',
    run: () => call('discord:save-config', { projectMapping: { [channel]: 'arcrelay' }, monitoredChannels: [channel], autoRespond: true }),
    done: () => discord.setProjectMapping.mock.calls.length + discord.setMonitoredChannels.mock.calls.length + discord.setAutoRespond.mock.calls.length,
    times: 3,
  },
  { name: 'discord:connect', run: () => call('discord:connect', 'bot-token-1234'), done: () => discord.connectDiscord.mock.calls.length },
  { name: 'discord:send', run: () => call('discord:send', channel, 'hello'), done: () => discord.sendMessage.mock.calls.length },
  { name: 'audit:run', run: () => call('audit:run'), done: () => runAudit.mock.calls.length },
]

describe.each(actions)('$name', ({ run, done, times = 1 }) => {
  it.each(allowed)('runs in $policy mode when allowed', async ({ policy, answer, prompts }) => {
    state.policy = policy
    showMessageBoxSync.mockReturnValue(answer)
    expect(await run()).toMatchObject({ success: true })
    expect(done()).toBe(times)
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })

  it.each(refused)('does nothing in $policy mode when refused', async ({ policy, answer, prompts, message }) => {
    state.policy = policy
    showMessageBoxSync.mockReturnValue(answer)
    expect(await run()).toMatchObject({ success: false, permissionDenied: true, error: expect.stringContaining(message) })
    expect(done()).toBe(0)
    expect(showMessageBoxSync).toHaveBeenCalledTimes(prompts)
  })
})

const dialogDetail = () => (showMessageBoxSync.mock.calls[0].at(-1) as { detail: string }).detail

describe('the ask-mode dialog shows exactly what the action will use (C12)', () => {
  beforeEach(() => {
    state.policy = 'ask'
    showMessageBoxSync.mockReturnValue(ALLOW)
  })

  it('discord:send shows the channel and the message text it then sends', async () => {
    await call('discord:send', channel, '  meet at 5  ')
    expect(dialogDetail()).toContain(`Channel: ${channel}\n\nmeet at 5`)
    expect(discord.sendMessage).toHaveBeenCalledWith(channel, 'meet at 5')
  })

  it('discord:send refuses a message longer than Discord accepts, so what is sent is what was shown', async () => {
    expect(await call('discord:send', channel, 'x'.repeat(2001))).toMatchObject({ success: false })
    expect(showMessageBoxSync).not.toHaveBeenCalled()
    expect(discord.sendMessage).not.toHaveBeenCalled()
  })

  it('discord:connect shows only the end of the token it then uses', async () => {
    await call('discord:connect', 'bot-token-1234')
    expect(dialogDetail()).toContain('Bot token ending in 1234')
    expect(dialogDetail()).not.toContain('bot-token')
    expect(discord.connectDiscord).toHaveBeenCalledWith('bot-token-1234')
  })

  it('discord:save-config shows every setting it then saves', async () => {
    await call('discord:save-config', { projectMapping: { [channel]: 'arcrelay' }, monitoredChannels: [channel], autoRespond: true })
    expect(JSON.parse(dialogDetail().split('Exactly this will be used:\n')[1])).toEqual({
      autoRespond: true,
      monitoredChannels: [channel],
      projectMapping: { [channel]: 'arcrelay' },
    })
    expect(discord.setAutoRespond).toHaveBeenCalledWith(true)
  })

  it('db:conversations:delete shows the saved title, not one the renderer sends', async () => {
    await call('db:conversations:delete', 'c1')
    expect(db.getConversationTitle).toHaveBeenCalledWith('c1')
    expect(dialogDetail()).toContain('Conversation: Trip plans')
    expect(db.deleteConversation).toHaveBeenCalledWith('c1')
  })

  it('db:conversations:delete says when the conversation does not exist', async () => {
    db.getConversationTitle.mockReturnValue(null)
    await call('db:conversations:delete', 'c9')
    expect(dialogDetail()).toContain('Conversation id c9 (not found)')
  })

  it('db:spending:clear shows how many records it deletes', async () => {
    await call('db:spending:clear')
    expect(dialogDetail()).toContain('3 spending records')
  })

  it('shows hidden and text-direction characters instead of letting them disguise the text', async () => {
    await call('discord:send', channel, 'safe\u202Etxt.exe\u200Bend\rmore')
    expect(dialogDetail()).toContain('safe\\u{202E}txt.exe\\u{200B}end\\u{D}more')
  })
})

it('content too long to show in a dialog is refused without asking', () => {
  state.policy = 'ask'
  expect(enforceExecutePermission('send it', { content: 'x'.repeat(MAX_APPROVAL_CONTENT + 1) })).toMatchObject({ permissionDenied: true })
  expect(showMessageBoxSync).not.toHaveBeenCalled()
})

it('one Discord settings save asks once in ask mode', async () => {
  state.policy = 'ask'
  showMessageBoxSync.mockReturnValue(ALLOW)
  await call('discord:save-config', { projectMapping: {}, monitoredChannels: [], autoRespond: false })
  expect(showMessageBoxSync).toHaveBeenCalledTimes(1)
})

it.each([
  ['discord:send', () => call('discord:send', '../webhooks/1/token?', 'hello')],
  ['discord:channel-history', () => call('discord:channel-history', '../users/@me?')],
  ['discord:save-config monitored', () => call('discord:save-config', { projectMapping: {}, monitoredChannels: ['../x'], autoRespond: false })],
  ['discord:save-config mapping', () => call('discord:save-config', { projectMapping: { '../x': 'p' }, monitoredChannels: [], autoRespond: false })],
])('%s refuses a channel id that is not a Discord id', async (_name, run) => {
  state.policy = 'unrestricted'
  expect(await run()).toMatchObject({ success: false, error: expect.stringContaining('must be a Discord id') })
  expect(discord.sendMessage).not.toHaveBeenCalled()
  expect(discord.setProjectMapping).not.toHaveBeenCalled()
})

it('the separate Discord settings channels are gone, so nothing can skip the check', () => {
  expect(['discord:set-mapping', 'discord:set-monitored', 'discord:set-auto-respond'].filter((name) => handlers.has(name))).toEqual([])
})

const hookEvent = { id: 'h1', eventType: 'request.accepted', stage: 'intake', status: 'completed', timestamp: '2026-12-20T00:00:00.000Z', requestId: 'r1', summary: 'ok' }
const routingEntry = { timestamp: '2026-12-20T00:00:00.000Z', queryPreview: 'q', chosenTier: 'ollama', reason: 'r', wasOverridden: false }
const filesIn = (dir: string) => {
  const full = path.join(home, '.noah-ai-hub', dir)
  return fs.existsSync(full) ? fs.readdirSync(full) : []
}

const records = [
  { name: 'plugin:run-hook', run: () => call('plugin:run-hook', { pluginId: 'p', pluginName: 'P', hookType: 'onActivate' }), dir: 'hook-logs' },
  { name: 'routing:append', run: () => call('routing:append', routingEntry), dir: path.join('history', 'routing') },
]

describe.each(records)('$name', ({ run, dir }) => {
  it('saves nothing to disk in readonly mode, and does not flood the log with refusals', async () => {
    state.policy = 'readonly'
    const before = getLogEntries().length
    expect(await run()).toMatchObject({ success: true })
    expect(filesIn(dir)).toEqual([])
    expect(getLogEntries().length).toBe(before)
  })

  it.each(['ask', 'workspace-only', 'unrestricted'])('saves without asking in %s mode', async (policy) => {
    state.policy = policy
    expect(await run()).toMatchObject({ success: true })
    expect(filesIn(dir)).toHaveLength(1)
    expect(showMessageBoxSync).not.toHaveBeenCalled()
  })
})

it('a hook event from the main process itself, such as the watchdog, stays off disk in readonly mode', () => {
  state.policy = 'readonly'
  ingestHookEvent(hookEvent as never)
  expect(filesIn('hook-logs')).toEqual([])
})

it('the renderer has no channel to emit hook events, so it cannot forge one', () => {
  expect(handlers.has('hook:emit')).toBe(false)
})

it('log:append still saves renderer errors in readonly mode', async () => {
  state.policy = 'readonly'
  expect(await call('log:append', 'error', 'page crashed')).toEqual({ success: true })
  expect(getLogEntries().at(-1)).toMatchObject({ source: 'renderer', message: 'page crashed' })
})

describe('routing:get-entries', () => {
  it.each(['../../x', '2026-12-2', '2026-12-20x', '2026/12/20'])('refuses the date %s', async (date) => {
    expect(await call('routing:get-entries', date)).toMatchObject({ success: false, entries: [] })
  })

  it('reads a YYYY-MM-DD date', async () => {
    expect(await call('routing:get-entries', '2026-12-20')).toEqual({ success: true, entries: [] })
  })
})
