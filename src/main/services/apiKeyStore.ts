import { safeStorage } from 'electron'
import { getSetting, setSetting } from '../database/operations'
import { log } from '../logger'

const CLAUDE_API_KEY_DB = 'claude-api-key'
// Stored format for encrypted values: `enc:v1:<base64 ciphertext>`.
// Anything without this prefix is treated as legacy plaintext and migrated
// to encrypted-at-rest on first read (when OS encryption is available).
const ENC_PREFIX = 'enc:v1:'

function canEncrypt(): boolean {
  try {
    return safeStorage.isEncryptionAvailable()
  } catch {
    return false
  }
}

function encryptValue(plain: string): string {
  return ENC_PREFIX + safeStorage.encryptString(plain).toString('base64')
}

function decryptValue(stored: string): string {
  const b64 = stored.slice(ENC_PREFIX.length)
  return safeStorage.decryptString(Buffer.from(b64, 'base64'))
}

export function getApiKeyFromDb(): string {
  try {
    const stored = getSetting(CLAUDE_API_KEY_DB) ?? ''
    if (!stored) return ''

    if (stored.startsWith(ENC_PREFIX)) {
      try {
        return decryptValue(stored)
      } catch {
        // The ciphertext was written under a different OS user/keychain and
        // cannot be decrypted here. Surface as "not set" rather than crash.
        log.warn('Stored API key could not be decrypted on this machine.')
        return ''
      }
    }

    // Legacy plaintext value — migrate to encrypted-at-rest on first read.
    if (canEncrypt()) {
      try {
        setSetting(CLAUDE_API_KEY_DB, encryptValue(stored))
        log.info('Migrated plaintext API key to encrypted-at-rest storage.')
      } catch {
        // Best-effort migration; fall through and return the plaintext value.
      }
    }
    return stored
  } catch {
    return ''
  }
}

export function setApiKeyInDb(key: string): void {
  const trimmed = key.trim()
  if (trimmed && canEncrypt()) {
    try {
      setSetting(CLAUDE_API_KEY_DB, encryptValue(trimmed))
      return
    } catch {
      // Fall back to plaintext if encryption fails at runtime.
      log.warn('safeStorage encryption failed; storing API key unencrypted.')
    }
  }
  setSetting(CLAUDE_API_KEY_DB, trimmed)
}

export function hasApiKeyInDb(): boolean {
  // Presence check only — avoids a decrypt round-trip and still reports true
  // for values that exist but can't be decrypted on this machine.
  try {
    return (getSetting(CLAUDE_API_KEY_DB) ?? '').length > 0
  } catch {
    return false
  }
}
