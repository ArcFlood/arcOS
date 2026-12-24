import { describe, expect, it } from 'vitest'
import { ServiceFacts, serviceViews } from './serviceState'
import type { WatchdogServiceEntry } from '../electron'
import { ServiceStatus } from '../stores/types'

const at = (seconds: number) => Date.UTC(2026, 0, 1, 0, 0, seconds)
const service = (name: ServiceStatus['name'], facts: Partial<ServiceStatus> = {}): ServiceStatus => ({ name, displayName: name, running: null, ...facts })
const monitorEntry = (name: string, facts: Partial<WatchdogServiceEntry>): WatchdogServiceEntry => ({
  name, displayName: name, probeUrl: '', state: 'healthy', consecutiveFailures: 0, recoveryAttempts: 0,
  lastChecked: new Date(at(10)).toISOString(), lastHealthy: null, hint: '', ...facts,
})

function view(name: string, facts: Partial<ServiceStatus>, rest: Partial<ServiceFacts> = {}) {
  const services = (['openclaw', 'fabric', 'ollama', 'arc-memory'] as const).map((each) => service(each, each === name ? facts : {}))
  const views = serviceViews({ services, chatModels: 1, monitor: null, claudeKey: null, voice: null, ...rest })
  expect(views.map((each) => each.id)).toEqual(['openclaw', 'fabric', 'ollama', 'arc-memory', 'claude', 'voice'])
  return views.find((each) => each.id === name)!
}
const checked = (running: boolean | null, rest: Partial<ServiceStatus> = {}) => ({ running, checkedAt: at(20), ...rest })

describe('a service arcRelay checks', () => {
  it.each(['openclaw', 'fabric', 'ollama', 'arc-memory'])('%s is unknown until it is checked', (name) => {
    expect(view(name, {}).state).toBe('unknown')
  })

  it.each([
    ['openclaw', checked(true), 'working'],
    ['openclaw', checked(false), 'off'],
    ['arc-memory', checked(true), 'working'],
    ['arc-memory', checked(false), 'off'],
    ['arc-memory', checked(true, { problem: 'Answered with error 503' }), 'warning'],
    ['fabric', checked(true), 'working'],
    ['fabric', checked(false, { needsSetup: true, problem: 'Not installed' }), 'setup'],
    ['fabric', checked(false, { problem: 'bad config' }), 'failed'],
    ['ollama', checked(true), 'working'],
    ['ollama', checked(false), 'off'],
  ] as const)('%s with %o is %s', (name, facts, state) => {
    expect(view(name, facts).state).toBe(state)
  })

  it('says why when the check itself could not run', () => {
    expect(view('openclaw', checked(null, { problem: 'It did not answer' }))).toMatchObject({ state: 'unknown', detail: expect.stringContaining('It did not answer') })
  })

  it('is busy during a start or stop, not during a routine check', () => {
    expect(view('arc-memory', checked(false, { action: 'starting' })).state).toBe('busy')
    expect(view('arc-memory', checked(true, { action: 'stopping' })).state).toBe('busy')
  })

  it('still works after it refused to stop, and says so', () => {
    expect(view('arc-memory', checked(true, { failed: { action: 'stop', error: 'Not allowed.' } }))).toMatchObject({ state: 'warning', detail: 'Still running. Not allowed.' })
  })

  it('shows a failed stop as failed once the service is stopped', () => {
    expect(view('arc-memory', checked(false, { failed: { action: 'stop', error: 'Timed out.' } }))).toMatchObject({ state: 'failed', detail: 'Timed out.' })
  })

  it('keeps a failed start visible, and shows the reason', () => {
    expect(view('arc-memory', checked(false, { failed: { action: 'start', error: 'uv is missing' } }))).toMatchObject({ state: 'failed', detail: 'uv is missing' })
  })
})

describe('Ollama', () => {
  it('has a problem when no chat model is installed, or the list failed', () => {
    expect(view('ollama', checked(true), { chatModels: 0 })).toMatchObject({ state: 'warning', detail: expect.stringMatching(/no chat model/i) })
    expect(view('ollama', checked(true), { chatModels: 0, modelListError: 'timeout' })).toMatchObject({ state: 'warning', detail: expect.stringMatching(/could not list/i) })
  })

  it('counts its chat models', () => {
    expect(view('ollama', checked(true), { chatModels: 1 }).detail).toBe('1 chat model installed')
    expect(view('ollama', checked(true), { chatModels: 4 }).detail).toBe('4 chat models installed')
  })
})

describe('the check and the monitor', () => {
  const monitor = (entry: WatchdogServiceEntry): Partial<ServiceFacts> => ({ monitor: { running: true, lastSweep: null, services: [entry] } })
  const newer = { lastChecked: new Date(at(30)).toISOString() }

  it('believes whichever looked last', () => {
    expect(view('openclaw', checked(false), monitor(monitorEntry('openclaw', { ...newer, state: 'healthy' }))).state).toBe('working')
    expect(view('openclaw', checked(false), monitor(monitorEntry('openclaw', { state: 'healthy' }))).state).toBe('off')
    expect(view('openclaw', checked(true), monitor(monitorEntry('openclaw', { ...newer, state: 'failed', consecutiveFailures: 4 }))).state).toBe('off')
    expect(view('openclaw', checked(true), monitor(monitorEntry('openclaw', { state: 'failed', consecutiveFailures: 4 }))).state).toBe('working')
  })

  it('draws no conclusion from a single missed answer', () => {
    expect(view('openclaw', checked(false), monitor(monitorEntry('openclaw', { ...newer, state: 'healthy', consecutiveFailures: 1 }))).state).toBe('off')
  })

  it('warns about Ollama when its process runs but it stopped answering', () => {
    expect(view('ollama', checked(true), monitor(monitorEntry('ollama', { ...newer, state: 'degraded', consecutiveFailures: 2 }))).state).toBe('warning')
  })

  it('passes on what the monitor says to do', () => {
    expect(view('ollama', checked(false), monitor(monitorEntry('ollama', { ...newer, state: 'failed', consecutiveFailures: 4, refusal: 'Not allowed in readonly mode. Start it yourself outside arcRelay.' }))))
      .toMatchObject({ state: 'off', detail: 'Not running. Not allowed in readonly mode. Start it yourself outside arcRelay.' })
  })

  it('does not show a plain recipe hint on a stopped service', () => {
    expect(view('ollama', checked(false), monitor(monitorEntry('ollama', { ...newer, state: 'failed', consecutiveFailures: 4, hint: 'Run ollama serve' }))))
      .toMatchObject({ state: 'off', detail: 'Not running' })
  })

  // The refusal stays true until main clears it, so it must not flicker with the 30 s check.
  it('keeps showing a refusal after a newer check finds the service still off', () => {
    expect(view('ollama', checked(false), monitor(monitorEntry('ollama', { state: 'failed', consecutiveFailures: 4, refusal: 'Not allowed.' }))).detail).toBe('Not running. Not allowed.')
  })

  // Equal timestamps: the check wins, because it is the answer arcRelay asked for itself.
  it('believes the check when both looked at the same moment', () => {
    const same = { lastChecked: new Date(at(20)).toISOString() }
    expect(view('openclaw', checked(true), monitor(monitorEntry('openclaw', { ...same, state: 'failed', consecutiveFailures: 4 }))).state).toBe('working')
    expect(view('openclaw', checked(false), monitor(monitorEntry('openclaw', { ...same, state: 'healthy' }))).state).toBe('off')
  })

  it('is busy while the monitor restarts it, and failed once the monitor gave up', () => {
    expect(view('ollama', checked(false), monitor(monitorEntry('ollama', { ...newer, state: 'recovering', recoveryAttempts: 1 }))).state).toBe('busy')
    expect(view('ollama', checked(false), monitor(monitorEntry('ollama', { ...newer, state: 'failed', recoveryAttempts: 1, hint: 'Check PATH' })))).toMatchObject({ state: 'failed', detail: expect.stringContaining('Check PATH') })
  })

  it('stays busy and failed through a later check that finds it stopped', () => {
    expect(view('ollama', checked(false, { checkedAt: at(40) }), monitor(monitorEntry('ollama', { ...newer, state: 'recovering', recoveryAttempts: 1 }))).state).toBe('busy')
    expect(view('ollama', checked(false, { checkedAt: at(40) }), monitor(monitorEntry('ollama', { ...newer, state: 'failed', recoveryAttempts: 1 }))).state).toBe('failed')
    expect(view('ollama', checked(true), monitor(monitorEntry('ollama', { ...newer, state: 'recovering', recoveryAttempts: 1 }))).state).toBe('busy')
  })

  it('does not stay failed after the service is seen running again', () => {
    expect(view('ollama', checked(true), monitor(monitorEntry('ollama', { state: 'failed', recoveryAttempts: 1 }))).state).toBe('working')
  })
})

describe('Claude and Voice, which are never contacted', () => {
  it('claims only what is saved', () => {
    expect(view('claude', {}).state).toBe('unknown')
    expect(view('claude', {}, { claudeKey: false }).state).toBe('setup')
    expect(view('claude', {}, { claudeKey: true })).toMatchObject({ state: 'key-saved', detail: 'Key saved, not tested' })
    expect(view('voice', {}).state).toBe('unknown')
    expect(view('voice', {}, { voice: { key: true, voiceId: false } })).toMatchObject({ state: 'setup', detail: expect.stringMatching(/voice/i) })
    expect(view('voice', {}, { voice: { key: true, voiceId: true } }).state).toBe('key-saved')
    expect(view('voice', {}, { voice: { key: false, voiceId: true } })).toMatchObject({ state: 'setup', detail: 'No ElevenLabs key saved' })
  })
})
