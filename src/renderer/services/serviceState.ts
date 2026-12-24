import type { StatusState } from '../components/visual/statusState'
import type { WatchdogStatus } from '../electron'
import type { ServiceName, ServiceStatus } from '../stores/types'

type ServiceViewId = ServiceName | 'claude' | 'voice'

export interface ServiceView {
  id: ServiceViewId
  name: string
  /** `key-saved` gets a key icon and no status mark, because arcRelay never tests the key. */
  state: StatusState | 'key-saved'
  detail: string
}

export interface ServiceFacts {
  services: ServiceStatus[]
  chatModels: number
  modelListError?: string
  monitor: WatchdogStatus | null
  /** null until arcRelay has looked for a key */
  claudeKey: boolean | null
  voice: { key: boolean; voiceId: boolean } | null
}

type Finding = Pick<ServiceView, 'state' | 'detail'>

function ollamaFinding({ chatModels, modelListError }: ServiceFacts): Finding {
  if (modelListError) return { state: 'warning', detail: `Running, but could not list its models: ${modelListError}` }
  if (chatModels === 0) return { state: 'warning', detail: 'Running, but no chat model is installed' }
  return { state: 'working', detail: `${chatModels} chat model${chatModels === 1 ? '' : 's'} installed` }
}

function serviceFinding(service: ServiceStatus, facts: ServiceFacts): Finding {
  if (service.action) return { state: 'busy', detail: service.action === 'starting' ? 'Starting' : 'Stopping' }
  // A service that refused to stop still works, so it is not drawn as broken.
  if (service.failed?.action === 'stop' && service.running) return { state: 'warning', detail: `Still running. ${service.failed.error}` }
  if (service.failed) return { state: 'failed', detail: service.failed.error }

  const monitor = facts.monitor?.services.find((entry) => entry.name === service.name)
  // On equal timestamps the check wins: it is the answer arcRelay asked for itself.
  const monitorIsNewer = Boolean(monitor?.lastChecked && Date.parse(monitor.lastChecked) > (service.checkedAt ?? 0))
  let { running } = service
  // A restart lasts until the monitor reports again, and a stopped service it gave up on stays failed.
  if (monitor && (running !== true || monitorIsNewer)) {
    if (monitor.state === 'recovering') return { state: 'busy', detail: 'arcRelay is restarting it' }
    if (monitor.state === 'failed' && monitor.recoveryAttempts > 0) return { state: 'failed', detail: `arcRelay could not restart it. ${monitor.hint}`.trim() }
  }
  if (monitor && monitorIsNewer) {
    if (monitor.state === 'degraded' || monitor.state === 'failed') {
      // The check finds Ollama's process. The monitor asks it for an answer, so both can be right.
      if (service.name === 'ollama' && running) return { state: 'warning', detail: 'Running, but it stopped answering' }
      running = false
    } else if (monitor.state === 'healthy' && monitor.consecutiveFailures === 0 && !running) {
      return { state: 'working', detail: 'Responded' }
    }
  }

  if (running === null) return { state: 'unknown', detail: service.checkedAt ? `The check could not run: ${service.problem ?? 'no reason given'}` : 'Not checked yet' }
  if (!running) {
    if (service.needsSetup) return { state: 'setup', detail: service.problem ?? 'Needs setup' }
    if (service.name === 'fabric') return { state: 'failed', detail: service.problem ?? 'The fabric command failed' }
    // A refusal says what to do when the policy refused an automatic restart. It stays true until main clears it,
    // so it does not depend on which source looked last. A recipe hint is not shown here.
    const refusal = monitor?.refusal
    return { state: 'off', detail: refusal ? `Not running. ${refusal}` : 'Not running' }
  }
  if (service.problem) return { state: 'warning', detail: service.problem }
  if (service.name === 'ollama') return ollamaFinding(facts)
  return { state: 'working', detail: service.name === 'fabric' ? 'Command works' : 'Responded' }
}

function keyFinding(saved: boolean | null, missing: string): Finding {
  if (saved === null) return { state: 'unknown', detail: 'Not checked yet' }
  return saved ? { state: 'key-saved', detail: 'Key saved, not tested' } : { state: 'setup', detail: missing }
}

/** The one place that decides what arcRelay may claim about a service. Every screen draws this and adds nothing. */
export function serviceViews(facts: ServiceFacts): ServiceView[] {
  const { voice } = facts
  const local = (['openclaw', 'fabric', 'ollama', 'arc-memory'] as const).flatMap((name) => {
    const service = facts.services.find((each) => each.name === name)
    return service ? [{ id: name, name: service.displayName, ...serviceFinding(service, facts) }] : []
  })
  return [
    ...local,
    { id: 'claude', name: 'Claude', ...keyFinding(facts.claudeKey, 'No API key saved') },
    { id: 'voice', name: 'Voice', ...keyFinding(voice && voice.key && voice.voiceId, voice?.key ? 'No voice chosen' : 'No ElevenLabs key saved') },
  ]
}
