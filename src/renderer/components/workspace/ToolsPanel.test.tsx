import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import ToolsPanel from './ToolsPanel'
import { usePluginStore } from '../../stores/pluginStore'
import { useServiceStore } from '../../stores/serviceStore'
import { useToolExecutionStore } from '../../stores/toolExecutionStore'
import { useConversationStore } from '../../stores/conversationStore'

const initialServices = useServiceStore.getState().services
const setFabric = (fields: { running: boolean | null; problem?: string; checkedAt?: number }) =>
  useServiceStore.setState({ services: initialServices.map((service) => service.name === 'fabric' ? { ...service, ...fields } : service) })

beforeEach(() => {
  useServiceStore.setState({ services: initialServices, monitor: null })
  useToolExecutionStore.setState({ patterns: ['summarize', 'explain_code'], patternsAreSample: false, loadingPatterns: false, runs: [], loadPatterns: vi.fn(async () => {}) })
  usePluginStore.setState({ plugins: [], activePlugin: null })
  useConversationStore.setState({ conversations: [], activeConversationId: null })
})

it('labels the pattern list as a sample when Fabric did not return its own', () => {
  useToolExecutionStore.setState({ patternsAreSample: true })
  setFabric({ running: false, problem: 'fabric: command not found', checkedAt: 1 })
  render(<ToolsPanel />)
  expect(screen.getByText(/sample list/i)).toBeTruthy()
  expect(screen.getByText('fabric: command not found')).toBeTruthy()
})

it('does not call the list a sample when Fabric returned it', () => {
  setFabric({ running: true, checkedAt: 1 })
  render(<ToolsPanel />)
  expect(screen.queryByText(/sample/i)).toBeNull()
})

it('draws an unchecked Fabric as not checked, never as offline', () => {
  setFabric({ running: null })
  render(<ToolsPanel />)
  expect(screen.getByRole('img', { name: /not checked/i })).toBeTruthy()
  expect(screen.queryByText(/offline/i)).toBeNull()
})

it('keeps pattern descriptions in tooltips and marks the chosen pattern', () => {
  render(<ToolsPanel />)
  const summarize = screen.getByRole('button', { name: 'Summarize' })
  expect(summarize.getAttribute('aria-pressed')).toBe('true')
  // A check shape, not only the border colour, shows the choice.
  expect(summarize.querySelector('svg')).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Explain Code' }).querySelector('svg')).toBeNull()
  expect(summarize.getAttribute('aria-description')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Explain Code' }))
  expect(screen.getByRole('button', { name: 'Explain Code' }).getAttribute('aria-pressed')).toBe('true')
})

it('says why Run is unavailable instead of greying it out silently', () => {
  setFabric({ running: false, problem: 'fabric: command not found', checkedAt: 1 })
  render(<ToolsPanel />)
  const run = screen.getByRole('button', { name: 'Run' })
  expect(run.getAttribute('aria-disabled')).toBe('true')
  expect(run.getAttribute('aria-description')).toBe('Fabric is not working')
})

it('installs a plugin from this panel and shows why it failed', async () => {
  const installFromFile = vi.fn(async () => ({ success: false, error: 'Not a plugin file' }))
  usePluginStore.setState({ installFromFile })
  render(<ToolsPanel />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Install plugin' })))
  expect(installFromFile).toHaveBeenCalledOnce()
  expect(screen.getByText('Not a plugin file')).toBeTruthy()
})

it('names every control for a screen reader and uses no title attributes', () => {
  usePluginStore.setState({
    plugins: [{ id: 'p', name: 'Reviewer', icon: '', description: 'Reviews code', commands: ['/review'], targetStages: ['draft'], architectureRole: 'stage', executionBoundary: 'local', entrySurfaces: ['chat'], stability: 'beta' } as never],
  })
  const { container } = render(<ToolsPanel />)
  for (const control of screen.getAllByRole('button')) expect(control.getAttribute('aria-label') || control.textContent?.trim()).toBeTruthy()
  expect(screen.getByRole('combobox', { name: 'Plugin' })).toBeTruthy()
  expect(screen.getByRole('textbox', { name: 'Search patterns' })).toBeTruthy()
  expect(screen.getByRole('textbox', { name: 'Pattern input' })).toBeTruthy()
  expect(container.querySelector('[title]')).toBeNull()
})

it('runs only when nothing blocks it, and says each reason', () => {
  setFabric({ running: true, checkedAt: 1 })
  const runPattern = vi.fn(() => 'r1')
  useToolExecutionStore.setState({ runPattern })
  render(<ToolsPanel />)
  const run = screen.getByRole('button', { name: 'Run' })
  expect(run.getAttribute('aria-description')).toBe('Add input first')
  fireEvent.click(run)
  expect(runPattern).not.toHaveBeenCalled()
  fireEvent.change(screen.getByRole('textbox', { name: 'Pattern input' }), { target: { value: 'text' } })
  expect(run.getAttribute('aria-disabled')).toBeNull()
  fireEvent.click(run)
  expect(runPattern).toHaveBeenCalledWith('summarize', 'text', undefined)
})

it('blocks a second run while one is running, and stops it', () => {
  setFabric({ running: true, checkedAt: 1 })
  const runPattern = vi.fn(() => 'r2')
  const abortRun = vi.fn()
  useToolExecutionStore.setState({ runPattern, abortRun, runs: [{ id: 'r1', title: 'Summarize', status: 'running' } as never] })
  render(<ToolsPanel />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Pattern input' }), { target: { value: 'text' } })
  const run = screen.getByRole('button', { name: 'Run' })
  expect(run.getAttribute('aria-description')).toBe('Summarize is still running')
  fireEvent.click(run)
  expect(runPattern).not.toHaveBeenCalled()
  expect(screen.getByRole('img', { name: 'Summarize running' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Stop Summarize' }))
  expect(abortRun).toHaveBeenCalledWith('r1')
})

it('asks for a pattern before running when none exists', () => {
  setFabric({ running: true, checkedAt: 1 })
  useToolExecutionStore.setState({ patterns: [] })
  render(<ToolsPanel />)
  expect(screen.getByText('No patterns')).toBeTruthy()
  fireEvent.change(screen.getByRole('textbox', { name: 'Pattern input' }), { target: { value: 'text' } })
  expect(screen.getByRole('button', { name: 'Run' }).getAttribute('aria-description')).toBe('Choose a pattern first')
})

it('shows loading, no match and failed install as different displays', async () => {
  let finish: (value: { success: boolean; error?: string }) => void = () => {}
  usePluginStore.setState({ installFromFile: vi.fn(() => new Promise<{ success: boolean; error?: string }>((resolve) => { finish = resolve })) })
  useToolExecutionStore.setState({ loadingPatterns: true })
  const { unmount } = render(<ToolsPanel />)
  expect(screen.getByText('Loading patterns')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Install plugin' }))
  expect(screen.getByRole('button', { name: 'Install plugin' }).getAttribute('aria-disabled')).toBe('true')
  await act(async () => finish({ success: false, error: 'Bad manifest' }))
  expect(screen.getByRole('img', { name: 'Install failed' })).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toMatch(/Bad manifest/)
  unmount()
  useToolExecutionStore.setState({ loadingPatterns: false })
  render(<ToolsPanel />)
  fireEvent.change(screen.getByRole('textbox', { name: 'Search patterns' }), { target: { value: 'zzz' } })
  expect(screen.getByText('No pattern matches')).toBeTruthy()
  fireEvent.change(screen.getByRole('textbox', { name: 'Search patterns' }), { target: { value: 'explain' } })
  expect(screen.getAllByRole('button', { name: 'Explain Code' })).toHaveLength(1)
})

it('shows an install that threw as failed, and lets the person try again', async () => {
  usePluginStore.setState({ installFromFile: vi.fn(async () => { throw new Error('IPC gone') }) })
  render(<ToolsPanel />)
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Install plugin' })))
  expect(screen.getByText(/IPC gone/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Install plugin' }).getAttribute('aria-disabled')).toBeNull()
})

it('puts the last six thread messages in the input', () => {
  const messages = Array.from({ length: 8 }, (_, i) => ({ role: 'user', content: `m${i}` }))
  useConversationStore.setState({ conversations: [{ id: 'c', title: 'Thread', messages } as never], activeConversationId: 'c' })
  render(<ToolsPanel />)
  fireEvent.click(screen.getByRole('button', { name: 'Use the active thread as input' }))
  const input = screen.getByRole('textbox', { name: 'Pattern input' }) as HTMLTextAreaElement
  expect(input.value.startsWith('user: m2')).toBe(true)
  expect(input.value.includes('m1\n')).toBe(false)
})

it('keeps plugin details, activation and the folder reachable', () => {
  const activatePlugin = vi.fn()
  const deactivatePlugin = vi.fn()
  const openPluginsDir = vi.fn()
  const plugin = { id: 'p', name: 'Reviewer', icon: '', description: 'Reviews code.', commands: ['/review'], targetStages: ['draft'], architectureRole: 'stage', executionBoundary: 'local', entrySurfaces: ['chat'], stability: 'beta' }
  usePluginStore.setState({ plugins: [plugin as never], activatePlugin, deactivatePlugin, openPluginsDir })
  const { rerender } = render(<ToolsPanel />)
  const about = screen.getByRole('button', { name: 'About Reviewer' }).getAttribute('aria-description') ?? ''
  for (const part of ['Reviews code.', 'stage', 'local', 'chat', 'beta']) expect(about).toContain(part)
  expect(screen.getByText('/review')).toBeTruthy()
  expect(screen.getByText('draft')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Activate' }))
  expect(activatePlugin).toHaveBeenCalledWith('p')
  fireEvent.click(screen.getByRole('button', { name: 'Open plugins folder' }))
  expect(openPluginsDir).toHaveBeenCalled()
  act(() => usePluginStore.setState({ activePlugin: plugin as never }))
  rerender(<ToolsPanel />)
  expect(screen.getByRole('img', { name: 'Reviewer is active' })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Deactivate' }))
  expect(deactivatePlugin).toHaveBeenCalled()
})

it('titles the plugins section as a sub-section heading under its module', () => {
  render(<ToolsPanel />)
  expect(screen.getByRole('heading', { level: 3, name: 'Plugins' })).toBeTruthy()
})
