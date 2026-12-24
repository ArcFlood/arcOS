import { expect, it, vi } from 'vitest'
import { readFileSync } from 'fs'

const calls = vi.hoisted(() => [] as string[][])
vi.mock('electron', () => ({
  app: {
    getPath: () => '/data',
    setName: (name: string) => calls.push(['name', name]),
    setPath: (key: string, value: string) => calls.push([key, value]),
  },
}))
import { keepStoredIdentity, showCurrentName } from './appIdentity'

it('keeps the data folder and keychain name that existing installs use, then shows the new name', () => {
  keepStoredIdentity()
  expect(calls).toEqual([['name', 'arcos'], ['userData', '/data/arcos']])
  showCurrentName()
  expect(calls.at(-1)).toEqual(['name', 'arcRelay'])
})

it('sets the stored name before the app is ready, and the shown name before the menus are built', () => {
  const main = readFileSync('src/main/main.ts', 'utf8')
  const at = (text: string) => main.indexOf(text)
  expect(at('\nkeepStoredIdentity()')).toBeGreaterThan(0)
  expect(at('\nkeepStoredIdentity()')).toBeLessThan(at('app.whenReady()'))
  expect(at('app.whenReady()')).toBeLessThan(at('  showCurrentName()'))
  expect(at('  showCurrentName()')).toBeLessThan(at('  connectMainWindow(win)'))
})
