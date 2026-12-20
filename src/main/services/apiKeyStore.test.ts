import { beforeEach, describe, expect, it, vi } from 'vitest'

const settings = new Map<string, string>()
const encryption = { available: true }

vi.mock('../database/operations', () => ({
  getSetting: (key: string) => settings.get(key) ?? null,
  setSetting: (key: string, value: string) => { settings.set(key, value) },
}))
vi.mock('../logger', () => ({ log: { error: vi.fn() } }))
vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => encryption.available,
    encryptString: (text: string) => Buffer.from([...text].reverse().join('')),
    decryptString: (data: Buffer) => [...data.toString()].reverse().join(''),
  },
}))

import { getApiKeyFromDb, hasApiKeyInDb, setApiKeyInDb } from './apiKeyStore'

describe('apiKeyStore', () => {
  beforeEach(() => { settings.clear(); encryption.available = true })

  it('never writes the plain key, and reads it back', () => {
    setApiKeyInDb(' sk-test-123 ')
    expect([...settings.values()].join()).not.toContain('sk-test-123')
    expect(getApiKeyFromDb()).toBe('sk-test-123')
  })

  it('encrypts a key saved by an older version when it is first read', () => {
    settings.set('claude-api-key', 'sk-old')
    expect(getApiKeyFromDb()).toBe('sk-old')
    expect(settings.get('claude-api-key')).not.toContain('sk-old')
    expect(getApiKeyFromDb()).toBe('sk-old')
  })

  it('still reads an older plain key when encryption is unavailable', () => {
    encryption.available = false
    settings.set('claude-api-key', 'sk-old')
    expect(getApiKeyFromDb()).toBe('sk-old')
  })

  it('refuses to save when encryption is unavailable', () => {
    encryption.available = false
    expect(() => setApiKeyInDb('sk-test')).toThrow(/encrypt/i)
    expect(settings.size).toBe(0)
  })

  it('clears the key when saved empty', () => {
    setApiKeyInDb('sk-test')
    setApiKeyInDb('')
    expect(hasApiKeyInDb()).toBe(false)
  })
})
