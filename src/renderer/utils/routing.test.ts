import { describe, expect, it } from 'vitest'
import { chooseModel } from './routing'

const base = {
  prompt: 'What is the capital of France?',
  mode: 'auto' as const,
  aggressiveness: 'balanced' as const,
  ollamaRunning: true,
  spendingToday: 0,
  dailyLimit: 3,
  hasApiKey: true,
}

describe('chooseModel', () => {
  it('keeps a manual local choice when OpenClaw suggests a cloud model', () => {
    expect(chooseModel({ ...base, mode: 'ollama', openClawTier: 'arc-opus' }).tier).toBe('ollama')
  })

  it('ignores the OpenClaw suggestion once the daily budget is spent', () => {
    expect(chooseModel({ ...base, spendingToday: 3, openClawTier: 'arc-opus' }).tier).toBe('ollama')
  })

  it('never uses a paid model over budget, even when Ollama is offline', () => {
    const overBudget = { ...base, spendingToday: 3, ollamaRunning: false }
    expect(chooseModel(overBudget).tier).toBe('ollama')
    expect(chooseModel({ ...overBudget, mode: 'haiku' }).tier).toBe('ollama')
  })

  it('follows the OpenClaw suggestion in auto mode within budget', () => {
    expect(chooseModel({ ...base, openClawTier: 'arc-sonnet' }).tier).toBe('arc-sonnet')
  })

  it('falls back to the local model when a plugin needs Claude and no key is set', () => {
    const route = chooseModel({ ...base, hasApiKey: false, plugin: { name: 'Code Reviewer', tier: 'arc-sonnet' } })
    expect(route).toMatchObject({ tier: 'ollama', initialTier: 'arc-sonnet', fallbackToLocal: true })
  })

  it('uses the plugin tier when a key is set', () => {
    expect(chooseModel({ ...base, plugin: { name: 'Code Reviewer', tier: 'arc-sonnet' } }).tier).toBe('arc-sonnet')
  })

  it('names the model in words, without emoji', () => {
    expect(chooseModel({ ...base, plugin: { name: 'Code Reviewer', tier: 'arc-sonnet' } }).reason).toBe('Plugin: Code Reviewer → A.R.C.')
    expect(chooseModel({ ...base, openClawTier: 'ollama' }).reason).toBe('OpenClaw gateway → Local')
  })
})
