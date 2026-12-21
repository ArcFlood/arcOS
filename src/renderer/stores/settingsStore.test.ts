import { beforeEach, expect, it, vi } from 'vitest'

const set = vi.fn()
const get = vi.fn()
const apiKeyHas = vi.fn()
vi.stubGlobal('window', { electron: { db: { settings: { get, set } }, apiKeyHas } })

import { useSettingsStore } from './settingsStore'

// Call counts would otherwise carry over from whichever test ran before.
beforeEach(() => vi.clearAllMocks())

it('shows the policy that was saved when the user declines a looser one', async () => {
  set.mockResolvedValue({ success: true, permissionPolicy: 'readonly' })
  useSettingsStore.getState().updateSettings({ permissionPolicy: 'unrestricted', routingMode: 'auto' })
  await vi.waitFor(() => expect(useSettingsStore.getState().settings.permissionPolicy).toBe('readonly'))
  expect(useSettingsStore.getState().settings.routingMode).toBe('auto')
  expect(set).toHaveBeenCalledTimes(1)
})

it('does not replace the settings object when the policy already matches', async () => {
  set.mockResolvedValue({ success: true, permissionPolicy: 'workspace-only' })
  useSettingsStore.getState().updateSettings({ permissionPolicy: 'workspace-only' })
  const before = useSettingsStore.getState().settings
  await Promise.resolve()
  await Promise.resolve()
  expect(useSettingsStore.getState().settings).toBe(before)
})

it.each(['not json', 'null', '{"permissionPolicy":"admin"}'])('shows the enforced policy when the saved settings are %j', async (value) => {
  get.mockResolvedValue({ success: true, value, permissionPolicy: 'readonly' })
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, permissionPolicy: 'workspace-only' } }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await useSettingsStore.getState().loadFromDb()
  expect(useSettingsStore.getState().settings.permissionPolicy).toBe('readonly')
})

it('goes back to the saved settings and logs when a save fails', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  get.mockResolvedValue({ success: true, value: '{"permissionPolicy":"unrestricted"}', permissionPolicy: 'unrestricted' })
  set.mockResolvedValue({ success: false, error: 'disk full' })
  useSettingsStore.getState().updateSettings({ permissionPolicy: 'readonly' })
  await vi.waitFor(() => expect(useSettingsStore.getState().settings.permissionPolicy).toBe('unrestricted'))
  expect(JSON.stringify(logged.mock.calls)).toContain('disk full')
})

it('keeps the chosen policy when the reply does not name one, as in demo mode', async () => {
  set.mockResolvedValue({ success: true })
  useSettingsStore.getState().updateSettings({ permissionPolicy: 'ask' })
  await new Promise((resolve) => setTimeout(resolve))
  expect(useSettingsStore.getState().settings.permissionPolicy).toBe('ask')
})

it('still looks for the Claude key when saved settings cannot be read', async () => {
  get.mockRejectedValue(new Error('database locked'))
  apiKeyHas.mockResolvedValue({ hasKey: true })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await useSettingsStore.getState().loadFromDb()
  expect(useSettingsStore.getState().hasApiKey).toBe(true)
})

it('leaves the Claude key not checked yet when the check fails', async () => {
  get.mockResolvedValue(null)
  apiKeyHas.mockRejectedValue(new Error('no answer'))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  useSettingsStore.setState({ hasApiKey: null })
  await useSettingsStore.getState().loadFromDb()
  expect(useSettingsStore.getState().hasApiKey).toBeNull()
})

it('loads an old settings file that still has the removed Extended Thinking setting, and drops it', async () => {
  get.mockResolvedValue({ success: true, value: '{"extendedThinking":true,"routingMode":"auto","ollamaModel":"llama3"}', permissionPolicy: 'workspace-only' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await useSettingsStore.getState().loadFromDb()
  const { settings } = useSettingsStore.getState()
  expect(settings.routingMode).toBe('auto')
  expect(settings.ollamaModel).toBe('llama3')
  expect(settings).not.toHaveProperty('extendedThinking')
})

it('loads an old settings file that still has the removed Start Ollama switch, and drops it', async () => {
  get.mockResolvedValue({ success: true, value: '{"autoStartOllama":true,"routingMode":"haiku"}', permissionPolicy: 'workspace-only' })
  await useSettingsStore.getState().loadFromDb()
  const { settings } = useSettingsStore.getState()
  expect(settings.routingMode).toBe('haiku')
  expect(settings).not.toHaveProperty('autoStartOllama')
})
