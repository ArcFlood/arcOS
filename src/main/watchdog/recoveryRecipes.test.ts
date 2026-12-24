import fs from 'fs'
import path from 'path'
import { expect, it, vi } from 'vitest'
import { RECOVERY_RECIPES, getRecipeForService } from './recoveryRecipes'

vi.mock('../logger', () => ({ log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }))
vi.mock('../permissions/policy', () => ({ enforceExecutePermission: vi.fn() }))

const read = (file: string) => fs.readFileSync(path.join(__dirname, '../../..', file), 'utf8')

it('starts Ollama with the same command the Services panel uses', () => {
  expect(getRecipeForService('ollama')?.command).toBe('ollama serve')
  expect(getRecipeForService('ollama')?.hint).toMatch(/\bollama serve\b/)
  expect(read('src/main/services/serviceControl.ts')).toContain("spawn('ollama', ['serve']")
})

it('never says it is restarting, because the hint is also shown after arcRelay gave up', () => {
  for (const recipe of RECOVERY_RECIPES) expect(recipe.hint).not.toMatch(/attempting|restarting/i)
})

it('names an ARC-Memory command that its project defines', () => {
  expect(getRecipeForService('arc-memory')?.hint).toMatch(/uv run arc-serve\b/)
  expect(read('memory-service/pyproject.toml')).toMatch(/^arc-serve = /m)
})

it('does not promise that arcRelay starts OpenClaw, because it does not', () => {
  const hint = getRecipeForService('openclaw')!.hint
  expect(read('src/main/services/serviceControl.ts')).toContain('not started by arcRelay')
  expect(hint).not.toMatch(/auto-started|sending a message|re-launch/i)
  expect(hint).toMatch(/arcRelay does not start/i)
})
