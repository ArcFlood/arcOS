import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import PromptInspectorPanel from './PromptInspectorPanel'
import { useConversationStore } from '../../stores/conversationStore'
import { usePluginStore } from '../../stores/pluginStore'
import { loadArcPrompt } from '../../services/arcLoader'
import { Conversation } from '../../stores/types'

vi.mock('../../services/arcLoader', () => ({ loadArcPrompt: vi.fn() }))

const SYSTEM = 's'.repeat(40) // 10 tokens at four characters each
const message = (role: 'user' | 'assistant', length: number, id: string) => ({ id, role, content: 'x'.repeat(length), timestamp: 0 })

beforeEach(() => {
  vi.mocked(loadArcPrompt).mockResolvedValue({ prompt: SYSTEM, source: '/prompts/core.md' })
  usePluginStore.setState({ activePlugin: null })
  useConversationStore.setState({
    activeConversationId: 'c',
    conversations: [{ id: 'c', messages: [message('user', 8, '1'), message('assistant', 12, '2'), message('user', 20, '3')] } as unknown as Conversation],
  })
})

it('shows one bar of what fills the prompt, marked as an estimate, with every number', async () => {
  render(<PromptInspectorPanel />)
  const bar = await screen.findByRole('img', { name: /^Prompt size, estimate:/ })
  expect(bar.getAttribute('aria-label')).toBe('Prompt size, estimate: system prompt 10, recent messages 6, latest message 5 tokens')
  expect(screen.getByText(/estimate/i)).toBeTruthy()
  expect(screen.getByText('~21 tokens')).toBeTruthy()
  for (const [name, tokens] of [['System prompt', '10'], ['Recent messages', '6'], ['Latest message', '5']]) {
    expect(screen.getByText(name).parentElement!.textContent).toContain(tokens)
  }
})

it('has no Extended Thinking line', async () => {
  render(<PromptInspectorPanel />)
  await screen.findByRole('img', { name: /^Prompt size/ })
  expect(document.body.textContent).not.toMatch(/thinking/i)
})

it('keeps the message counts and what the numbers mean in the info tooltip', async () => {
  render(<PromptInspectorPanel />)
  const info = await screen.findByRole('button', { name: 'About these numbers' })
  // Recent messages leave out the latest one, which has its own part of the bar.
  expect(info.getAttribute('aria-description')).toMatch(/1 from you and 1 from the model, of 3 in this chat/)
  expect(info.getAttribute('aria-description')).toMatch(/four characters/)
})

it('warns in words when the real prompt was not found', async () => {
  vi.mocked(loadArcPrompt).mockResolvedValue({ prompt: SYSTEM, source: 'fallback' })
  render(<PromptInspectorPanel />)
  expect(await screen.findByText(/Real prompt not found/)).toBeTruthy()
  expect(screen.getByRole('img', { name: 'Working, with a problem' })).toBeTruthy()
})

it('shows Loading, not an empty bar, until the prompt is read', () => {
  vi.mocked(loadArcPrompt).mockReturnValue(new Promise(() => {}))
  render(<PromptInspectorPanel />)
  expect(screen.getByText('Loading')).toBeTruthy()
  expect(screen.queryByRole('img', { name: /^Prompt size/ })).toBeNull()
})

it('unfolds the system prompt with a named icon button and no title attributes', async () => {
  const { container } = render(<PromptInspectorPanel />)
  const toggle = await screen.findByRole('button', { name: 'Show the whole system prompt' })
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(container.querySelector('[title]')).toBeNull()
})

it('counts only the last six messages as recent', async () => {
  // Seven messages of four characters each; the window holds the last six, and the latest has its own part.
  const roles = ['user', 'assistant', 'user', 'assistant', 'user', 'assistant', 'user'] as const
  useConversationStore.setState({
    activeConversationId: 'c',
    conversations: [{ id: 'c', messages: roles.map((role, index) => message(role, 4, String(index))) } as unknown as Conversation],
  })
  render(<PromptInspectorPanel />)
  const bar = await screen.findByRole('img', { name: /^Prompt size, estimate:/ })
  // Five recent messages joined by blank lines: 5 * 4 + 4 * 2 = 28 characters, 7 tokens.
  expect(bar.getAttribute('aria-label')).toContain('recent messages 7, latest message 1')
})

it('measures the active plugin prompt without waiting for the core prompt, and gives no fallback warning', async () => {
  vi.mocked(loadArcPrompt).mockResolvedValue({ prompt: SYSTEM, source: 'fallback' })
  usePluginStore.setState({ activePlugin: { name: 'Coder', systemPrompt: 'p'.repeat(20) } as never })
  render(<PromptInspectorPanel />)
  const bar = await screen.findByRole('img', { name: /^Prompt size, estimate:/ })
  expect(bar.getAttribute('aria-label')).toContain('system prompt 5,')
  expect(screen.getByText('plugin:Coder')).toBeTruthy()
  await Promise.resolve()
  expect(screen.queryByText(/Real prompt not found/)).toBeNull()
})

it('does not show Loading while a plugin prompt is active', () => {
  vi.mocked(loadArcPrompt).mockReturnValue(new Promise(() => {}))
  usePluginStore.setState({ activePlugin: { name: 'Coder', systemPrompt: 'p'.repeat(20) } as never })
  render(<PromptInspectorPanel />)
  expect(screen.queryByText('Loading')).toBeNull()
  expect(screen.getByRole('img', { name: /^Prompt size, estimate:/ })).toBeTruthy()
})
