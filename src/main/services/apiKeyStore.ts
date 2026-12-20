import { safeStorage } from 'electron'
import { getSetting, setSetting } from '../database/operations'
import { log } from '../logger'

export const CLAUDE_API_KEY_DB = 'claude-api-key'
const ENCRYPTED_PREFIX = 'enc:v1:'

export function getApiKeyFromDb(): string {
  try {
    const stored = getSetting(CLAUDE_API_KEY_DB) ?? ''
    if (stored.startsWith(ENCRYPTED_PREFIX)) {
      return safeStorage.decryptString(Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), 'base64'))
    }
    // Older versions saved the key as plain text: encrypt it on first read.
    if (stored && safeStorage.isEncryptionAvailable()) setApiKeyInDb(stored)
    return stored
  } catch (error) {
    log.error('Could not read the Claude API key', String(error))
    return ''
  }
}

export function setApiKeyInDb(key: string): void {
  const trimmed = key.trim()
  if (!trimmed) {
    setSetting(CLAUDE_API_KEY_DB, '')
    return
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Cannot encrypt the API key on this system, so it was not saved.')
  }
  setSetting(CLAUDE_API_KEY_DB, ENCRYPTED_PREFIX + safeStorage.encryptString(trimmed).toString('base64'))
}

export function hasApiKeyInDb(): boolean {
  return getApiKeyFromDb().length > 0
}
