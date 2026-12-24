import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import DiscordPanel from './DiscordPanel'

const connected = {
  state: 'connected' as const, botUserId: 'b', error: null, autoRespond: false,
  guilds: [{ id: 'g', name: 'Studio' }],
  channels: [{ id: 'c1', name: 'general', type: 0, guildId: 'g' }, { id: 'c2', name: 'builds', type: 0, guildId: 'g' }],
  projectMapping: { c1: 'arcrelay' },
  monitoredChannels: ['c1'],
}

let electron: Record<string, ReturnType<typeof vi.fn>>

function setup(status: unknown = connected) {
  electron = {
    discordStatus: vi.fn(async () => ({ success: true, status })),
    discordChannelHistory: vi.fn(async () => ({ success: true, messages: [] })),
    discordSend: vi.fn(async () => ({ success: false, error: 'Missing permission to post' })),
    discordSaveConfig: vi.fn(async () => ({ success: true })),
  }
  Object.assign(window, { electron })
}

beforeEach(() => {
  setup()
  Element.prototype.scrollIntoView = vi.fn()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

it('marks the sign-in as not checked until the status arrives, then as not connected', async () => {
  let answer: (value: unknown) => void = () => {}
  electron.discordStatus = vi.fn(() => new Promise((resolve) => { answer = resolve }))
  render(<DiscordPanel />)
  expect(screen.getByRole('img', { name: 'Discord: Not checked' })).toBeTruthy()
  await act(async () => answer({ success: true, status: { ...connected, state: 'disconnected' } }))
  expect(screen.getByRole('img', { name: 'Discord: Not connected' })).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Connect' })).toBeTruthy()
})

it('shows watched channels with an eye', async () => {
  render(<DiscordPanel />)
  expect(await screen.findByRole('img', { name: 'Watched' })).toBeTruthy()
  expect(screen.getAllByRole('img', { name: 'Watched' })).toHaveLength(1)
})

it('says the history is loading instead of showing no messages', async () => {
  electron.discordChannelHistory = vi.fn(() => new Promise(() => {}))
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: /general/ }))
  expect(screen.getByText('Loading')).toBeTruthy()
  expect(screen.queryByText('No messages')).toBeNull()
})

it('shows why a send failed and keeps the message', async () => {
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: /general/ }))
  const box = screen.getByRole('textbox', { name: 'Discord message' })
  fireEvent.change(box, { target: { value: 'hello' } })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send' })))
  expect(screen.getByRole('alert').textContent).toBe('Not sent: Missing permission to post')
  expect((box as HTMLInputElement).value).toBe('hello')
})

it('marks unsaved settings, and clears the mark once they are saved', async () => {
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
  expect(await screen.findByRole('button', { name: 'Watch #builds' })).toBeTruthy()
  expect(screen.queryByText('Unsaved')).toBeNull()
  act(() => fireEvent.click(screen.getByRole('button', { name: 'Watch #builds' })))
  expect(screen.getByText('Unsaved')).toBeTruthy()
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))
  expect(electron.discordSaveConfig).toHaveBeenCalledWith({ projectMapping: { c1: 'arcrelay' }, monitoredChannels: ['c1', 'c2'], autoRespond: false })
  expect(screen.queryByText('Unsaved')).toBeNull()
})

it('shows a failed save on screen and keeps the edits marked unsaved', async () => {
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {})
  electron.discordSaveConfig = vi.fn(async () => ({ success: false, error: 'Disk full' }))
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
  act(() => fireEvent.click(screen.getByRole('switch', { name: /Auto-respond/ })))
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Save' })))
  expect(screen.getByRole('alert').textContent).toBe('Not saved: Disk full')
  expect(screen.getByText('Unsaved')).toBeTruthy()
  expect(alert).not.toHaveBeenCalled()
  expect(document.querySelector('[title]')).toBeNull()
})

it('draws each sign-in state with its own mark, and a not-yet-known one never as working or off', async () => {
  let answer: (value: unknown) => void = () => {}
  electron.discordStatus = vi.fn(() => new Promise((resolve) => { answer = resolve }))
  render(<DiscordPanel />)
  expect(screen.getByRole('img', { name: 'Discord: Not checked' }).querySelector('[data-state]')!.getAttribute('data-state')).toBe('unknown')
  await act(async () => answer({ success: true, status: { ...connected, state: 'connecting' } }))
  expect(screen.getByRole('img', { name: 'Discord: Connecting' }).querySelector('[data-state]')!.getAttribute('data-state')).toBe('busy')
})

it.each([
  ['disconnected', 'Not connected', 'off'],
  ['connected', 'Connected', 'working'],
  ['error', 'Failed', 'failed'],
] as const)('draws the sign-in state %s as %s', async (state, name, mark) => {
  setup({ ...connected, state, error: state === 'error' ? 'Invalid token' : null })
  render(<DiscordPanel />)
  expect((await screen.findByRole('img', { name: `Discord: ${name}` })).querySelector('[data-state]')!.getAttribute('data-state')).toBe(mark)
  if (state === 'error') expect(screen.getByText('Invalid token')).toBeTruthy()
})

it('shows a failed history load as an error, not as no messages', async () => {
  electron.discordChannelHistory = vi.fn(async () => ({ success: false, error: 'Missing access' }))
  render(<DiscordPanel />)
  const channel = await screen.findByRole('button', { name: /general/ })
  await act(async () => fireEvent.click(channel))
  expect(screen.getByText('Could not load messages: Missing access')).toBeTruthy()
  expect(screen.queryByText('No messages')).toBeNull()
})

it('marks a changed project name as unsaved', async () => {
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Project for #builds' }), { target: { value: 'ci' } })
  expect(screen.getByText('Unsaved')).toBeTruthy()
  fireEvent.change(screen.getByRole('textbox', { name: 'Project for #builds' }), { target: { value: '' } })
  expect(screen.queryByText('Unsaved')).toBeNull()
})

it('marks the selected tab with the shared tab style, which carries a bar and not only a colour', async () => {
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
  expect(screen.getByRole('button', { name: 'Settings' }).classList.contains('arcrelay-tab-active')).toBe(true)
  expect(screen.getByRole('button', { name: 'Messages' }).classList.contains('arcrelay-tab-active')).toBe(false)
})

it('names the auto-respond switch by its visible label', async () => {
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))
  expect(screen.getByRole('switch', { name: 'Auto-respond, local model only' })).toBeTruthy()
})

const msg = (id: string, channelId: string, content: string) =>
  ({ id, channelId, content, authorId: 'u', authorName: 'Ana', timestamp: '2026-01-01T00:00:00Z', isBot: false })

it('shows a live message only in its own channel', async () => {
  let live: (data: unknown) => void = () => {}
  electron.discordOnMessage = vi.fn((callback) => { live = callback; return () => {} })
  render(<DiscordPanel />)
  const general = await screen.findByRole('button', { name: /general/ })
  await act(async () => fireEvent.click(general))
  act(() => live({ message: msg('2', 'c2', 'from builds'), projectName: '' }))
  act(() => live({ message: msg('3', 'c1', 'from general'), projectName: '' }))
  expect(screen.queryByText('from builds')).toBeNull()
  expect(screen.getByText('from general')).toBeTruthy()
})

it('drops a late history answer for a channel that is no longer open', async () => {
  const answers: Record<string, (value: unknown) => void> = {}
  electron.discordChannelHistory = vi.fn((id: string) => new Promise((resolve) => { answers[id] = resolve }))
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: /general/ }))
  fireEvent.click(screen.getByRole('button', { name: /builds/ }))
  await act(async () => answers.c2({ success: true, messages: [msg('5', 'c2', 'builds history')] }))
  await act(async () => answers.c1({ success: true, messages: [msg('4', 'c1', 'general history')] }))
  expect(screen.getByText('builds history')).toBeTruthy()
  expect(screen.queryByText('general history')).toBeNull()
})

it('ignores a late history failure for a channel that is no longer open', async () => {
  const answers: Record<string, (value: unknown) => void> = {}
  electron.discordChannelHistory = vi.fn((id: string) => new Promise((resolve) => { answers[id] = resolve }))
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: /general/ }))
  fireEvent.click(screen.getByRole('button', { name: /builds/ }))
  await act(async () => answers.c2({ success: true, messages: [msg('5', 'c2', 'builds history')] }))
  await act(async () => answers.c1({ success: false, error: 'Missing access' }))
  expect(screen.queryByText(/Could not load messages/)).toBeNull()
})

it('ignores a late history error for a channel that is no longer open', async () => {
  const answers: Record<string, { resolve: (value: unknown) => void; reject: (e: Error) => void }> = {}
  electron.discordChannelHistory = vi.fn((id: string) => new Promise((resolve, reject) => { answers[id] = { resolve, reject } }))
  render(<DiscordPanel />)
  fireEvent.click(await screen.findByRole('button', { name: /general/ }))
  fireEvent.click(screen.getByRole('button', { name: /builds/ }))
  await act(async () => answers.c2.resolve({ success: true, messages: [msg('5', 'c2', 'builds history')] }))
  await act(async () => answers.c1.reject(new Error('IPC gone')))
  expect(screen.queryByText(/Could not load messages/)).toBeNull()
  expect(screen.getByText('builds history')).toBeTruthy()
})
