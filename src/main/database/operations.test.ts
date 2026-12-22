import { beforeEach, expect, it, vi } from 'vitest'
import { SCHEMA } from './schema'

// better-sqlite3 is built for Electron, so the test runs the same SQL on Node's own SQLite.
const state = vi.hoisted(() => {
  const { DatabaseSync } = process.getBuiltinModule('node:sqlite')
  return { db: new DatabaseSync(':memory:'), DatabaseSync }
})
vi.mock('./db', () => ({
  getDb: () => ({
    prepare: (sql: string) => state.db.prepare(sql),
    transaction: (work: () => void) => () => {
      state.db.exec('BEGIN')
      try {
        work()
        state.db.exec('COMMIT')
      } catch (error) {
        state.db.exec('ROLLBACK')
        throw error
      }
    },
  }),
}))

import { listConversations, listMessages, saveConversation, type DbMessage } from './operations'

const conversation = { id: 'c1', title: 'Trip', created_at: 1, updated_at: 1, tags: '[]', total_cost: 0 }
const message: DbMessage = { id: 'm1', conversation_id: 'c1', role: 'user', content: 'hi', model: null, model_label: null, cost: 0, timestamp: 1, routing_reason: null }

beforeEach(() => {
  state.db = new state.DatabaseSync(':memory:')
  state.db.exec(SCHEMA)
})

it('saves the conversation and the message together', () => {
  saveConversation(conversation, message)
  expect(listConversations()).toHaveLength(1)
  expect(listMessages('c1')).toMatchObject([{ id: 'm1', content: 'hi' }])
})

it('saves a conversation without a message', () => {
  saveConversation(conversation, null)
  expect(listConversations()).toHaveLength(1)
})

it('leaves the conversation as it was when its message cannot be saved', () => {
  saveConversation(conversation, null)
  expect(() => saveConversation({ ...conversation, title: 'Changed' }, { ...message, content: null as never })).toThrow()
  expect(listConversations()).toMatchObject([{ title: 'Trip' }])
  expect(listMessages('c1')).toEqual([])
})
