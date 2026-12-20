import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { fakeElectron, seedWorkspace } from './fakeElectron.ts'

const LAYOUT_KEY = 'arcos-workspace-v2'
const storage = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  },
})

beforeEach(() => storage.clear())

test('a first visit opens Terminal, Routing and Transparency', () => {
  seedWorkspace()
  const { layout } = JSON.parse(storage.get(LAYOUT_KEY)!)
  assert.deepEqual(layout.modules.map((module: { panelId: string }) => module.panelId), ['chat', 'routing', 'transparency'])
})

test('a rearranged workspace is kept', () => {
  storage.set(LAYOUT_KEY, '{"layout":{"rows":2,"columns":2,"modules":[]}}')
  seedWorkspace()
  assert.equal(JSON.parse(storage.get(LAYOUT_KEY)!).layout.rows, 2)
})

test('every Terminal in the saved workspace has a conversation after a reload', async () => {
  storage.set(LAYOUT_KEY, JSON.stringify({
    layout: { modules: [{ conversationId: 'a' }] },
    pages: [{ layout: { modules: [{ conversationId: 'a' }, { conversationId: 'b' }] } }],
  }))
  const { data } = await fakeElectron.db.conversations.list()
  assert.deepEqual(data?.map((row) => row.id), ['a', 'b'])
})

test('saved settings can be read back', async () => {
  await fakeElectron.db.settings.set('app-settings', '{"routingMode":"auto"}')
  assert.equal((await fakeElectron.db.settings.get('app-settings')).value, '{"routingMode":"auto"}')
})

test('the runtime status succeeds, because Dev Tools retries a failure forever', async () => {
  const { success, status } = await fakeElectron.codingRuntimeStatus()
  assert.ok(success && status)
})
