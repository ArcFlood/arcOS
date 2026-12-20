import type { IpcMain } from 'electron'
import {
  clearSpending,
  deleteConversation,
  getConversationTitle,
  insertSpending,
  listConversations,
  listMessages,
  listSpending,
  upsertConversation,
  upsertMessage,
  type DbConversation,
  type DbMessage,
  type DbSpendingRecord,
} from '../database/operations'
import { getSetting, setSetting } from '../database/operations'
import { APP_SETTINGS_DB_KEY, enforceWritePermission, getPermissionPolicy, saveAppSettings } from '../permissions/policy'
import { CLAUDE_API_KEY_DB } from '../services/apiKeyStore'
import { optionalString, requireNumber, requireObject, requireString, requireStringValue } from './validation'

// The renderer may only set or test the Claude key, through apiKeyIpc.
function requireSettingsKey(value: unknown): string {
  const key = requireString(value, 'settings key', 200)
  if (key === CLAUDE_API_KEY_DB) throw new Error('This setting is not available to the renderer')
  return key
}

function requireDbConversation(value: unknown): DbConversation {
  const obj = requireObject(value, 'conversation')
  return {
    id: requireString(obj.id, 'conversation id', 200),
    title: requireString(obj.title, 'conversation title', 500),
    created_at: requireNumber(obj.created_at, 'conversation created_at'),
    updated_at: requireNumber(obj.updated_at, 'conversation updated_at'),
    tags: requireString(obj.tags, 'conversation tags', 20_000),
    total_cost: requireNumber(obj.total_cost, 'conversation total_cost'),
  }
}

function requireDbMessage(value: unknown): DbMessage {
  const obj = requireObject(value, 'message')
  return {
    id: requireString(obj.id, 'message id', 200),
    conversation_id: requireString(obj.conversation_id, 'message conversation_id', 200),
    role: requireString(obj.role, 'message role', 50),
    content: requireStringValue(obj.content, 'message content', 1_000_000),
    model: optionalString(obj.model, 'message model', 200) ?? null,
    model_label: optionalString(obj.model_label, 'message model label', 200) ?? null,
    cost: requireNumber(obj.cost, 'message cost'),
    timestamp: requireNumber(obj.timestamp, 'message timestamp'),
    routing_reason: optionalString(obj.routing_reason, 'message routing reason', 10_000) ?? null,
  }
}

function requireDbSpendingRecord(value: unknown): DbSpendingRecord {
  const obj = requireObject(value, 'spending record')
  return {
    id: requireString(obj.id, 'spending id', 200),
    date: requireString(obj.date, 'spending date', 100),
    model: requireString(obj.model, 'spending model', 200),
    amount: requireNumber(obj.amount, 'spending amount'),
    conversation_id: optionalString(obj.conversation_id, 'spending conversation id', 200) ?? null,
  }
}

export function registerDatabaseIpc(ipcMain: IpcMain): void {
  ipcMain.handle('db:conversations:list', () => {
    try { return { success: true, data: listConversations() } }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:conversations:save', (_event, conv: DbConversation) => {
    try { upsertConversation(requireDbConversation(conv)); return { success: true } }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:conversations:delete', (_event, id: string) => {
    try {
      const conversationId = requireString(id, 'conversation id', 200)
      const title = getConversationTitle(conversationId)
      const denied = enforceWritePermission('permanently delete a conversation', undefined, {
        content: title === null ? `Conversation id ${conversationId} (not found)` : `Conversation: ${title}`,
      })
      if (denied) return denied
      deleteConversation(conversationId)
      return { success: true }
    }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:messages:list', (_event, conversationId: string) => {
    try { return { success: true, data: listMessages(requireString(conversationId, 'conversation id', 200)) } }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:messages:save', (_event, msg: DbMessage) => {
    try { upsertMessage(requireDbMessage(msg)); return { success: true } }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:spending:list', () => {
    try { return { success: true, data: listSpending() } }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:spending:add', (_event, record: DbSpendingRecord) => {
    try { insertSpending(requireDbSpendingRecord(record)); return { success: true } }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:spending:clear', () => {
    try {
      const denied = enforceWritePermission('permanently delete all spending records', undefined, {
        content: `${listSpending().length} spending records`,
      })
      if (denied) return denied
      clearSpending()
      return { success: true }
    }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:settings:get', (_event, key: string) => {
    try {
      const settingsKey = requireSettingsKey(key)
      const value = getSetting(settingsKey)
      return settingsKey === APP_SETTINGS_DB_KEY
        ? { success: true, value, permissionPolicy: getPermissionPolicy() }
        : { success: true, value }
    }
    catch (e) { return { success: false, error: String(e) } }
  })
  ipcMain.handle('db:settings:set', (_event, key: string, value: string) => {
    try {
      const settingsKey = requireSettingsKey(key)
      const settingsValue = requireStringValue(value, 'settings value', 1_000_000)
      if (settingsKey === APP_SETTINGS_DB_KEY) return { success: true, permissionPolicy: saveAppSettings(settingsValue) }
      setSetting(settingsKey, settingsValue)
      return { success: true }
    }
    catch (e) { return { success: false, error: String(e) } }
  })
}
