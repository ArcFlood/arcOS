import { expect, it, vi } from 'vitest'

it('still looks for the Claude key when saved settings cannot be read', async () => {
  vi.stubGlobal('window', {
    electron: {
      db: { settings: { get: async () => { throw new Error('database locked') } } },
      apiKeyHas: async () => ({ hasKey: true }),
    },
  })
  const { useSettingsStore } = await import('./settingsStore')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await useSettingsStore.getState().loadFromDb()
  expect(useSettingsStore.getState().hasApiKey).toBe(true)
  vi.unstubAllGlobals()
})

it('leaves the Claude key not checked yet when the check fails', async () => {
  vi.stubGlobal('window', {
    electron: {
      db: { settings: { get: async () => null } },
      apiKeyHas: async () => { throw new Error('no answer') },
    },
  })
  const { useSettingsStore } = await import('./settingsStore')
  useSettingsStore.setState({ hasApiKey: null })
  await useSettingsStore.getState().loadFromDb()
  expect(useSettingsStore.getState().hasApiKey).toBeNull()
  vi.unstubAllGlobals()
})
